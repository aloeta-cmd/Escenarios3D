import * as THREE from 'three';
import { createNoise2D, fbm, ridged, smoothstep } from '../../core/noise.js';
import { addWorldVaryings } from '../../core/materials.js';
import { injectCaustics } from './water.js';

/**
 * Fondo del arrecife: llanura de arena a ~15 m, macizos de coral (bommies) que suben hasta ~5 m,
 * una cresta arrecifal y, hacia +X, el cantil que cae al azul.
 * Devuelve height(x,z) y reef(x,z) (0 arena – 1 roca coralina).
 */
export function createReef(seed = 4) {
  const n1 = createNoise2D(seed), n2 = createNoise2D(seed + 1), n3 = createNoise2D(seed + 2);
  const WALL_X = 70;
  const reef = (x, z) => {
    const patches = smoothstep(0.12, 0.32, fbm(n1, x * 0.018, z * 0.018, 4));
    const crest = Math.exp(-Math.pow((x - (WALL_X - 22) - 8 * n2(z * 0.02, 1)) / 20, 2));
    // canal de arena por el centro (zona de paso de la cámara)
    const channel = smoothstep(4, 14, Math.abs(z - 10 * n3(x * 0.012, 3) - x * 0.15));
    return Math.min(1, Math.max(patches * channel, crest * 0.95));
  };
  const height = (x, z) => {
    let h = -15 + 1.6 * fbm(n2, x * 0.01, z * 0.01, 3) + 0.25 * n3(x * 0.15, z * 0.15);
    const r = reef(x, z);
    const rough = fbm(n3, x * 0.09, z * 0.09, 4) * 1.6 + ridged(n1, x * 0.4, z * 0.4, 3) * 0.45;
    h += r * (6.5 + 3 * fbm(n1, x * 0.04 + 7, z * 0.04, 3) + rough);
    // cantil
    const wx = WALL_X + 10 * n2(z * 0.015, 5);
    const drop = smoothstep(wx, wx + 22, x);
    h = h * (1 - drop) + (-62 + 6 * n1(x * 0.03, z * 0.03)) * drop;
    return h;
  };
  return { height, reef, WALL_X };
}

export function buildSeabed(height, reef, bounds, seg) {
  const [minX, minZ, maxX, maxZ] = bounds;
  const g = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ, seg, seg);
  g.rotateX(-Math.PI / 2);
  g.translate((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
  const p = g.attributes.position;
  const r = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    p.setY(i, height(x, z));
    r[i] = reef(x, z);
  }
  g.setAttribute('aReef', new THREE.BufferAttribute(r, 1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** Arena coralina blanca con rizaduras y roca coralina con algas coralinas (manchas rosadas y verdes). */
export function createSeabedMaterial({ sand, rock }) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  const uniforms = {
    sDiff: { value: sand.diff }, sNor: { value: sand.nor }, sArm: { value: sand.arm },
    rDiff: { value: rock.diff }, rNor: { value: rock.nor }, rArm: { value: rock.arm },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    addWorldVaryings(shader);
    injectCaustics(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aReef; varying float vReef;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvReef = aReef;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D sDiff, sNor, sArm, rDiff, rNor, rArm; varying float vReef;')
      .replace('#include <map_fragment>', /* glsl */`
        vec3 gN = normalize(vWNrm);
        vec3 tw = triWeights(gN);
        vec2 pxz = vWPos.xz;
        float macro = vfbm(pxz * 0.05);
        // arena: muy clara, con rizaduras de oleaje (crestas paralelas, ligeramente onduladas)
        vec3 sandCol = texture2D(sDiff, pxz * 0.3).rgb;
        sandCol = mix(vec3(dot(sandCol, vec3(0.33))), sandCol, 0.4) * vec3(1.2, 1.17, 1.08) * mix(0.9, 1.05, macro);
        float ph = pxz.x * 1.6 + pxz.y * 0.5 + vfbm(pxz * 0.15) * 5.0;
        float fw = fwidth(ph);
        float rip = sin(ph) * (1.0 - smoothstep(0.4, 1.2, fw));
        vec3 sn = texture2D(sNor, pxz * 0.3).xyz * 2.0 - 1.0;
        vec3 sandN = normalize(gN + vec3(sn.x, 0.0, -sn.y) * 0.4 - vec3(1.6, 0.0, 0.5) * cos(ph) * 0.09 * (1.0 - smoothstep(0.4, 1.2, fw)));
        sandCol *= 1.0 + 0.05 * rip;
        vec3 sArmV = texture2D(sArm, pxz * 0.3).rgb;
        // roca coralina con algas
        vec3 rockCol = triSample(rDiff, vWPos, tw, 0.22).rgb;
        float alg = vfbm(vWPos.xz * 0.35 + vWPos.y * 0.2);
        vec3 algae = mix(vec3(0.75, 0.42, 0.5), vec3(0.45, 0.55, 0.32), smoothstep(0.35, 0.65, vfbm(vWPos.xz * 0.08)));
        rockCol = mix(rockCol * vec3(0.95, 0.9, 0.85), rockCol * algae * 1.6, smoothstep(0.45, 0.7, alg));
        vec3 rArmV = triSample(rArm, vWPos, tw, 0.22).rgb;
        vec3 rockN = triNormal(rNor, vWPos, gN, tw, 0.22, 1.5);
        float rw = smoothstep(0.25, 0.6, vReef + (macro - 0.5) * 0.4) ;
        rw = max(rw, smoothstep(0.45, 0.65, 1.0 - gN.y));
        vec3 albedo = mix(sandCol, rockCol, rw);
        vec3 arm = mix(sArmV, rArmV, rw);
        vec3 tN = normalize(mix(sandN, rockN, rw));
        diffuseColor.rgb *= albedo;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(arm.g, 0.6, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(tN, 0.0)).xyz);')
      .replace('#include <aomap_fragment>', `
        reflectedLight.indirectDiffuse *= mix(1.0, arm.r, 0.8);
        reflectedLight.indirectSpecular *= arm.r * 0.5;`);
  };
  mat.customProgramCacheKey = () => 'seabed-arrecife';
  return mat;
}
