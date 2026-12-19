import * as THREE from 'three';
import { createNoise2D, fbm, ridged, smoothstep } from '../../core/noise.js';
import { addWorldVaryings } from '../../core/materials.js';

/**
 * Valle glaciar con un lago helado, la arista de una cumbre (donde está el mirador) al sur y una
 * cordillera alta al norte, bajo la aurora. Alturas en metros sobre el lago (y = 0).
 */
export function createMountains(seed = 8) {
  const n1 = createNoise2D(seed), n2 = createNoise2D(seed + 1), n3 = createNoise2D(seed + 2);
  const LAKE = { x: 0, z: 0, r: 240 };
  // picos: [x, z, altura, radio]
  const PEAKS = [
    [-3200, -6400, 1250, 2600], [800, -7600, 1600, 3000], [4200, -6000, 1150, 2300], [-6800, -4200, 1100, 2600],
    [7200, -2400, 1000, 2400], [-1600, 4200, 1300, 2400], [3600, 4600, 1100, 2200], [-5600, 3600, 1000, 2200],
  ];
  const RIDGE = { z: 820, h: 480, w: 240 };

  const lakeDist = (x, z) => Math.hypot((x - LAKE.x) * 0.7, z - LAKE.z) / (LAKE.r * (1 + 0.15 * n1(Math.atan2(z, x) * 1.2, 4)));

  function height(x, z) {
    // fondo del valle (en U) a lo largo del eje X
    const vz = z - 120 * n2(x * 0.0007, 1.3);
    let h = 20 + 380 * (1 - Math.exp(-Math.pow(vz / 1700, 2))) + 14 * fbm(n1, x * 0.002, z * 0.002, 3);
    // cordillera: picos con aristas (ruido ridged) que se suman a la ladera
    let m = 0;
    for (const [px, pz, ph, pr] of PEAKS) {
      const d = Math.hypot(x - px, z - pz) / pr;
      if (d < 1) m = Math.max(m, 1.7 * ph * Math.pow(1 - d, 1.5));
    }
    const r = ridged(n2, x * 0.0005, z * 0.0005, 6);
    h += m * (0.55 + 0.6 * r) + 170 * r * smoothstep(900, 3200, Math.abs(vz));
    // arista de la cumbre del mirador
    const rz = z - RIDGE.z - 60 * n3(x * 0.0015, 2);
    const ridgeH = RIDGE.h * Math.exp(-Math.pow(x / 1500, 2)) * Math.exp(-Math.pow(rz / RIDGE.w, 2) * (rz < 0 ? 1.2 : 0.6));
    h = Math.max(h, h * 0.4 + ridgeH * (0.9 + 0.12 * ridged(n1, x * 0.0015, z * 0.0015, 3)));
    // detalle de roca y canales de aludes
    h += 7 * ridged(n3, x * 0.008, z * 0.008, 4) * smoothstep(80, 300, h);
    // lago: hondonada plana
    const lk = smoothstep(1.05, 0.85, lakeDist(x, z));
    h = h * (1 - lk) + -2.5 * lk;
    return h;
  }

  return { height, LAKE, PEAKS, RIDGE, lakeDist };
}

/**
 * Malla de terreno (hole: los vértices dentro se hunden, para el anillo lejano). skirt (m): faldón
 * vertical en el borde, para que no se vea una rendija donde la malla de detalle se junta con la
 * más gruesa (que no puede seguir los cráteres pequeños).
 */
export function buildTerrain(height, bounds, seg, hole = null, skirt = 0) {
  const [minX, minZ, maxX, maxZ] = bounds;
  const g = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ, seg, seg);
  g.rotateX(-Math.PI / 2);
  g.translate((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
  const p = g.attributes.position;
  // solo se hunden los vértices a más de 1,5 celdas dentro del agujero: así ningún triángulo que
  // cruce el borde asoma fuera de la malla más detallada (se veía como una zanja)
  const m = 1.5 * Math.max((maxX - minX) / seg, (maxZ - minZ) / seg);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    let y = height(x, z);
    if (hole && x > hole[0] && x < hole[2] && z > hole[1] && z < hole[3]) {
      // en la franja de solape queda medio metro por debajo de la malla de detalle (no asoma)
      y -= (x > hole[0] + m && x < hole[2] - m && z > hole[1] + m && z < hole[3] - m) ? 60 : 0.15;
    }
    p.setY(i, y);
  }
  g.computeVertexNormals();
  if (skirt > 0) addSkirt(g, seg, skirt);
  g.computeBoundingSphere();
  return g;
}

