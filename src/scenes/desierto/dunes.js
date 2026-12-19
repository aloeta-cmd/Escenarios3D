import * as THREE from 'three';
import { createNoise2D, fbm, smoothstep, clamp } from '../../core/noise.js';
import { addWorldVaryings } from '../../core/materials.js';

/** Dirección hacia la que sopla el viento (plano XZ): las caras de avalancha miran hacia ella. */
export const WIND = new THREE.Vector2(-0.94, 0.34).normalize();

/** Perfil de una duna transversal en u ∈ [0,1): barlovento suave y convexo, cresta afilada y cara de avalancha. */
export const CREST = 0.66;
export function duneProfile(u, crest = CREST) {
  if (u < crest) { const f = u / crest; return 1 - (1 - f) * (1 - f) * (1 - 0.35 * f); }
  const g = (u - crest) / (1 - crest);
  return Math.pow(1 - g, 1.12);
}

const softMax = (a, b, k) => { const h = clamp(0.5 + (b - a) / (2 * k), 0, 1); return a * (1 - h) + b * h + k * h * (1 - h); };

/**
 * Mar de dunas monumental (crestas de 40–130 m) con una salina blanca en una hondonada,
 * rodeada de megadunas, y mesas de roca en el horizonte.
 * Devuelve height(x,z), panMask(x,z) (0–1), phase(x,z) (cresta en fract = CREST) y las mesas.
 */
export function createDesert(seed = 21) {
  const n1 = createNoise2D(seed), n2 = createNoise2D(seed + 1), n3 = createNoise2D(seed + 2), n4 = createNoise2D(seed + 3);
  const PAN = { x: 0, z: 0, r: 300 };
  const PAN_Y = 0;
  const W = WIND, P = new THREE.Vector2(-W.y, W.x); // P: a lo largo de las crestas

  // mesas de roca en el horizonte: [x, z, radio, altura]
  const MESAS = [[-5200, -2600, 700, 420], [-6200, 1400, 900, 560], [3800, -5600, 800, 380], [6000, 3600, 650, 330], [-1800, 6400, 900, 480], [5200, -1200, 500, 300]];

  const panDist = (x, z) => {
    const a = Math.atan2(z - PAN.z, x - PAN.x);
    const wob = 1 + 0.2 * n4(Math.cos(a) * 1.3 + 5, Math.sin(a) * 1.3) + 0.07 * n2(Math.cos(a) * 4, Math.sin(a) * 4);
    return Math.hypot((x - PAN.x) * 0.8, z - PAN.z) / (PAN.r * wob);
  };
  const panMask = (x, z) => smoothstep(1.06, 0.9, panDist(x, z));

  function phase(x, z, L = 720) {
    const wx = x + 120 * fbm(n1, x * 0.0006, z * 0.0006, 3), wz = z + 120 * fbm(n2, x * 0.0006 + 9, z * 0.0006, 3);
    const along = wx * P.x + wz * P.y;
    return (wx * W.x + wz * W.y) / L + 0.5 * n3(along * 0.0011, 2.7) + 0.1 * n1(along * 0.0037, 8.1);
  }

  function dunes(x, z) {
    const pd = panDist(x, z);
    const ring = Math.exp(-Math.pow((pd - 1.9) / 1.2, 2)); // megadunas alrededor de la salina
    const amp = (42 + 40 * (fbm(n4, x * 0.0005, z * 0.0005, 3) * 0.5 + 0.5)) * (1 + 0.45 * ring);
    const s = phase(x, z);
    const d1 = duneProfile(s - Math.floor(s)) * amp;
    // sistema secundario oblicuo (dunas en estrella donde se cruzan)
    const wx = x + 120 * n2(x * 0.001, z * 0.001), wz = z + 120 * n1(x * 0.001 + 3, z * 0.001);
    const s2 = (wx * 0.55 + wz * 0.83) / 430 + 0.4 * n3(wx * 0.0013, wz * 0.0013);
    const d2 = duneProfile(s2 - Math.floor(s2), 0.6) * amp * 0.5;
    let h = softMax(d1, d2, 10);
    h += 8 * fbm(n2, x * 0.002, z * 0.002, 3) + 1.2 * fbm(n3, x * 0.02, z * 0.02, 2);
    return h;
  }

  function mesas(x, z) {
    let h = -Infinity;
    for (const [mx, mz, r, top] of MESAS) {
      const d = Math.hypot(x - mx, (z - mz) * 1.25);
      if (d > r * 1.6) continue;
      const w = 1 + 0.25 * n1(x * 0.0015, z * 0.0015) + 0.1 * n3(x * 0.008, z * 0.008);
      const k = smoothstep(r * w, r * w * 0.8, d);
      const terraces = Math.floor(k * 6) / 6 * 0.35 + k * 0.65;
      h = Math.max(h, top * terraces * (0.92 + 0.08 * fbm(n2, x * 0.004, z * 0.004, 2)) - 20 * (1 - k));
    }
    return h;
  }

  function height(x, z) {
    const pm = panMask(x, z);
    let h = dunes(x, z) + 4;
    // la salina queda en una hondonada plana; las dunas se hunden al acercarse
    h = h * smoothstep(0.9, 2.1, panDist(x, z)) + 2 * (1 - pm);
    h = h * (1 - pm) + (PAN_Y + 0.1 * n1(x * 0.04, z * 0.04)) * pm;
    if (x * x + z * z > 3000 * 3000) h = Math.max(h, mesas(x, z));
    return h;
  }

  return { height, panMask, panDist, phase, PAN, MESAS, WIND };
}

