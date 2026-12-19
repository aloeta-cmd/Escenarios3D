import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../../core/noise.js';
import { addWorldVaryings } from '../../core/materials.js';

/**
 * Megaciudad (diseño propio): un cañón principal de 90 m de ancho a lo largo de X, flanqueado por
 * megatorres de 250–900 m, con torres más bajas hasta el horizonte. Cada torre se apila en 1–3
 * tramos con retranqueos; algunas son cilíndricas o hexagonales. Puentes aéreos cruzan el cañón.
 */
export const CANYON = { halfWidth: 45, walkY: 150 };

export function planCity(seed = 21) {
  const rand = mulberry32(seed);
  const towers = [];
  const PITCH = 78;
  for (let gx = -18; gx <= 22; gx++) for (let gz = -14; gz <= 14; gz++) {
    const cx = gx * PITCH + (rand() - 0.5) * 18, cz = gz * PITCH + (rand() - 0.5) * 18;
    const w = 30 + rand() * 30, d = 30 + rand() * 30;
    // el cañón queda libre
    if (Math.abs(cz) - d / 2 < CANYON.halfWidth + 4) continue;
    if (rand() < 0.12) continue; // plazas y huecos
    const distC = Math.abs(cz), far = Math.hypot(cx - 200, cz) / 1700;
    let h = (distC < 140 ? 260 + rand() * 450 : 120 + rand() * 360) * (1.15 - 0.45 * Math.min(1, far));
    if (rand() < 0.05) h *= 1.5;
    const shape = rand() < 0.14 ? 'cyl' : rand() < 0.08 ? 'hex' : 'box';
    towers.push({ x: cx, z: cz, w, d, h, shape, seed: rand(), tiers: 1 + Math.floor(rand() * 3), band: rand() });
  }
  // la torre del mirador: la pasarela sale de su fachada norte hacia el cañón
  towers.push({ x: 10, z: -CANYON.halfWidth - 26, w: 64, d: 50, h: 520, shape: 'box', seed: 0.37, tiers: 2, band: 0.2, home: true });
  // una megatorre al fondo del cañón
  towers.push({ x: 1350, z: 150, w: 90, d: 90, h: 980, shape: 'hex', seed: 0.81, tiers: 3, band: 0.9 });
  return towers;
}

