import * as THREE from 'three';
import { mulberry32 } from '../../core/noise.js';
import { addWorldVaryings } from '../../core/materials.js';

/**
 * Prisma hexagonal con punta (radio 1, longitud 1 sobre +Y, base en 0). tip = fracción de la
 * longitud que ocupa la punta. Las caras laterales son planas (normales por cara).
 */
export function crystalGeometry(tip = 0.08) {
  const pts = [];
  const ring = (y, r) => Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * Math.PI * 2;
    return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
  });
  const b0 = ring(-0.02, 1), b1 = ring(1 - tip, 1), apex = new THREE.Vector3(0, 1, 0);
  // terminación ligeramente desplazada (cristales reales rara vez son simétricos)
  apex.x += 0.12; apex.z -= 0.08;
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    pts.push(b0[i], b1[i], b1[j], b0[i], b1[j], b0[j]);
    pts.push(b1[i], apex, b1[j]);
  }
  const g = new THREE.BufferGeometry().setFromPoints(pts);
  // coordenada a lo largo del eje (0 base → 1 punta) para bandas de crecimiento
  g.computeVertexNormals();
  return g;
}

/**
 * Material de cristal: superficie muy pulida (reflejos del entorno), interior lechoso con bandas
 * de crecimiento y luz que se difunde dentro del cristal cuando el haz de sol lo atraviesa
 * (aGlow = intensidad, aHit = punto del eje donde entra la luz).
 */
