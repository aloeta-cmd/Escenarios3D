import * as THREE from 'three';

/** GLSL común: muestreo triplanar de color, ARM y normales (mezcla whiteout). */
export const TRIPLANAR_GLSL = /* glsl */`
  vec3 triWeights(vec3 n) {
    vec3 w = pow(abs(n), vec3(6.0));
    return w / (w.x + w.y + w.z);
  }
  vec4 triSample(sampler2D t, vec3 p, vec3 w, float s) {
    vec4 c = vec4(0.0);
    if (w.x > 0.01) c += texture2D(t, p.zy * s) * w.x;
    if (w.y > 0.01) c += texture2D(t, p.xz * s) * w.y;
    if (w.z > 0.01) c += texture2D(t, p.xy * s) * w.z;
    return c;
  }
  vec3 triNormal(sampler2D t, vec3 p, vec3 n, vec3 w, float s, float strength) {
    vec3 r = vec3(0.0);
    if (w.x > 0.01) {
      vec3 tx = texture2D(t, p.zy * s).xyz * 2.0 - 1.0; tx.xy *= strength;
      tx = vec3(tx.xy + n.zy, abs(tx.z) * n.x);
      r += tx.zyx * w.x;
    }
    if (w.y > 0.01) {
      vec3 ty = texture2D(t, p.xz * s).xyz * 2.0 - 1.0; ty.xy *= strength;
      ty = vec3(ty.xy + n.xz, abs(ty.z) * n.y);
      r += ty.xzy * w.y;
    }
    if (w.z > 0.01) {
      vec3 tz = texture2D(t, p.xy * s).xyz * 2.0 - 1.0; tz.xy *= strength;
      tz = vec3(tz.xy + n.xy, abs(tz.z) * n.z);
      r += tz.xyz * w.z;
    }
    return normalize(r);
  }
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
  }
  float vfbm(vec2 p) {
    return vnoise(p) * 0.5 + vnoise(p * 2.07) * 0.25 + vnoise(p * 4.13) * 0.125 + vnoise(p * 8.31) * 0.0625;
  }
`;

const VERT_VARYINGS = /* glsl */`
  varying vec3 vWPos;
  varying vec3 vWNrm;
  varying vec3 vLPos;
`;

export function addWorldVaryings(shader, { instanced = false } = {}) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERT_VARYINGS}`)
    .replace('#include <fog_vertex>', `#include <fog_vertex>
      vec4 _wp = vec4(transformed, 1.0);
      vec3 _wn = objectNormal;
      ${instanced ? '#ifdef USE_INSTANCING\n _wp = instanceMatrix * _wp; _wn = mat3(instanceMatrix) * _wn;\n#endif' : ''}
      vWPos = (modelMatrix * _wp).xyz;
      vWNrm = normalize(mat3(modelMatrix) * _wn);
      vLPos = position;`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${VERT_VARYINGS}\n${TRIPLANAR_GLSL}`);
}

/**
 * Material del terreno costero: roca triplanar en pendientes, arena cerca del agua, hierba en mesetas.
 * set = { rock, sand, grass } con { diff, nor, arm }.
 */