/** Geometría fusionada de todas las torres (con aSeed por vértice para el sombreador). */
export function buildTowers(towers, { mobile = false } = {}) {
  const parts = [];
  const push = (g, seed) => {
    const n = g.attributes.position.count;
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute(new Float32Array(n).fill(seed), 1));
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  for (const t of towers) {
    let y = 0, w = t.w, d = t.d;
    const tierH = t.h / t.tiers;
    for (let k = 0; k < t.tiers; k++) {
      const hh = k === t.tiers - 1 ? t.h - y : tierH * (0.9 + 0.2 * ((t.seed * 7 + k) % 1));
      let g;
      if (t.shape === 'cyl') g = new THREE.CylinderGeometry(w / 2, w / 2, hh, mobile ? 16 : 28, 1);
      else if (t.shape === 'hex') g = new THREE.CylinderGeometry(w / 2, w / 2, hh, 6, 1);
      else g = new THREE.BoxGeometry(w, hh, d);
      g.translate(t.x, y + hh / 2, t.z);
      push(g, t.seed);
      // cornisa luminosa entre tramos (se dibuja como banda en el sombreador por altura)
      y += hh;
      w *= 0.78; d *= 0.78;
    }
    // remate: mástil
    if (t.h > 380) {
      const m = new THREE.CylinderGeometry(0.8, 1.6, t.h * 0.12, 6);
      m.translate(t.x, t.h + t.h * 0.06, t.z);
      push(m, t.seed);
    }
  }
  // puentes aéreos sobre el cañón
  const rand = mulberry32(7);
  for (let i = 0; i < 14; i++) {
    const x = -700 + rand() * 1900, y = 60 + rand() * 380, w = 8 + rand() * 10;
    if (Math.abs(x - 10) < 70 && Math.abs(y - CANYON.walkY) < 40) continue;
    const g = new THREE.BoxGeometry(w, 5 + rand() * 4, CANYON.halfWidth * 2 + 30);
    g.translate(x, y, 0);
    push(g, 0.5 + rand() * 0.5);
  }
  const merged = mergeGeometries(parts, false);
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Fachadas: muro cortina oscuro y reflectante con retícula de oficinas (3,2 × 4 m). Cada ventana
 * se enciende según la torre y la planta, con temperaturas de color variadas; bandas de luz en las
 * cornisas y franjas de color en algunas torres. Lejos, la retícula se funde en su luminancia media.
 */
export function createTowerMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.22, metalness: 0.7, envMapIntensity: 0.7 });
  const uniforms = { uTime: { value: 0 }, uWin: { value: 1 } };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    addWorldVaryings(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSeed; varying float vSeed;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSeed = aSeed;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime, uWin; varying float vSeed;')
      .replace('#include <map_fragment>', /* glsl */`
        vec3 N = normalize(vWNrm);
        float roof = step(0.6, abs(N.y));
        vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), N) + vec3(1e-4));
        float u = dot(vWPos, T), v = vWPos.y;
        // retícula de oficinas: módulos de 1,6 m × plantas de 4 m; dos estilos de fachada
        float ribbon = step(0.55, fract(vSeed * 17.3));
        vec2 g = vec2(u / 1.6, v / 4.0);
        vec2 cell = floor(g), f = fract(g);
        vec2 fw = fwidth(g);
        float far = smoothstep(0.2, 0.6, max(fw.x, fw.y));
        float mull = mix(step(0.08, f.x) * step(f.x, 0.92), step(0.03, f.x) * step(f.x, 0.97), ribbon)
                   * step(mix(0.12, 0.3, ribbon), f.y) * step(f.y, mix(0.9, 0.78, ribbon));
        // oficinas encendidas por tramos contiguos de 4–10 módulos en cada planta
        float run = floor((cell.x + floor(hash12(vec2(cell.y, vSeed * 37.0)) * 9.0)) / (4.0 + floor(hash12(vec2(cell.y * 3.1, vSeed)) * 7.0)));
        float litFrac = 0.05 + 0.25 * fract(vSeed * 13.7) * fract(vSeed * 29.1 + 0.3);
        float lit = step(hash12(vec2(run, cell.y) + vSeed * 311.0), litFrac) * mull;
        lit *= 0.75 + 0.25 * hash12(cell + vSeed);
        float temp = hash12(vec2(run * 1.7, cell.y) + vSeed * 53.0);
        vec3 wc = temp < 0.6 ? vec3(0.7, 0.82, 1.0) : temp < 0.93 ? vec3(1.0, 0.75, 0.5) : (temp < 0.97 ? vec3(0.3, 0.95, 1.0) : vec3(1.0, 0.35, 0.85));
        vec3 avg = mix(vec3(0.7, 0.8, 1.0), vec3(1.0, 0.75, 0.5), 0.35) * litFrac * 0.3;
        vec3 winE = mix(wc * lit, avg, far) * (1.0 - roof);
        float glassM = mix(mull, 0.6, far);
        // bandas de luz: cornisas cada 60–120 m y franjas de color
        float bandP = 60.0 + 60.0 * fract(vSeed * 3.1);
        float band = smoothstep(0.6, 0.0, abs(mod(v, bandP) - 1.0)) * (1.0 - roof);
        vec3 bandC = fract(vSeed * 5.3) < 0.5 ? vec3(0.2, 0.9, 1.0) : vec3(1.0, 0.25, 0.7);
        diffuseColor.rgb = mix(mix(vec3(0.06, 0.06, 0.065), vec3(0.015, 0.017, 0.022), glassM), vec3(0.05, 0.05, 0.055), roof);
        vec3 facadeEmit = (winE * 0.5 * uWin + bandC * band * 2.5 * step(0.35, fract(vSeed * 9.1)));`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(mix(0.5, 0.08, glassM), 0.45, far), 0.7, roof);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(mix(mix(0.4, 0.9, glassM), 0.15, far), 0.2, roof);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += facadeEmit;');
  };
  mat.customProgramCacheKey = () => 'megaciudad-torres';
  return mat;
}
