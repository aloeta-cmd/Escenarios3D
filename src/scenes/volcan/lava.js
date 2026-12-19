import * as THREE from 'three';
import { addWorldVaryings } from '../../core/materials.js';

const LAVA_GLSL = /* glsl */`
  vec2 lh2(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
  // F1 y F2 de Voronoi
  vec2 vor(vec2 p) {
    vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y)); vec2 o = lh2(i + g);
      float d = length(g + o - f);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    return vec2(d1, d2);
  }
  // incandescencia: rojo oscuro → naranja → amarillo blanquecino
  vec3 glowRamp(float T) {
    vec3 c = mix(vec3(0.45, 0.03, 0.0), vec3(1.0, 0.3, 0.03), smoothstep(0.15, 0.55, T));
    return mix(c, vec3(1.0, 0.75, 0.38), smoothstep(0.7, 1.0, T));
  }
`;

/**
 * Terreno volcánico: basalto negro (lava antigua) en la llanura, escoria y ceniza oscura en el cono,
 * óxidos rojizos cerca del cráter. Las coladas activas (rejillas de distancia) se dibujan en el
 * fondo de su cauce: costra negra en placas que avanzan con el flujo y grietas incandescentes; el
 * resplandor tiñe las rocas vecinas. El cráter tiene un lago de lava.
 */