export function createTerrainMaterial(set, opts = {}) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  const uniforms = {
    rockDiff: { value: set.rock.diff }, rockNor: { value: set.rock.nor }, rockArm: { value: set.rock.arm },
    sandDiff: { value: set.sand.diff }, sandNor: { value: set.sand.nor }, sandArm: { value: set.sand.arm },
    grassDiff: { value: set.grass.diff }, grassNor: { value: set.grass.nor }, grassArm: { value: set.grass.arm },
    uWaterLevel: { value: opts.waterLevel ?? 0 },
    uSandTop: { value: opts.sandTop ?? 3.5 },
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    addWorldVaryings(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D rockDiff, rockNor, rockArm, sandDiff, sandNor, sandArm, grassDiff, grassNor, grassArm;
        uniform float uWaterLevel, uSandTop;`)
      .replace('#include <map_fragment>', /* glsl */`
        vec3 gN = normalize(vWNrm);
        vec3 tw = triWeights(gN);
        float slope = 1.0 - gN.y;
        float macro = vfbm(vWPos.xz * 0.02);
        float micro = vfbm(vWPos.xz * 0.25);
        float h = vWPos.y;

        // pesos de capas
        float rockW = smoothstep(0.22, 0.42, slope + (macro - 0.5) * 0.18);
        float sandW = (1.0 - smoothstep(uSandTop - 1.0, uSandTop + 1.5, h + (macro - 0.5) * 3.0)) * (1.0 - rockW);
        float grassW = max(0.0, 1.0 - rockW - sandW);

        // roca: dos escalas para romper la repetición
        vec4 rA = triSample(rockDiff, vWPos, tw, 0.11);
        vec4 rB = triSample(rockDiff, vWPos, tw, 0.031);
        vec3 rockCol = mix(rA.rgb, rB.rgb, 0.45) * mix(0.8, 1.1, macro);
        vec3 rockArmV = triSample(rockArm, vWPos, tw, 0.11).rgb;
        vec3 rockN = triNormal(rockNor, vWPos, gN, tw, 0.11, 1.4);

        vec2 pxz = vWPos.xz;
        vec3 sandCol = texture2D(sandDiff, pxz * 0.22).rgb * mix(0.9, 1.08, micro);
        vec3 sandArmV = texture2D(sandArm, pxz * 0.22).rgb;
        vec3 sn = texture2D(sandNor, pxz * 0.22).xyz * 2.0 - 1.0;
        vec3 sandN = normalize(vec3(sn.x + gN.x, gN.y * abs(sn.z), sn.y + gN.z));
        sandN = normalize(vec3(sn.x, 0.0, -sn.y) * 0.8 + gN);

        vec3 grassCol = mix(texture2D(grassDiff, pxz * 0.16).rgb, texture2D(grassDiff, pxz * 0.043).rgb, 0.4);
        grassCol *= mix(vec3(0.62, 0.74, 0.45), vec3(0.85, 0.88, 0.6), macro);
        vec3 grassArmV = texture2D(grassArm, pxz * 0.16).rgb;
        vec3 gn2 = texture2D(grassNor, pxz * 0.16).xyz * 2.0 - 1.0;
        vec3 grassN = normalize(vec3(gn2.x, 0.0, -gn2.y) + gN);

        vec3 albedo = rockCol * rockW + sandCol * sandW + grassCol * grassW;
        vec3 arm = rockArmV * rockW + sandArmV * sandW + grassArmV * grassW;
        vec3 tN = normalize(rockN * rockW + sandN * sandW + grassN * grassW);

        // arena/roca mojada junto al agua
        float wet = 1.0 - smoothstep(uWaterLevel + 0.1, uWaterLevel + 1.3 + micro * 0.6, h);
        albedo *= mix(1.0, 0.55, wet);
        arm.g = mix(arm.g, 0.18, wet);

        diffuseColor.rgb *= albedo;
        float tAO = arm.r;
      `)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(arm.g, 0.05, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(tN, 0.0)).xyz);')
      .replace('#include <aomap_fragment>', `
        float ambientOcclusion = mix(1.0, tAO, 0.85);
        reflectedLight.indirectDiffuse *= ambientOcclusion;
        reflectedLight.indirectSpecular *= ambientOcclusion;`);
  };
  mat.customProgramCacheKey = () => 'terrain-costa';
  return mat;
}

/** Material de roca triplanar (para rocas instanciadas), en coordenadas locales. */
export function createRockMaterial(tex, { scale = 0.35, tint = new THREE.Color(1, 1, 1), local = false } = {}) {
  const mat = new THREE.MeshStandardMaterial({ color: tint, roughness: 1, metalness: 0 });
  const uniforms = { rDiff: { value: tex.diff }, rNor: { value: tex.nor }, rArm: { value: tex.arm }, rScale: { value: scale } };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    addWorldVaryings(shader, { instanced: true });
    const P = local ? 'vLPos' : 'vWPos';
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D rDiff, rNor, rArm; uniform float rScale;`)
      .replace('#include <map_fragment>', `
        vec3 gN = normalize(vWNrm);
        vec3 tw = triWeights(gN);
        vec3 albedo = triSample(rDiff, ${P}, tw, rScale).rgb;
        vec3 arm = triSample(rArm, ${P}, tw, rScale).rgb;
        vec3 tN = triNormal(rNor, ${P}, gN, tw, rScale, 1.2);
        diffuseColor.rgb *= albedo;
        float h = vWPos.y;
        float wet = 1.0 - smoothstep(0.2, 1.4, h);
        diffuseColor.rgb *= mix(1.0, 0.5, wet);
        arm.g = mix(arm.g, 0.2, wet);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(arm.g, 0.05, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(tN, 0.0)).xyz);')
      .replace('#include <aomap_fragment>', `
        reflectedLight.indirectDiffuse *= arm.r;
        reflectedLight.indirectSpecular *= arm.r;`);
  };
  mat.customProgramCacheKey = () => 'rock-tri-' + local;
  return mat;
}
