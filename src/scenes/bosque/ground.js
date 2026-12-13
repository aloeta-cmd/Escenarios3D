import * as THREE from 'three';
import { addWorldVaryings } from '../../core/materials.js';
import { createNoise2D, fbm, smoothstep } from '../../core/noise.js';

/** Relieve suave de bosque con un sendero sinuoso y un claro. */
export function createForestTerrain(seed = 5) {
  const n1 = createNoise2D(seed), n2 = createNoise2D(seed + 3);
  const ctrl = [
    [-300, -210], [-220, -150], [-150, -118], [-95, -70], [-55, -28], [-18, -6], [18, 8], [52, 30], [96, 34], [150, 62], [215, 110], [300, 150],
  ].map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(ctrl);
  const samples = curve.getSpacedPoints(Math.ceil(curve.getLength() / 1.5));
  // índice espacial para consultar la distancia al sendero rápido
  const CELL = 12, buckets = new Map();
  const key = (i, j) => i * 100003 + j;
  for (let k = 0; k < samples.length - 1; k++) {
    const a = samples[k];
    const i = Math.floor(a.x / CELL), j = Math.floor(a.z / CELL);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const kk = key(i + di, j + dj);
      if (!buckets.has(kk)) buckets.set(kk, []);
      buckets.get(kk).push(k);
    }
  }
  function pathDist(x, z) {
    const list = buckets.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return 99;
    let best = 99;
    for (const k of list) {
      const a = samples[k], b = samples[k + 1];
      const abx = b.x - a.x, abz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / (abx * abx + abz * abz)));
      const dx = x - (a.x + abx * t), dz = z - (a.z + abz * t);
      best = Math.min(best, Math.hypot(dx, dz));
    }
    return best;
  }
  const clearing = new THREE.Vector2(8, 2);
  function rawHeight(x, z) {
    return 16 * fbm(n1, x * 0.0028, z * 0.0028, 4) + 3.2 * fbm(n2, x * 0.017, z * 0.017, 3) + 0.5 * n2(x * 0.11, z * 0.11);
  }
  function height(x, z) {
    let h = rawHeight(x, z);
    // el sendero se asienta y suaviza el terreno
    const pd = pathDist(x, z);
    const pm = smoothstep(4.5, 1.0, pd);
    if (pm > 0) h -= pm * (0.25 + 0.4 * (0.5 + 0.5 * n1(x * 0.3, z * 0.3)) * 0.3);
    // claro algo más llano
    const cd = Math.hypot(x - clearing.x, z - clearing.y);
    const cm = smoothstep(40, 12, cd);
    if (cm > 0) h = h * (1 - cm * 0.5) + rawHeight(clearing.x, clearing.y) * cm * 0.5;
    return h;
  }
  return { height, pathDist, curve, clearing };
}

export function buildGroundGeometry(terrain, bounds, seg) {
  const [minX, minZ, maxX, maxZ] = bounds;
  const g = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ, seg, seg);
  g.rotateX(-Math.PI / 2);
  g.translate((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
  const p = g.attributes.position;
  const path = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    p.setY(i, terrain.height(x, z));
    path[i] = smoothstep(2.4, 0.7, terrain.pathDist(x, z));
  }
  g.setAttribute('aPath', new THREE.BufferAttribute(path, 1));
  g.computeVertexNormals();
  return g;
}

/** Suelo de bosque: hojarasca y agujas + sendero de tierra y piedras + musgo en pendientes. */
export function createForestGroundMaterial({ floor, trail, moss }) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  const uniforms = {
    fDiff: { value: floor.diff }, fNor: { value: floor.nor }, fArm: { value: floor.arm },
    tDiff: { value: trail.diff }, tNor: { value: trail.nor }, tArm: { value: trail.arm },
    mDiff: { value: moss.diff }, mNor: { value: moss.nor }, mArm: { value: moss.arm },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    addWorldVaryings(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPath; varying float vPath;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPath = aPath;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D fDiff, fNor, fArm, tDiff, tNor, tArm, mDiff, mNor, mArm;
        varying float vPath;
        vec3 planarN(sampler2D t, vec2 uv, vec3 gN, float k) {
          vec3 n = texture2D(t, uv).xyz * 2.0 - 1.0;
          return normalize(vec3(n.x, 0.0, -n.y) * k + gN);
        }`)
      .replace('#include <map_fragment>', /* glsl */`
        vec3 gN = normalize(vWNrm);
        vec2 p = vWPos.xz;
        float macro = vfbm(p * 0.03);
        float micro = vfbm(p * 0.4);
        float slope = 1.0 - gN.y;
        float pathW = smoothstep(0.25, 0.75, vPath + (micro - 0.5) * 0.5);
        float mossW = (1.0 - pathW) * smoothstep(0.62, 0.85, macro + slope * 1.2 + (micro - 0.5) * 0.3) * 0.85;

        vec2 uvF = p * 0.28;
        vec3 fCol = mix(texture2D(fDiff, uvF).rgb, texture2D(fDiff, p * 0.071).rgb, 0.35) * mix(vec3(0.75, 0.72, 0.68), vec3(1.1, 1.02, 0.92), macro);
        vec3 fArmV = texture2D(fArm, uvF).rgb;
        vec3 fN = planarN(fNor, uvF, gN, 1.0);

        vec2 uvT = p * 0.35;
        vec3 tCol = texture2D(tDiff, uvT).rgb * vec3(1.0, 0.86, 0.7);
        vec3 tArmV = texture2D(tArm, uvT).rgb;
        vec3 tN = planarN(tNor, uvT, gN, 1.1);

        vec2 uvM = p * 0.25;
        vec3 mCol = texture2D(mDiff, uvM).rgb * vec3(0.85, 1.0, 0.75);
        vec3 mArmV = texture2D(mArm, uvM).rgb;
        vec3 mN = planarN(mNor, uvM, gN, 0.9);

        float baseW = max(0.0, 1.0 - pathW - mossW);
        vec3 albedo = fCol * baseW + tCol * pathW + mCol * mossW;
        vec3 arm = fArmV * baseW + tArmV * pathW + mArmV * mossW;
        vec3 tNrm = normalize(fN * baseW + tN * pathW + mN * mossW);
        diffuseColor.rgb *= albedo;
      `)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(arm.g, 0.3, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(tNrm, 0.0)).xyz);')
      .replace('#include <aomap_fragment>', `
        reflectedLight.indirectDiffuse *= arm.r;
        reflectedLight.indirectSpecular *= arm.r;`);
  };
  mat.customProgramCacheKey = () => 'forest-ground';
  return mat;
}