/** Malla de terreno; con hole = [x0,z0,x1,z1] los vértices dentro se hunden (anillo lejano bajo la malla cercana). */
export function buildGround(height, bounds, seg, hole = null) {
  const [minX, minZ, maxX, maxZ] = bounds;
  const g = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ, seg, seg);
  g.rotateX(-Math.PI / 2);
  g.translate((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    let y = height(x, z);
    if (hole && x > hole[0] && x < hole[2] && z > hole[1] && z < hole[3]) y -= 40;
    p.setY(i, y);
  }
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/**
 * Material de arena: arena roja en dos escalas, ondulaciones de viento (rizaduras y megarrizaduras) en
 * barlovento, estrías de avalancha en las caras de sotavento, destellos de granos al sol, arcilla agrietada
 * en la salina y roca en las mesas.
 */
export function createSandMaterial({ sand, clay, rock }, { sunDir, sunColor, panMask }) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  // máscara de la salina en una textura (evita repetir el ruido en el shader)
  const RES = 256, EXT = 520;
  const data = new Uint8Array(RES * RES);
  for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) {
    const x = -EXT + ((i + 0.5) / RES) * 2 * EXT, z = -EXT + ((j + 0.5) / RES) * 2 * EXT;
    data[j * RES + i] = Math.round(panMask(x, z) * 255);
  }
  const panTex = new THREE.DataTexture(data, RES, RES, THREE.RedFormat);
  panTex.minFilter = panTex.magFilter = THREE.LinearFilter;
  panTex.needsUpdate = true;

  const uniforms = {
    sDiff: { value: sand.diff }, sNor: { value: sand.nor }, sArm: { value: sand.arm },
    cDiff: { value: clay.diff }, cNor: { value: clay.nor }, cArm: { value: clay.arm },
    rDiff: { value: rock.diff }, rNor: { value: rock.nor }, rArm: { value: rock.arm },
    uPan: { value: panTex }, uPanExt: { value: EXT },
    uWind: { value: new THREE.Vector2(WIND.x, WIND.y) },
    uSunDirW: { value: sunDir }, uSunCol: { value: sunColor.clone() },
  };
  mat.userData.uniforms = uniforms;
  mat.userData.panTex = panTex;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    addWorldVaryings(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D sDiff, sNor, sArm, cDiff, cNor, cArm, rDiff, rNor, rArm, uPan;
        uniform float uPanExt; uniform vec2 uWind; uniform vec3 uSunDirW, uSunCol;
        // rizadura asimétrica: devuelve (altura, derivada) para una fase
        vec2 ripple(float ph) {
          float f = fract(ph);
          float h = f < 0.7 ? f / 0.7 : (1.0 - f) / 0.3;
          float d = f < 0.7 ? 1.0 / 0.7 : -1.0 / 0.3;
          return vec2(h * h * (3.0 - 2.0 * h), d * 6.0 * h * (1.0 - h));
        }`)
      .replace('#include <map_fragment>', /* glsl */`
        vec3 gN = normalize(vWNrm);
        float slope = 1.0 - gN.y;
        vec2 pxz = vWPos.xz;
        float dist = distance(vWPos, cameraPosition);
        float macro = vfbm(pxz * 0.006);
        float micro = vfbm(pxz * 0.19);
        vec2 puv = pxz / (2.0 * uPanExt) + 0.5;
        float pan = all(greaterThan(puv, vec2(0.0))) && all(lessThan(puv, vec2(1.0))) ? texture2D(uPan, puv).r : 0.0;

        // arena: dos escalas + variación de color (crestas claras, hondonadas más rojas)
        vec3 sA = texture2D(sDiff, pxz * 0.35).rgb, sB = texture2D(sDiff, pxz * 0.047).rgb;
        vec3 sandCol = mix(sA, sB, 0.5);
                vec3 tint = mix(vec3(1.5, 0.92, 0.55), vec3(1.65, 1.08, 0.7), smoothstep(0.3, 0.8, macro));
        tint = mix(tint * vec3(0.92, 0.86, 0.84), tint, smoothstep(4.0, 70.0, vWPos.y));
        sandCol *= tint * mix(0.92, 1.06, micro);
        vec3 sArmV = texture2D(sArm, pxz * 0.35).rgb;
        vec3 sn = texture2D(sNor, pxz * 0.35).xyz * 2.0 - 1.0;

        // ondulaciones de viento: perpendiculares al viento, deformadas por ruido; se apagan
        // en la cara de avalancha, en la salina y cuando son más finas que un píxel
        float warp = vfbm(pxz * 0.08) * 6.0 + vfbm(pxz * 0.6) * 0.8;
        float ph1 = dot(pxz, uWind) * 7.0 + warp * 2.2;
        float ph2 = dot(pxz, uWind) * 0.62 + warp * 0.35;
        float fw1 = fwidth(ph1), fw2 = fwidth(ph2);
        float rippleMask = (1.0 - smoothstep(0.16, 0.26, slope)) * (1.0 - pan);
        vec2 r1 = ripple(ph1) * (1.0 - smoothstep(0.15, 0.5, fw1));
        vec2 r2 = ripple(ph2) * (1.0 - smoothstep(0.15, 0.5, fw2));
        vec2 grad = uWind * (r1.y * 0.04 + r2.y * 0.022) * rippleMask;
        // estrías de avalancha en sotavento
        vec2 tang = normalize(vec2(-gN.z, gN.x) + 1e-5);
        float streak = vfbm(vec2(dot(pxz, tang) * 0.7, vWPos.y * 0.03));
        float lee = smoothstep(0.14, 0.24, slope) * (1.0 - pan);
        sandCol *= mix(1.0, 0.9 + 0.2 * streak, lee);
        sandCol *= 1.0 - 0.06 * r1.x * rippleMask * (1.0 - smoothstep(0.15, 0.5, fw1));
        vec3 sandN = normalize(gN + vec3(sn.x, 0.0, -sn.y) * 0.35 - vec3(grad.x, 0.0, grad.y));

        // arcilla blanca agrietada de la salina
        vec3 clayCol = texture2D(cDiff, pxz * 0.12).rgb;
        clayCol = mix(vec3(dot(clayCol, vec3(0.33))), clayCol, 0.35) * vec3(1.08, 0.96, 0.84) * mix(0.9, 1.05, macro);
        vec3 cArmV = texture2D(cArm, pxz * 0.12).rgb;
        vec3 cn = texture2D(cNor, pxz * 0.12).xyz * 2.0 - 1.0;
        vec3 clayN = normalize(gN + vec3(cn.x, 0.0, -cn.y) * 0.8);
        // orla: arena que invade la arcilla
        float fringe = smoothstep(0.35, 0.75, pan + (micro - 0.5) * 0.5);

        // roca en las mesas (pendientes muy fuertes)
        vec3 tw = triWeights(gN);
        float rockW = smoothstep(0.38, 0.55, slope + (macro - 0.5) * 0.1);
        vec3 rockCol = triSample(rDiff, vWPos, tw, 0.02).rgb * vec3(1.2, 0.95, 0.8);
        vec3 rArmV = triSample(rArm, vWPos, tw, 0.02).rgb;
        vec3 rockN = triNormal(rNor, vWPos, gN, tw, 0.02, 1.2);

        vec3 albedo = mix(sandCol, clayCol, fringe);
        vec3 arm = mix(sArmV, cArmV, fringe);
        vec3 tN = normalize(mix(sandN, clayN, fringe));
        albedo = mix(albedo, rockCol, rockW); arm = mix(arm, rArmV, rockW); tN = normalize(mix(tN, rockN, rockW));
        diffuseColor.rgb *= albedo;
        float tAO = arm.r;

        // destellos de granos de cuarzo al sol (solo cerca)
        vec2 cell = floor(pxz * 60.0);
        float rnd = hash12(cell);
        vec3 fn = normalize(gN + vec3(hash12(cell + 3.1) - 0.5, 0.0, hash12(cell + 7.7) - 0.5) * 1.2);
        vec3 Vw = normalize(cameraPosition - vWPos);
        float gl = pow(max(dot(fn, normalize(uSunDirW + Vw)), 0.0), 900.0) * step(0.86, rnd);
        float glint = gl * (1.0 - smoothstep(6.0, 22.0, dist)) * (1.0 - rockW) * (1.0 - fringe * 0.7) * max(uSunDirW.y, 0.0);
      `)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(arm.g, mix(0.8, 0.5, rockW), 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(tN, 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += uSunCol * glint * 6.0;')
      .replace('#include <aomap_fragment>', `
        float ambientOcclusion = mix(1.0, tAO, 0.7);
        reflectedLight.indirectDiffuse *= ambientOcclusion;
        // la arena es muy mate: el brillo especular a ras (sol y cielo) la blanquearía
        reflectedLight.indirectSpecular *= ambientOcclusion * mix(0.25, 0.6, rockW);
        reflectedLight.directSpecular *= mix(0.2, 0.6, rockW);`);
  };
  mat.customProgramCacheKey = () => 'sand-desierto';
  return mat;
}
