import * as THREE from 'three';
import { createNoise2D, fbm, ridged, smoothstep, mulberry32 } from '../../core/noise.js';
import { addWorldVaryings } from '../../core/materials.js';

const MOON_R = 1737400; // m: curvatura (el horizonte lunar está mucho más cerca que en la Tierra)

/**
 * Tierras altas lunares (diseño propio): llanura ondulada saturada de cráteres de todos los tamaños
 * (distribución de potencias, frescos y erosionados), un gran cráter de 1,4 km junto al mirador y
 * macizos lejanos. Las alturas incluyen la caída por la curvatura.
 */
export function createLunarTerrain(seed = 5) {
  const n1 = createNoise2D(seed), n2 = createNoise2D(seed + 1);
  const rand = mulberry32(seed);
  const BIG = { x: 0, z: -950, r: 700 };
  const VIEW = { x: 30, z: BIG.z + BIG.r * 0.97 };
  // zona de detalle (malla de 1 m): los cráteres pequeños solo existen aquí, con transición al borde
  const CLOSE = [VIEW.x - 260, VIEW.z - 300, VIEW.x + 260, VIEW.z + 220];
  const M = 130;
  const detail = (x, z) => smoothstep(CLOSE[0], CLOSE[0] + M, x) * smoothstep(CLOSE[2], CLOSE[2] - M, x) * smoothstep(CLOSE[1], CLOSE[1] + M, z) * smoothstep(CLOSE[3], CLOSE[3] - M, z);
  const craters = [];
  const add = (x, z, r, fresh) => craters.push({ x, z, r, fresh });
  add(BIG.x, BIG.z, BIG.r, 0.85);
  add(-2600, -3400, 1300, 0.4); add(3800, -2200, 900, 0.5); add(-4200, 1500, 1100, 0.35); add(2600, 2800, 650, 0.6);
  // población: N(>r) ∝ r^-2 (más pequeños cuanto más cerca del mirador, para el detalle)
  for (let i = 0; i < 9000; i++) {
    const near = rand() < 0.7;
    const ext = near ? 1800 : 9000;
    const x = (rand() * 2 - 1) * ext, z = (rand() * 2 - 1) * ext;
    const r = Math.min(near ? 160 : 450, 2.5 / Math.sqrt(1 - rand() * 0.9995));
    add(x, z, r, rand());
  }
  // cráteres pequeños alrededor del mirador (detalle a pie)
  for (let i = 0; i < 5000; i++) {
    const x = BIG.x + (rand() * 2 - 1) * 700, z = BIG.z + BIG.r + (rand() * 2 - 1) * 600;
    add(x, z, Math.min(12, 1.2 / Math.sqrt(1 - rand() * 0.995)), rand());
  }
  // rejilla de búsqueda (celdas de 100 m) con los cráteres que influyen en cada celda
  const CELL = 100, EXT = 12000, NC = Math.ceil((2 * EXT) / CELL);
  const grid = new Map();
  for (const c of craters) {
    const R = c.r * 2.6;
    const i0 = Math.floor((c.x - R + EXT) / CELL), i1 = Math.floor((c.x + R + EXT) / CELL);
    const j0 = Math.floor((c.z - R + EXT) / CELL), j1 = Math.floor((c.z + R + EXT) / CELL);
    for (let j = Math.max(0, j0); j <= Math.min(NC - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(NC - 1, i1); i++) {
      const k = j * NC + i;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(c);
    }
  }

  /** Perfil de un cráter (en unidades de radio): cuenco, borde levantado y manto de eyección. */
  function craterProfile(d, c) {
    const depth = c.r * (0.12 + 0.18 * c.fresh), rim = c.r * (0.02 + 0.05 * c.fresh);
    if (d < 1) {
      const bowl = d * d; // cuenco parabólico con fondo algo plano en los grandes
      const flat = c.r > 300 ? smoothstep(0.0, 0.45, d) : 1;
      return -depth + (depth + rim) * bowl * flat + (c.r > 300 ? -depth * 0.1 * (1 - flat) : 0);
    }
    return rim * Math.pow(d, -3.2) * (1 - smoothstep(2.0, 2.6, d));
  }

  function height(x, z) {
    let h = 40 * fbm(n1, x * 0.00025, z * 0.00025, 4) + 6 * fbm(n2, x * 0.003, z * 0.003, 3);
    // macizos lejanos
    h += 1400 * Math.pow(Math.max(0, ridged(n2, x * 0.00009 + 3, z * 0.00009, 4) - 0.35), 1.5) * smoothstep(5000, 9000, Math.hypot(x, z + 2000));
    const cell = grid.get(Math.floor((z + EXT) / CELL) * NC + Math.floor((x + EXT) / CELL));
    const det = detail(x, z);
    if (cell) for (const c of cell) {
      const d = Math.hypot(x - c.x, z - c.z) / c.r;
      if (d < 2.6) h += craterProfile(d, c) * (c.r >= 15 ? 1 : c.r >= 6 ? 0.35 + 0.65 * det : det);
    }
    // terrazas en la pared del gran cráter
    const db = Math.hypot(x - BIG.x, z - BIG.z) / BIG.r;
    if (db > 0.45 && db < 1) h += 9 * Math.sin(db * 26 + n1(x * 0.004, z * 0.004) * 2) * smoothstep(0.45, 0.6, db) * smoothstep(1.0, 0.9, db);
    // curvatura
    h -= (x * x + z * z) / (2 * MOON_R);
    return h;
  }

  return { height, craters, BIG, VIEW, CLOSE };
}

/**
 * Regolito: gris muy oscuro (albedo ~0,12), dos texturas de polvo lunar en triplanar, tono algo
 * más claro en los bordes de cráteres frescos, y el "efecto oposición" (el suelo brilla más cuando
 * se mira con el sol a la espalda).
 */
export function createRegolithMaterial({ a, b }, { sunDir }) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  const uniforms = {
    aDiff: { value: a.diff }, aNor: { value: a.nor }, aArm: { value: a.arm },
    bDiff: { value: b.diff }, bNor: { value: b.nor }, bArm: { value: b.arm },
    uSun: { value: sunDir },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    addWorldVaryings(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D aDiff, aNor, aArm, bDiff, bNor, bArm; uniform vec3 uSun;')
      .replace('#include <map_fragment>', /* glsl */`
        vec3 gN = normalize(vWNrm);
        vec3 tw = triWeights(gN);
        float dist = distance(vWPos, cameraPosition);
        float mB = smoothstep(0.35, 0.65, vfbm(vWPos.xz * 0.01));
        vec3 cA = mix(triSample(aDiff, vWPos, tw, 0.25).rgb, triSample(aDiff, vWPos, tw, 0.04).rgb, 0.45);
        vec3 cB = triSample(bDiff, vWPos, tw, 0.4).rgb;
        vec3 c = mix(cA, cB, mB);
        float lum = dot(c, vec3(0.333));
        c = mix(vec3(lum), c, 0.25) * vec3(1.0, 0.985, 0.96);      // casi gris neutro
        c *= 0.75 + 0.5 * vfbm(vWPos.xz * 0.0015);                // manchas de albedo a gran escala
        vec3 armV = mix(triSample(aArm, vWPos, tw, 0.25).rgb, triSample(bArm, vWPos, tw, 0.4).rgb, mB);
        vec3 tN = normalize(mix(triNormal(aNor, vWPos, gN, tw, 0.25, 1.4), triNormal(bNor, vWPos, gN, tw, 0.4, 1.2), mB));
        tN = normalize(mix(tN, gN, smoothstep(60.0, 600.0, dist) * 0.6));
        // efecto oposición
        vec3 Vw = normalize(cameraPosition - vWPos);
        float opp = pow(max(dot(Vw, uSun), 0.0), 12.0);
        diffuseColor.rgb *= c * (1.0 + 0.6 * opp);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = 1.0;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(tN, 0.0)).xyz);')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= armV.r; reflectedLight.directSpecular *= 0.3;');
  };
  mat.customProgramCacheKey = () => 'regolito';
  return mat;
}