export function createVolcanicMaterial({ basalt, cinder }, { near, far, nearTex, farTex, V }) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  const uniforms = {
    bDiff: { value: basalt.diff }, bNor: { value: basalt.nor }, bArm: { value: basalt.arm },
    cDiff: { value: cinder.diff }, cNor: { value: cinder.nor }, cArm: { value: cinder.arm },
    uNear: { value: nearTex }, uFar: { value: farTex },
    uNearBox: { value: new THREE.Vector4(near.x0, near.z0, near.size, 0) },
    uFarBox: { value: new THREE.Vector4(far.x0, far.z0, far.size, 0) },
    uCrater: { value: new THREE.Vector4(V.x, V.z, V.craterR, V.H) },
    uTime: { value: 0 }, uLava: { value: 1 },
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    addWorldVaryings(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D bDiff, bNor, bArm, cDiff, cNor, cArm, uNear, uFar;
        uniform vec4 uNearBox, uFarBox, uCrater; uniform float uTime, uLava;
        ${LAVA_GLSL}`)
      .replace('#include <map_fragment>', /* glsl */`
        vec3 gN = normalize(vWNrm);
        vec3 tw = triWeights(gN);
        float dist = distance(vWPos, cameraPosition);
        // datos de lava
        vec2 nuv = (vWPos.xz - uNearBox.xy) / uNearBox.z;
        vec4 L = (all(greaterThan(nuv, vec2(0.002))) && all(lessThan(nuv, vec2(0.998))))
          ? texture2D(uNear, nuv) : texture2D(uFar, (vWPos.xz - uFarBox.xy) / uFarBox.z);
        float q = L.r, sAlong = L.g * 1000.0, hot = L.b, across = q * clamp(L.a, -1.0, 1.0);
        // cráter: lago de lava en el fondo
        float dc = length(vWPos.xz - uCrater.xy);
        float craterLava = smoothstep(uCrater.z * 0.55, uCrater.z * 0.35, dc) * step(vWPos.y, uCrater.w - 120.0);
        // roca: basalto en la llanura, escoria en el cono
        float coneW = smoothstep(80.0, 400.0, vWPos.y) * (0.6 + 0.4 * vfbm(vWPos.xz * 0.003));
        vec3 colB = triSample(bDiff, vWPos, tw, 0.18).rgb * mix(1.0, 0.8, vfbm(vWPos.xz * 0.02)) * vec3(0.42, 0.4, 0.4);
        colB = mix(colB, triSample(bDiff, vWPos, tw, 0.025).rgb * vec3(0.4), 0.35);
        vec3 colC = triSample(cDiff, vWPos, tw, 0.25).rgb * vec3(0.33, 0.27, 0.25);
        colC = mix(colC, colC * vec3(1.6, 0.85, 0.6), smoothstep(1300.0, 1700.0, vWPos.y) * vfbm(vWPos.xz * 0.01)); // óxidos
        vec3 albedo = mix(colB, colC, coneW);
        vec3 armV = mix(triSample(bArm, vWPos, tw, 0.18).rgb, triSample(cArm, vWPos, tw, 0.25).rgb, coneW);
        vec3 tN = normalize(mix(triNormal(bNor, vWPos, gN, tw, 0.18, 1.6), triNormal(cNor, vWPos, gN, tw, 0.25, 1.0), coneW));
        // colada activa
        float lava = max(smoothstep(0.95, 0.72, q), craterLava);
        float v = 1.2 * max(hot, 0.2); // flujo en bloque: las placas se trasladan sin estirarse
        vec2 fc = craterLava > 0.5 ? vWPos.xz * 0.08 + vec2(uTime * 0.03, 0.0)
          : vec2(sAlong - uTime * v, across * 12.0) * 0.3;
        fc += (vec2(vnoise(fc * 0.7), vnoise(fc * 0.7 + 5.3)) - 0.5) * 0.9; // bordes ondulados
        vec2 F = vor(fc);
        vec2 F2 = vor(fc * 3.1 + 7.0);
        float crack = 1.0 - smoothstep(0.0, 0.045 + 0.05 * q, F.y - F.x);
        float fine = 1.0 - smoothstep(0.0, 0.05, F2.y - F2.x);
        float heat = max(hot, craterLava);
        float T = heat * (0.015 + 0.8 * crack + 0.2 * fine * (1.0 - crack)) * (1.0 - 0.5 * q);
        T += heat * 0.16 * smoothstep(0.95, 0.8, q) * smoothstep(0.65, 0.92, q); // borde incandescente
        T *= lava;
        vec3 crust = vec3(0.035, 0.03, 0.028) * (0.7 + 0.6 * F.x);
        albedo = mix(albedo, crust, lava);
        // resplandor de la lava sobre las rocas vecinas (irradiancia aproximada)
        float lavaLit = exp(-max(q - 0.9, 0.0) * 2.5) * (1.0 - lava) * hot;
        lavaLit += smoothstep(uCrater.z * 1.3, uCrater.z * 0.5, dc) * (1.0 - lava) * 0.6;
        diffuseColor.rgb *= albedo;
        float rough = mix(clamp(armV.g, 0.6, 1.0), 0.95, lava);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(normalize(mix(tN, gN, lava * 0.6)), 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', /* glsl */`#include <emissivemap_fragment>
        totalEmissiveRadiance += glowRamp(T) * pow(T, 1.6) * 30.0 * uLava;
        totalEmissiveRadiance += albedo * vec3(1.0, 0.35, 0.08) * lavaLit * 0.45 * uLava;`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= armV.r; reflectedLight.indirectSpecular *= armV.r * 0.6;');
  };
  mat.customProgramCacheKey = () => 'volcan-terreno';
  return mat;
}

/**
 * Columna eruptiva: cartel vertical orientado a la cámara (solo gira en Y). Ceniza que sube y se
 * dobla con el viento, iluminada desde abajo por el cráter y arriba por el último sol.
 */
export function createPlume({ base, width = 2800, height = 6000, sunColor }) {
  const g = new THREE.PlaneGeometry(1, 1, 1, 1);
  g.translate(0, 0.5, 0);
  const uniforms = { uTime: { value: 0 }, uSun: { value: sunColor.clone() }, uLava: { value: 1 } };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 c = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 toCam = cameraPosition - c; toCam.y = 0.0; toCam = normalize(toCam);
        vec3 right = vec3(toCam.z, 0.0, -toCam.x);
        vec3 sc = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), 1.0);
        vec3 p = c + right * position.x * sc.x + vec3(0.0, position.y * sc.y, 0.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uLava; uniform vec3 uSun; varying vec2 vUv;
      float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
      float fb(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * n2(p); p = p * 2.03 + 1.7; a *= 0.5; } return s; }
      void main() {
        float v = vUv.y;
        float cx = 0.5 + 0.22 * v * v;                // el viento la dobla hacia un lado
        float w = 0.05 + 0.42 * pow(v, 1.15) + 0.12 * smoothstep(0.6, 1.0, v);
        float x = (vUv.x - cx) / w;
        vec2 p = vec2(x * 0.6, v * 5.0 - uTime * 0.035);
        float n = fb(p * 1.6 + vec2(0.0, -uTime * 0.02));
        float n2v = fb(p * 4.0 + n * 1.5);
        float body = smoothstep(1.0, 0.2, abs(x) + (n - 0.5) * 1.2);
        float dens = body * smoothstep(0.0, 0.02, v) * smoothstep(1.0, 0.75, v) * (0.75 + 0.5 * n2v);
        // color: gris oscuro, base encendida por la lava, cima teñida por el sol
        vec3 col = vec3(0.03, 0.027, 0.028) * (0.5 + 0.9 * n2v);
        col += vec3(1.0, 0.3, 0.06) * exp(-v * 16.0) * (0.4 + 1.2 * n2v) * 1.4 * uLava;
        col += uSun * smoothstep(0.45, 1.0, v) * smoothstep(0.35, 0.8, n) * 0.18 * smoothstep(-0.2, 0.8, x);
        gl_FragColor = vec4(col, clamp(dens, 0.0, 0.95));
      }`,
  });
  const m = new THREE.Mesh(g, mat);
  m.position.copy(base);
  m.scale.set(width, height, 1);
  m.frustumCulled = false;
  m.renderOrder = 2;
  m.userData.uniforms = uniforms;
  return m;
}

