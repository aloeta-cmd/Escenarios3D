import * as THREE from 'three';
import { mulberry32 } from '../../core/noise.js';

// Medidas de la calle (metros). La calle corre a lo largo de Z.
export const STREET = { road: 4.6, facade: 8, z0: -168, z1: 168, curb: 0.15, alley: [16, 24], alleyEnd: 40 };
export const GF = 4.4; // altura de planta baja
export const FH = 3.2; // altura de cada piso

export const STYLES = ['ladrillo', 'revoque', 'hormigon'];

/** Acumulador de caras con atributos de fachada. */
class FacadeBuilder {
  constructor() {
    this.pos = []; this.nrm = []; this.uv = []; this.fac = []; this.lot = []; this.tint = []; this.idx = [];
  }

  /** Cuadrilátero p0, p0+a, p0+a+b, p0+b; normal = a×b. u/v en metros. */
  face(p0, a, b, { uv0 = [0, 0], lot = [0, 0, 1, 1], H = 0, tint = [1, 1, 1] } = {}) {
    const n = new THREE.Vector3().crossVectors(a, b).normalize();
    const la = a.length(), lb = b.length();
    const base = this.pos.length / 3;
    const corners = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const [s, t] of corners) {
      this.pos.push(p0.x + a.x * s + b.x * t, p0.y + a.y * s + b.y * t, p0.z + a.z * s + b.z * t);
      this.nrm.push(n.x, n.y, n.z);
      const u = uv0[0] + s * la, v = uv0[1] + t * lb;
      this.uv.push(u, v);
      this.fac.push(u, v, H);
      this.lot.push(...lot);
      this.tint.push(...tint);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Pared vertical de A a B (en planta); la normal queda a la derecha mirando de A a B (= T×arriba). */
  wall(ax, az, bx, bz, y0, y1, opts = {}) {
    this.face(new THREE.Vector3(ax, y0, az), new THREE.Vector3(bx - ax, 0, bz - az), new THREE.Vector3(0, y1 - y0, 0), { ...opts, uv0: [opts.u0 ?? 0, y0] });
  }

  /** Caja cerrada (molduras, cornisas). */
  box(x0, y0, z0, x1, y1, z1, opts = {}) {
    this.wall(x1, z0, x0, z0, y0, y1, opts);
    this.wall(x0, z1, x1, z1, y0, y1, opts);
    this.wall(x0, z0, x0, z1, y0, y1, opts);
    this.wall(x1, z1, x1, z0, y0, y1, opts);
    this.face(new THREE.Vector3(x0, y1, z0), new THREE.Vector3(0, 0, z1 - z0), new THREE.Vector3(x1 - x0, 0, 0), { ...opts, uv0: [z0, x0] });
    this.face(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1 - x0, 0, 0), new THREE.Vector3(0, 0, z1 - z0), { ...opts, uv0: [x0, z0] });
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aFac', new THREE.Float32BufferAttribute(this.fac, 3));
    g.setAttribute('aLot', new THREE.Float32BufferAttribute(this.lot, 4));
    g.setAttribute('aTint', new THREE.Float32BufferAttribute(this.tint, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/**
 * Genera los solares a ambos lados de la calle.
 * Cada solar: { side, za, zb, fx, depth, H, floors, style, seed, shop, spacing, width, tint }.
 * shop: 0 = sin ventanas, 1 = planta baja cerrada (persianas), 2 = local iluminado.
 */
export function createLots(seed = 3) {
  const rand = mulberry32(seed);
  const lots = [];
  for (const side of [-1, 1]) {
    let z = STREET.z0;
    while (z < STREET.z1) {
      let w = 8 + Math.floor(rand() * 9);
      if (side === 1 && z < STREET.alley[0] && z + w > STREET.alley[0]) w = STREET.alley[0] - z;
      if (side === 1 && z >= STREET.alley[0] && z < STREET.alley[1]) { z = STREET.alley[1]; continue; }
      w = Math.min(w, STREET.z1 - z);
      if (w < 4) { z += w; continue; }
      const floors = 2 + Math.floor(Math.pow(rand(), 0.8) * 8);
      const style = Math.floor(rand() * 3);
      const spacing = 2.4 + rand() * 0.9;
      const tintBase = style === 0 ? [0.85 + rand() * 0.25, 0.8 + rand() * 0.2, 0.78 + rand() * 0.2]
        : style === 1 ? [0.55 + rand() * 0.45, 0.5 + rand() * 0.45, 0.5 + rand() * 0.45] : [0.7 + rand() * 0.3, 0.7 + rand() * 0.3, 0.72 + rand() * 0.3];
      lots.push({
        side, za: z, zb: z + w, fx: side * (STREET.facade + rand() * 0.35), depth: 14,
        floors, H: GF + floors * FH + 0.7, style, seed: rand(), shop: rand() < 0.55 ? 2 : 1, spacing, width: w, tint: tintBase,
      });
      z += w;
    }
  }
  return lots;
}

/** Construye la geometría de los edificios agrupada por estilo (una malla por material). */
export function buildBuildings(lots) {
  const builders = STYLES.map(() => new FacadeBuilder());
  const trim = new FacadeBuilder();
  for (const L of lots) {
    const b = builders[L.style];
    const lot = [L.seed, L.shop, L.spacing, L.width];
    const s = L.side;
    const xmin = s > 0 ? L.fx : L.fx - L.depth, xmax = s > 0 ? L.fx + L.depth : L.fx;
    // fachada principal
    if (s > 0) b.wall(L.fx, L.za, L.fx, L.zb, 0, L.H, { lot, H: L.H, tint: L.tint });
    else b.wall(L.fx, L.zb, L.fx, L.za, 0, L.H, { lot, H: L.H, tint: L.tint });
    // medianeras (sin ventanas) y azotea
    const blank = { lot: [L.seed, 0, 1, 1], H: L.H, tint: L.tint };
    b.wall(xmax, L.za, xmin, L.za, 0, L.H, blank);
    b.wall(xmin, L.zb, xmax, L.zb, 0, L.H, blank);
    b.face(new THREE.Vector3(xmin, L.H, L.za), new THREE.Vector3(0, 0, L.zb - L.za), new THREE.Vector3(xmax - xmin, 0, 0), { ...blank, uv0: [L.za, xmin] });
    // cornisa
    const out = -s; // hacia la calle
    const fx = L.fx;
    const tTint = [0.26 * L.tint[0], 0.26 * L.tint[1], 0.27 * L.tint[2]];
    const ox = (d) => fx + out * d;
    trim.box(Math.min(fx, ox(0.4)), L.H - 0.15, L.za, Math.max(fx, ox(0.4)), L.H + 0.45, L.zb, { lot: [L.seed, 0, 1, 1], tint: tTint });
    // líneas de forjado en revoque y hormigón
    if (L.style > 0) {
      for (let i = 1; i < L.floors; i++) {
        const y = GF + i * FH;
        trim.box(Math.min(fx, ox(0.1)), y - 0.18, L.za, Math.max(fx, ox(0.1)), y, L.zb, { lot: [L.seed, 0, 1, 1], tint: tTint });
      }
    }
    // azotea: casetón de escalera, depósitos y máquinas
    const rr = mulberry32(Math.floor(L.seed * 1e6));
    const nBox = 1 + Math.floor(rr() * 3);
    for (let k = 0; k < nBox; k++) {
      const bw = 1.5 + rr() * 3, bd = 1.5 + rr() * 3, bh = 1 + rr() * 2.4;
      const cx = xmin + 2 + rr() * Math.max(0.1, xmax - xmin - 4 - bw);
      const cz = L.za + 1 + rr() * Math.max(0.1, L.width - 2 - bd);
      trim.box(cx, L.H, cz, cx + bw, L.H + bh, cz + bd, { lot: [L.seed, 0, 1, 1], tint: [0.3, 0.3, 0.32] });
    }
    // banda del rótulo sobre la planta baja
    trim.box(Math.min(fx, ox(0.16)), GF - 0.95, L.za + 0.15, Math.max(fx, ox(0.16)), GF - 0.1, L.zb - 0.15,
      { lot: [L.seed, 0, 1, 1], tint: L.shop === 2 ? [0.12, 0.12, 0.13] : tTint });
  }
  // fondo del callejón y edificios que cierran la calle
  const endLot = (seed, w) => [seed, 1, 2.8, w];
  const ax = STREET.alleyEnd, [a0, a1] = STREET.alley;
  builders[0].wall(ax, a0 - 6, ax, a1 + 6, 0, 22, { lot: endLot(0.37, a1 - a0 + 12), H: 22, tint: [0.9, 0.85, 0.8] });
  builders[2].wall(-40, STREET.z0 - 4, 40, STREET.z0 - 4, 0, 30, { lot: endLot(0.71, 80), H: 30, tint: [0.8, 0.8, 0.85] });
  builders[1].wall(40, STREET.z1 + 4, -40, STREET.z1 + 4, 0, 26, { lot: endLot(0.53, 80), H: 26, tint: [0.75, 0.7, 0.65] });
  return { styles: builders.map((b) => b.geometry()), trim: trim.geometry() };
}

const WINDOW_GLSL = /* glsl */`
  varying vec3 vFac;
  varying vec4 vLot;
  varying vec3 vTint;
  varying vec3 vWP;
  varying vec3 vWN;
  uniform float uTime;
  uniform float uRoomBright;
  float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
  float h21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

  // Mapeo de interiores: el rayo de vista entra en una habitación-caja detrás del vidrio.
  // ro: punto en el vidrio (x lateral, y altura desde el suelo de la habitación, z=0), rd: dirección hacia dentro.
  vec3 roomColor(vec3 ro, vec3 rd, float hw, float H, float D, float rid, float shop) {
    rd.z = max(rd.z, 1e-3);
    vec3 tb = vec3((sign(rd.x) * hw - ro.x) / rd.x, ((rd.y > 0.0 ? H : 0.0) - ro.y) / rd.y, D / rd.z);
    if (abs(rd.x) < 1e-4) tb.x = 1e5;
    if (abs(rd.y) < 1e-4) tb.y = 1e5;
    float t = min(tb.x, min(tb.y, tb.z));
    vec3 p = ro + rd * t;
    float lit = shop > 0.5 ? 1.0 : step(0.62, h11(rid * 91.7));
    float warm = h11(rid * 13.1);
    vec3 lc = shop > 0.5 ? mix(vec3(1.0, 0.82, 0.6), vec3(0.85, 0.95, 1.05), step(0.5, warm))
                        : mix(vec3(1.0, 0.62, 0.32), vec3(1.0, 0.85, 0.65), warm);
    // televisión: luz azul que parpadea
    float tv = step(0.86, h11(rid * 7.7)) * (1.0 - shop);
    if (tv > 0.5) lc = vec3(0.45, 0.6, 1.0) * (0.55 + 0.45 * sin(uTime * (3.0 + rid * 5.0) + sin(uTime * 7.0) * 2.0));
    vec3 wall = mix(vec3(0.75, 0.68, 0.58), vec3(0.55, 0.6, 0.66), h11(rid * 3.3));
    vec3 col;
    float shade;
    if (t == tb.z) {
      col = wall; shade = 1.0;
      // mueble contra la pared del fondo
      float fx = (h11(rid * 5.1) - 0.5) * hw;
      if (shop < 0.5 && p.y < 0.75 + 0.35 * h11(rid * 2.9) && abs(p.x - fx) < 0.45 + 0.4 * h11(rid * 8.3)) col *= 0.25;
    } else if (t == tb.x) {
      col = wall * 0.9; shade = 0.7;
    } else if (rd.y > 0.0) {
      col = vec3(0.85); shade = 1.15; // techo
    } else {
      col = mix(vec3(0.32, 0.22, 0.15), vec3(0.4, 0.4, 0.42), h11(rid * 4.4)); shade = 0.5; // suelo
    }
    // estanterías con productos de colores en los locales
    if (shop > 0.5 && t != tb.y && p.y < 2.3) {
      float along = t == tb.z ? p.x : p.z;
      vec2 sc = vec2(along * 7.0, p.y * 2.4);
      vec2 cid = floor(sc);
      vec2 fr = fract(sc);
      float shelf = step(0.9, fr.y);
      float item = step(fr.y, 0.45 + 0.4 * h21(cid + 5.3)) * step(0.12, fr.x) * step(fr.x, 0.88) * step(0.2, h21(cid + 1.3));
      vec3 prod = mix(vec3(0.55), 0.2 + 0.6 * vec3(h21(cid), h21(cid + 3.7), h21(cid + 9.1)), 0.6);
      col = mix(col * 0.55, prod, item);
      col = mix(col, vec3(0.6), shelf);
    }
    // lámpara de techo en el centro
    vec3 lp = vec3(0.0, H - 0.25, D * 0.45);
    float d2 = dot(p - lp, p - lp);
    float fall = 0.35 + 2.2 / (1.0 + d2 * 0.6);
    vec3 dark = col * vec3(0.012, 0.014, 0.02);
    return mix(dark, col * lc * shade * fall * (0.6 + 0.8 * h11(rid * 17.0)), lit);
  }
`;

/**
 * Material de fachada: textura PBR + ventanas con interiores, marcos y alféizares.
 * set = { diff, nor, arm }, scale = metros que cubre la textura.
 */
export function createFacadeMaterial(set, { scale = 2.5, uniforms }) {
  for (const t of [set.diff, set.nor, set.arm]) t.repeat.set(1 / scale, 1 / scale);
  const mat = new THREE.MeshStandardMaterial({
    map: set.diff, normalMap: set.nor, roughnessMap: set.arm, aoMap: set.arm, roughness: 1, metalness: 0,
    normalScale: new THREE.Vector2(1.2, 1.2),
  });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aFac; attribute vec4 aLot; attribute vec3 aTint;
        varying vec3 vFac; varying vec4 vLot; varying vec3 vTint; varying vec3 vWP; varying vec3 vWN;`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
        vFac = aFac; vLot = aLot; vTint = aTint;
        vWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${WINDOW_GLSL}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        diffuseColor.rgb *= vTint;
        float winMask = 0.0, frameMask = 0.0, sill = 0.0;
        vec3 roomEmit = vec3(0.0);
        {
          vec3 N = normalize(vWN);
          vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), N));
          vec3 V = normalize(vWP - cameraPosition);
          vec3 rd = vec3(dot(V, T), V.y, -dot(V, N));
          float seed = vLot.x, spacing = vLot.z, width = vLot.w;
          vec2 f = vFac.xy;
          if (vLot.y > 0.5 && abs(N.y) < 0.5) {
            if (f.y > ${GF.toFixed(2)}) {
              float nx = floor(width / spacing);
              float m0 = (width - nx * spacing) * 0.5;
              float cx = (f.x - m0) / spacing; float ix = floor(cx);
              float vy = f.y - ${GF.toFixed(2)}; float iy = floor(vy / ${FH.toFixed(2)});
              if (ix >= 0.0 && ix < nx && vy < vFac.z - ${GF.toFixed(2)} - 0.6) {
                float lx = (fract(cx) - 0.5) * spacing; float ly = mod(vy, ${FH.toFixed(2)});
                float ww = min(1.45, spacing * 0.52) * 0.5;
                float y0 = 0.9, y1 = 2.6;
                float outside = max(abs(lx) - ww, max(y0 - ly, ly - y1));
                frameMask = 1.0 - step(0.0, outside);
                winMask = 1.0 - step(-0.07, outside);
                // travesaño central
                winMask *= step(0.025, abs(lx));
                sill = step(abs(lx), ww + 0.12) * step(y0 - 0.14, ly) * step(ly, y0) * (1.0 - frameMask);
                if (winMask > 0.0) {
                  float rid = h21(vec2(ix + seed * 131.7, iy + seed * 71.3));
                  vec3 ro = vec3(lx, ly, 0.0);
                  roomEmit = roomColor(ro, rd, spacing * 0.5, ${FH.toFixed(2)}, 3.5 + rid * 2.5, rid, 0.0);
                  // estor: tapa parte de la ventana y deja pasar luz difusa
                  float blind = step(0.55, h11(rid * 41.0)) * (0.25 + 0.6 * h11(rid * 23.0));
                  if (ly > y1 - (y1 - y0) * blind) {
                    float lit = step(0.62, h11(rid * 91.7));
                    vec3 fab = mix(vec3(1.0, 0.7, 0.45), vec3(0.9, 0.55, 0.4), h11(rid * 5.0));
                    roomEmit = mix(vec3(0.004), fab * 0.22 * (0.9 + 0.1 * sin(ly * 40.0)), lit);
                  }
                }
              }
            } else if (vLot.y > 1.5) {
              // escaparate del local
              float x0 = 0.6, x1 = width - 0.6;
              float y0 = 0.35, y1 = ${(GF - 1.15).toFixed(2)};
              float outside = max(max(x0 - f.x, f.x - x1), max(y0 - f.y, f.y - y1));
              frameMask = 1.0 - step(0.0, outside);
              winMask = 1.0 - step(-0.06, outside);
              float mull = abs(fract((f.x - x0) / 1.7) - 0.5) * 1.7;
              winMask *= step(0.03, (0.85 - mull));
              if (winMask > 0.0) {
                float rid = h11(seed * 517.0);
                vec3 ro = vec3(f.x - width * 0.5, f.y, 0.0);
                roomEmit = 1.5 * roomColor(ro, rd, width * 0.5, 3.3, 7.0, rid, 1.0);
              }
            }
          }
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.05, 0.055), frameMask);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.01), winMask);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.45, 0.43, 0.4), sill);
          // salpicaduras de lluvia: la base de las fachadas está más oscura
          diffuseColor.rgb *= mix(0.6, 1.0, smoothstep(0.0, 0.6, f.y));
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor * 0.85, 0.35, frameMask);
        roughnessFactor = mix(roughnessFactor, 0.03, winMask);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, frameMask));`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += roomEmit * winMask * uRoomBright;`);
  };
  return mat;
}