export function createCrystalMaterial({ beam }) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.1, metalness: 0, envMapIntensity: 1.6, ior: 1.54,
    transmission: 0.75, thickness: 1.2, attenuationDistance: 2.5, attenuationColor: new THREE.Color(0.9, 0.85, 0.8),
  });
  const uniforms = { uBeamO: { value: beam.origin }, uBeamD: { value: beam.dir }, uBeamR: { value: beam.radius }, uSunCol: { value: beam.color } };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    addWorldVaryings(shader, { instanced: true });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aGlow; varying vec3 vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uBeamO, uBeamD, uSunCol; uniform float uBeamR; varying vec3 vGlow;')
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        // fibras a lo largo del eje y velos internos (yeso fibroso / cuarzo lechoso)
        float ang = atan(vLPos.z, vLPos.x);
        float fib = vnoise(vec2(ang * 5.0, vLPos.y * 2.0)) * 0.7 + vnoise(vec2(ang * 17.0, vLPos.y * 5.0)) * 0.3;
        float veil = smoothstep(0.35, 0.8, vnoise(vec2(ang * 3.0 + vLPos.y * 7.0, vLPos.y * 2.0)));
        float bands = fib;
        vec3 crystalCol = diffuseColor.rgb;
        diffuseColor.rgb *= 0.2 + 0.2 * veil + 0.03 * fib;`)
      .replace('#include <emissivemap_fragment>', /* glsl */`#include <emissivemap_fragment>
        vec3 Vw = normalize(cameraPosition - vWPos);
        float ndv = abs(dot(normalize(vWNrm), Vw));
        float rim = pow(1.0 - ndv, 3.0);
        // espesor aparente: el centro de cada cara "deja ver" el interior, más oscuro y saturado
        float depthTint = mix(0.6, 1.0, ndv);
        // luz del haz que entra en el cristal y se difunde a lo largo del eje
        float dAlong = abs(vLPos.y - vGlow.y) * vGlow.z;
        float along = exp(-dAlong / 3.5) + 2.5 * exp(-dAlong / 0.8);
        totalEmissiveRadiance += crystalCol * crystalCol * uSunCol * vGlow.x * (0.01 + 1.4 * along) * (0.5 + 0.4 * fib + 0.7 * veil) * depthTint;
        // contacto directo con el haz (zona iluminada dentro del volumen del cristal)
        vec3 q = vWPos - uBeamO;
        float db = length(q - uBeamD * dot(q, uBeamD));
        totalEmissiveRadiance += crystalCol * uSunCol * exp(-db * db / (uBeamR * uBeamR)) * 1.2;
        // brillo propio muy tenue para que se lean en la penumbra
        totalEmissiveRadiance += crystalCol * crystalCol * (0.0015 + 0.004 * veil + 0.006 * rim);`);
  };
  mat.customProgramCacheKey = () => 'cristal-gruta';
  return mat;
}

/** Distancia mínima entre el eje del cristal (p0 + t·d, t∈[0,L]) y la recta del haz. Devuelve {dist, t}. */
function segToLine(p0, d, L, o, bd) {
  const w0 = new THREE.Vector3().subVectors(p0, o);
  const a = d.dot(d), b = d.dot(bd), c = bd.dot(bd), dd = d.dot(w0), e = bd.dot(w0);
  const den = a * c - b * b;
  let t = den > 1e-6 ? (b * e - c * dd) / den : 0;
  t = THREE.MathUtils.clamp(t, 0, L);
  const p = p0.clone().addScaledVector(d, t);
  const q = p.clone().sub(o);
  const dist = q.sub(bd.clone().multiplyScalar(q.dot(bd))).length();
  return { dist, t };
}

/** Distancia hasta salir del elipsoide de la gruta (aprox., radios reducidos) o tocar el suelo. */
function freeLength(cave, p, d) {
  const { C, R } = cave;
  const k = 0.9;
  const ox = (p.x - C.x) / (R.x * k), oy = (p.y - C.y) / (R.y * k), oz = (p.z - C.z) / (R.z * k);
  const dx = d.x / (R.x * k), dy = d.y / (R.y * k), dz = d.z / (R.z * k);
  const A = dx * dx + dy * dy + dz * dz, B = 2 * (ox * dx + oy * dy + oz * dz), Cc = ox * ox + oy * oy + oz * oz - 1;
  const disc = B * B - 4 * A * Cc;
  let t = disc > 0 ? (-B + Math.sqrt(disc)) / (2 * A) : 0;
  if (d.y < -0.05) t = Math.min(t, (p.y - 0.5) / -d.y);
  return Math.max(0, t);
}

export const CRYSTAL_COLORS = {
  milky: [[0.95, 0.9, 0.78], [0.9, 0.88, 0.82], [0.98, 0.86, 0.66]],
  amethyst: [[0.62, 0.42, 0.95], [0.5, 0.3, 0.85], [0.75, 0.55, 1.0]],
  ice: [[0.6, 0.85, 1.0], [0.5, 0.78, 0.95]],
};

/**
 * Reparte los cristales. Devuelve listas { pos, dir, radius, length, color, glow:[g, hit] } para:
 * beams (vigas gigantes que cruzan la gruta) y small (racimos en paredes y suelo).
 */
export function placeCrystals(cave, beam, { beams = 46, clusters = 260, through = 4, keepClear = [] } = {}) {
  const rand = mulberry32(17);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const up = new THREE.Vector3(0, 1, 0);
  const out = { beams: [], small: [] };
  const clearOK = (p, d, L, r) => {
    for (const c of keepClear) {
      const { dist } = segToLine(p, d, L, c.p, c.d ?? up);
      if (dist < c.r + r) return false;
    }
    return true;
  };
  const glowOf = (p, d, L, r) => {
    const { dist, t } = segToLine(p, d, L, beam.origin, beam.dir);
    const R = beam.radius;
    const g = 1 - THREE.MathUtils.smoothstep(dist, r + 0.3 * R, r + 1.1 * R);
    return [g, t / L];
  };

  // vigas gigantes: nacen en las paredes bajas y cruzan hacia el centro subiendo
  const dir = new THREE.Vector3(), p = new THREE.Vector3();
  for (let guard = 0; out.beams.length < beams && guard < 5000; guard++) {
    const az = rand() * Math.PI * 2, el = -0.25 + rand() * 0.55;
    dir.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)).normalize();
    cave.wallPoint(dir, p);
    if (p.y < cave.floorH(p.x, p.z) + 0.5) p.y = cave.floorH(p.x, p.z) + 0.3;
    // dirección: hacia dentro (hacia el centro, a media altura), con dispersión
    const target = new THREE.Vector3((rand() - 0.5) * 50, 3 + rand() * 12, (rand() - 0.5) * 34);
    const d = target.sub(p).normalize();
    d.x += (rand() - 0.5) * 0.3; d.y += (rand() - 0.3) * 0.2; d.z += (rand() - 0.5) * 0.3; d.normalize();
    const root = p.clone().addScaledVector(d, -2.5); // enterrado en la pared
    const free = freeLength(cave, root.clone().addScaledVector(d, 3), d);
    const L = Math.min(free * (0.5 + rand() * 0.45), 52);
    if (L < 12) continue;
    const r = 0.6 + rand() * 0.9 + L * 0.02;
    if (!clearOK(root, d, L, r)) continue;
    out.beams.push({ pos: root, dir: d.clone(), radius: r, length: L, color: pick(CRYSTAL_COLORS.milky), glow: glowOf(root, d, L, r) });
  }

  // vigas que atraviesan el haz de luz (se encienden por dentro)
  for (let i = 0, guard = 0; i < through && guard < 400; guard++) {
    const tY = 4 + (i / Math.max(1, through - 1)) * 14 + rand() * 2;
    const tq = (beam.origin.y - tY) / -beam.dir.y;
    const Q = beam.origin.clone().addScaledVector(beam.dir, tq);
    const az = (i / through) * Math.PI * 2 + rand() * 1.2, el = -0.15 + rand() * 0.4;
    const d = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    const back = freeLength(cave, Q, d.clone().negate());
    if (back < 10) continue;
    const root = Q.clone().addScaledVector(d, -(back + 2));
    const L = Math.min(back + 2 + freeLength(cave, Q, d) * (0.3 + rand() * 0.4), 55);
    const r = 0.9 + rand() * 0.8;
    if (!clearOK(root, d, L, r)) continue;
    out.beams.push({ pos: root, dir: d, radius: r, length: L, color: pick(CRYSTAL_COLORS.milky), glow: glowOf(root, d, L, r) });
    i++;
  }

  // racimos: un punto de anclaje y varios cristales en abanico
  for (let k = 0, guard = 0; k < clusters && guard < 20000; guard++) {
    let anchor, normal;
    if (rand() < 0.6) { // suelo
      const x = (rand() - 0.5) * cave.R.x * 1.6, z = (rand() - 0.5) * cave.R.z * 1.6;
      if (!cave.inside(new THREE.Vector3(x, cave.floorH(x, z) + 1, z), 3)) continue;
      if (cave.floorH(x, z) < cave.POOL.level + 0.1 && rand() < 0.8) continue;
      anchor = new THREE.Vector3(x, cave.floorH(x, z) - 0.2, z); normal = up.clone();
    } else { // paredes y techo
      dir.set(rand() - 0.5, rand() * 0.55 - 0.3, rand() - 0.5).normalize();
      cave.wallPoint(dir, p);
      if (p.y < cave.floorH(p.x, p.z) + 1) continue;
      if (Math.hypot(p.x - cave.OCULUS.x, p.z - cave.OCULUS.z) < cave.OC_R + 3 && p.y > cave.OCULUS.y - 10) continue;
      anchor = p.clone(); normal = new THREE.Vector3().subVectors(cave.C, p).normalize();
    }
    k++;
    const palette = rand() < 0.45 ? CRYSTAL_COLORS.amethyst : rand() < 0.5 ? CRYSTAL_COLORS.ice : CRYSTAL_COLORS.milky;
    const big = rand() < 0.15 ? 2.2 : 1;
    const n = 4 + Math.floor(rand() * 10);
    for (let i = 0; i < n; i++) {
      const d = normal.clone().add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(1.3)).normalize();
      const L = (0.4 + rand() * rand() * 3.2) * big;
      const r = (0.05 + rand() * 0.16) * big * (0.6 + L * 0.15);
      const pos = anchor.clone().add(new THREE.Vector3(rand() - 0.5, rand() * 0.2, rand() - 0.5).multiplyScalar(0.9 * big)).addScaledVector(d, -0.15);
      if (!clearOK(pos, d, L, r)) continue;
      out.small.push({ pos, dir: d, radius: r, length: L, color: pick(palette), glow: glowOf(pos, d, L, r) });
    }
  }
  return out;
}

/** Malla instanciada para una lista de cristales. */
export function crystalMesh(list, geo, mat, { castShadow = true } = {}) {
  const g = geo.clone();
  const glow = new Float32Array(list.length * 3);
  const m = new THREE.InstancedMesh(g, mat, list.length);
  const q = new THREE.Quaternion(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color(), M = new THREE.Matrix4();
  list.forEach((it, i) => {
    q.setFromUnitVectors(up, it.dir);
    const spin = new THREE.Quaternion().setFromAxisAngle(up, i * 1.7);
    q.multiply(spin);
    s.set(it.radius, it.length, it.radius);
    m.setMatrixAt(i, M.compose(it.pos, q, s));
    m.setColorAt(i, c.setRGB(...it.color));
    glow[i * 3] = it.glow[0]; glow[i * 3 + 1] = it.glow[1]; glow[i * 3 + 2] = it.length;
  });
  g.setAttribute('aGlow', new THREE.InstancedBufferAttribute(glow, 3));
  m.castShadow = castShadow; m.receiveShadow = true;
  m.computeBoundingSphere();
  return m;
}