/** Fumarolas: columnas pequeñas de vapor blanco (mismo cartel, otro color y escala). */
export function createSteam(positions) {
  const group = new THREE.Group();
  const uniforms = { uTime: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: /* glsl */`
      varying vec2 vUv; varying float vSeed;
      void main() {
        vUv = uv;
        vec3 c = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vSeed = fract(c.x * 0.13 + c.z * 0.71);
        vec3 toCam = cameraPosition - c; toCam.y = 0.0; toCam = normalize(toCam);
        vec3 right = vec3(toCam.z, 0.0, -toCam.x);
        vec3 p = c + right * position.x * length(modelMatrix[0].xyz) + vec3(0.0, position.y * length(modelMatrix[1].xyz), 0.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime; varying vec2 vUv; varying float vSeed;
      float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
      float fb(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * n2(p); p *= 2.07; a *= 0.5; } return s; }
      void main() {
        float v = vUv.y;
        float cx = 0.5 + 0.15 * v * v * (vSeed - 0.3);
        float x = (vUv.x - cx) / (0.18 + 0.45 * v);
        float n = fb(vec2(x * 0.8 + vSeed * 10.0, v * 3.0 - uTime * (0.25 + 0.1 * vSeed)));
        float d = smoothstep(1.0, 0.0, abs(x) + (n - 0.5) * 1.5) * smoothstep(0.0, 0.25, v) * smoothstep(1.0, 0.2, v);
        gl_FragColor = vec4(vec3(0.26, 0.24, 0.27) * (0.6 + 0.6 * n), d * 0.28);
      }`,
  });
  const g = new THREE.PlaneGeometry(1, 1);
  g.translate(0, 0.5, 0);
  for (const [p, s] of positions) {
    const m = new THREE.Mesh(g, mat);
    m.position.copy(p); m.scale.set(s * 0.6, s, 1);
    m.frustumCulled = false; m.renderOrder = 3;
    group.add(m);
  }
  group.userData.uniforms = uniforms;
  return group;
}

/** Chispas incandescentes que suben desde la colada cercana. */
export function createEmbers(sources, count = 1500) {
  const pos = new Float32Array(count * 3), seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const s = sources[Math.floor(Math.random() * sources.length)];
    pos[i * 3] = s.x + (Math.random() - 0.5) * 10; pos[i * 3 + 1] = s.y; pos[i * 3 + 2] = s.z + (Math.random() - 0.5) * 10;
    seed[i] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const uniforms = { uTime: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute float aSeed; uniform float uTime; varying float vA;
      void main() {
        float life = 4.0 + aSeed * 5.0;
        float t = mod(uTime + aSeed * 37.0, life) / life;
        vec3 p = position + vec3(sin(aSeed * 50.0 + t * 6.0) * 2.0 + t * 6.0, t * (14.0 + aSeed * 22.0), cos(aSeed * 31.0 + t * 5.0) * 2.0);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        vA = (1.0 - t) * smoothstep(0.0, 0.05, t) * (0.6 + 0.4 * sin(uTime * 20.0 + aSeed * 90.0));
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(90.0 / -mv.z, 1.0, 4.0);
      }`,
    fragmentShader: /* glsl */`
      varying float vA;
      void main() { float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(1.0, 0.45, 0.1) * 6.0 * smoothstep(0.5, 0.0, d) * vA, 1.0); }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.userData.uniforms = uniforms;
  return pts;
}