/** Añade un faldón (copia del borde bajada `depth` m) a una PlaneGeometry de seg×seg ya deformada. */
function addSkirt(g, seg, depth) {
  const p = g.attributes.position, nrm = g.attributes.normal, w = seg + 1;
  const border = [];
  for (let i = 0; i < seg; i++) border.push(i);                       // fila superior →
  for (let j = 0; j < seg; j++) border.push(j * w + seg);             // columna derecha ↓
  for (let i = seg; i > 0; i--) border.push(seg * w + i);             // fila inferior ←
  for (let j = seg; j > 0; j--) border.push(j * w);                   // columna izquierda ↑
  const n0 = p.count, nb = border.length;
  const pos = new Float32Array((n0 + nb) * 3), nor = new Float32Array((n0 + nb) * 3);
  pos.set(p.array); nor.set(nrm.array);
  border.forEach((v, k) => {
    pos.set([p.getX(v), p.getY(v) - depth, p.getZ(v)], (n0 + k) * 3);
    nor.set([nrm.getX(v), nrm.getY(v), nrm.getZ(v)], (n0 + k) * 3);
  });
  const idx = Array.from(g.index.array);
  for (let k = 0; k < nb; k++) {
    const a = border[k], b = border[(k + 1) % nb], a2 = n0 + k, b2 = n0 + ((k + 1) % nb);
    idx.push(a, a2, b, b, a2, b2, a, b, a2, b, b2, a2); // dos caras: se ve desde ambos lados
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (g.attributes.uv) {
    const uv = new Float32Array((n0 + nb) * 2); uv.set(g.attributes.uv.array);
    border.forEach((v, k) => uv.set([g.attributes.uv.getX(v), g.attributes.uv.getY(v)], (n0 + k) * 2));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  g.setIndex(idx);
}

/**
 * Nieve y roca: nieve (con sastrugi del viento, destellos de cristales de hielo y un azul más
 * profundo en las sombras) que cubre todo salvo las paredes de roca; en las repisas de roca
 * también se acumula nieve.
 */
export function createSnowMaterial({ snow, rock }, { glintDir }) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  const uniforms = {
    sDiff: { value: snow.diff }, sNor: { value: snow.nor }, sArm: { value: snow.arm },
    rDiff: { value: rock.diff }, rNor: { value: rock.nor }, rArm: { value: rock.arm },
    uGlintDir: { value: glintDir }, uGlintCol: { value: new THREE.Color(0.5, 1.0, 0.75) },
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    addWorldVaryings(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D sDiff, sNor, sArm, rDiff, rNor, rArm; uniform vec3 uGlintDir, uGlintCol;')
      .replace('#include <map_fragment>', /* glsl */`
        vec3 gN = normalize(vWNrm);
        vec3 tw = triWeights(gN);
        float slope = 1.0 - gN.y;
        vec2 pxz = vWPos.xz;
        float dist = distance(vWPos, cameraPosition);
        float macro = vfbm(pxz * 0.004);
        vec3 snowCol = mix(texture2D(sDiff, pxz * 0.25).rgb, texture2D(sDiff, pxz * 0.031).rgb, 0.5);
        snowCol = vec3(dot(snowCol, vec3(0.33))) * vec3(0.95, 0.97, 1.0) * 1.15;
        vec3 sArmV = texture2D(sArm, pxz * 0.25).rgb;
        vec3 sn = texture2D(sNor, pxz * 0.25).xyz * 2.0 - 1.0;
        // sastrugi: crestas que talla el viento (solo cerca)
        float ph = dot(pxz, vec2(0.83, 0.55)) * 0.9 + vfbm(pxz * 0.06) * 6.0;
        float sg = sin(ph) * (1.0 - smoothstep(0.5, 1.5, fwidth(ph)));
        vec3 snowN = normalize(gN + vec3(sn.x, 0.0, -sn.y) * 0.3 + vec3(0.83, 0.0, 0.55) * sg * 0.08);
        // roca
        vec3 rockCol = mix(triSample(rDiff, vWPos, tw, 0.05).rgb, triSample(rDiff, vWPos, tw, 0.012).rgb, 0.4) * 0.8;
        vec3 rArmV = triSample(rArm, vWPos, tw, 0.05).rgb;
        vec3 rockN = triNormal(rNor, vWPos, gN, tw, 0.05, 1.5);
        float rw = smoothstep(0.32, 0.5, slope + (macro - 0.5) * 0.25 + (vfbm(pxz * 0.05) - 0.5) * 0.2);
        // en la roca, nieve en repisas según la normal detallada
        rw *= 1.0 - smoothstep(0.75, 0.92, rockN.y) * 0.9;
        vec3 albedo = mix(snowCol, rockCol, rw);
        vec3 arm = mix(sArmV, rArmV, rw);
        vec3 tN = normalize(mix(snowN, rockN, rw));
        diffuseColor.rgb *= albedo;
        // destellos de cristales de hielo
        vec2 cell = floor(pxz * 45.0);
        vec3 fnrm = normalize(gN + vec3(hash12(cell) - 0.5, 0.0, hash12(cell + 9.3) - 0.5) * 1.4);
        vec3 Vw = normalize(cameraPosition - vWPos);
        float glint = pow(max(dot(fnrm, normalize(uGlintDir + Vw)), 0.0), 600.0) * step(0.8, hash12(cell + 2.2))
                    * (1.0 - smoothstep(4.0, 18.0, dist)) * (1.0 - rw);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(arm.g, 0.45, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(tN, 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += uGlintCol * glint * 3.0;')
      .replace('#include <aomap_fragment>', `
        reflectedLight.indirectDiffuse *= mix(1.0, arm.r, 0.6);
        reflectedLight.indirectSpecular *= arm.r * 0.5;`);
  };
  mat.customProgramCacheKey = () => 'nieve-cumbre';
  return mat;
}
