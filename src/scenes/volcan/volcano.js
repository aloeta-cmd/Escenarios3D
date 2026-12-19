import * as THREE from 'three';
import { createNoise2D, fbm, ridged, smoothstep, mulberry32 } from '../../core/noise.js';

/**
 * Estratovolcán (diseño propio) con cráter activo, campo de lava antigua alrededor y coladas
 * que bajan por el flanco sur. Una de ellas cruza el campo cerca del mirador.
 *
 * Las coladas se describen como polilíneas; se rasterizan en dos rejillas (cerca, 2 m; lejos, 8 m)
 * con q = distancia / semiancho (mínimo entre coladas) y s = recorrido normalizado de la colada.
 * El relieve final talla un cauce de fondo plano con diques laterales (levées).
 */
export function createVolcano(seed = 12) {
  const n1 = createNoise2D(seed), n2 = createNoise2D(seed + 1), n3 = createNoise2D(seed + 2);
  const V = { x: 0, z: -3400, H: 1900, R: 4300, craterR: 280 };
  const VIEW = { x: 0, z: 700 };

  /** Relieve base (sin coladas). */
  function base(x, z) {
    const dx = x - V.x, dz = z - V.z;
    const d = Math.hypot(dx, dz);
    const ang = Math.atan2(dz, dx);
    // cono cóncavo con barrancos radiales
    const t = Math.max(0, 1 - d / V.R);
    let h = V.H * Math.pow(t, 2.1);
    const gully = ridged(n1, Math.cos(ang) * 6 + d * 0.0004, Math.sin(ang) * 6 + d * 0.0004, 4);
    h += 90 * gully * Math.sin(Math.PI * Math.min(1, d / V.R)) * smoothstep(0, 0.4, t);
    // cráter con borde irregular
    const rim = V.craterR * (1 + 0.12 * n2(Math.cos(ang) * 2, Math.sin(ang) * 2));
    h -= 400 * smoothstep(rim, rim * 0.3, d);
    h += 25 * Math.exp(-((d - rim) ** 2) / 4000);
    // cono secundario a un lado
    const d2 = Math.hypot(x - 2600, z + 1900);
    h += 360 * Math.pow(Math.max(0, 1 - d2 / 1100), 1.8);
    // llanura de lava antigua: lóbulos y montículos
    h += 7 * fbm(n2, x * 0.003, z * 0.003, 4) + 2.2 * fbm(n3, x * 0.02, z * 0.02, 3);
    h += 1.1 * ridged(n1, x * 0.09, z * 0.09, 3) + 0.5 * fbm(n2, x * 0.25, z * 0.25, 2); // lava aa: bloques y escoria
    // sierras bajas al fondo y a los lados
    const far = Math.hypot(x, (z + 1500) * 0.8);
    h += 520 * smoothstep(6500, 11000, far) * (0.5 + ridged(n3, x * 0.0004, z * 0.0004, 4));
    return h;
  }

  const grad = (x, z, e = 6) => [(base(x + e, z) - base(x - e, z)) / (2 * e), (base(x, z + e) - base(x, z - e)) / (2 * e)];

  // ── Coladas ──────────────────────────────────────────────────
  const rand = mulberry32(seed);
  /** Descenso por la máxima pendiente (con inercia y algo de ruido) hasta la llanura. */
  function descend(x, z, steps, step = 12, stop = 0.92) {
    const pts = [[x, z]];
    let vx = 0, vz = 1;
    for (let i = 0; i < steps; i++) {
      const [gx, gz] = grad(x, z);
      const gl = Math.hypot(gx, gz);
      if (gl > 1e-3) { vx = vx * 0.6 - (gx / gl) * 0.4; vz = vz * 0.6 - (gz / gl) * 0.4; }
      vx += (rand() - 0.5) * 0.15; vz += (rand() - 0.5) * 0.15;
      const vl = Math.hypot(vx, vz); vx /= vl; vz /= vl;
      x += vx * step; z += vz * step;
      pts.push([x, z]);
      if (Math.hypot(x - V.x, z - V.z) > V.R * stop) break;
    }
    return pts;
  }
  /** Catmull-Rom por puntos de control (cada `step` metros aprox.). */
  function spline(ctrl, step = 6) {
    const out = [];
    for (let i = 0; i < ctrl.length - 1; i++) {
      const p0 = ctrl[Math.max(0, i - 1)], p1 = ctrl[i], p2 = ctrl[i + 1], p3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
      const n = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
      for (let k = 0; k < n; k++) {
        const t = k / n, t2 = t * t, t3 = t2 * t;
        const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
        out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
      }
    }
    out.push(ctrl[ctrl.length - 1]);
    return out;
  }

  const flows = [];
  // colada principal: baja por el flanco sur y cruza la llanura junto al mirador
  {
    const a = Math.PI / 2 + 0.12; // hacia +z
    const top = descend(V.x + Math.cos(a) * V.craterR * 1.2, V.z + Math.sin(a) * V.craterR * 1.2, 400, 12, 0.5);
    const end = top[top.length - 1];
    const tail = spline([end, [end[0] * 0.5 + 120, end[1] * 0.5 - 300], [190, -300], [95, 380], [60, 640], [-30, 900], [-210, 1250], [-420, 1500]], 4);
    flows.push({ pts: top.concat(tail.slice(1)), w0: 9, w1: 17, hot: 1 });
  }
  // otras coladas en el flanco (se enfrían antes)
  for (const [a, len, w] of [[Math.PI / 2 - 0.55, 330, 8], [Math.PI / 2 + 0.7, 280, 7], [Math.PI / 2 - 1.2, 240, 6]]) {
    const pts = descend(V.x + Math.cos(a) * V.craterR * 1.2, V.z + Math.sin(a) * V.craterR * 1.2, len);
    flows.push({ pts, w0: w * 0.7, w1: w * 1.6, hot: 0.75 });
  }
  for (const f of flows) {
    let L = 0;
    f.s = [0];
    for (let i = 1; i < f.pts.length; i++) { L += Math.hypot(f.pts[i][0] - f.pts[i - 1][0], f.pts[i][1] - f.pts[i - 1][1]); f.s.push(L); }
    f.length = L;
  }

  /** Rejilla de distancia normalizada a las coladas: q (≥0), s (m a lo largo), lado (±1) y calor. */
  function rasterize(x0, z0, size, res) {
    const n = Math.round(size / res);
    const q = new Float32Array(n * n).fill(9), s = new Float32Array(n * n), side = new Float32Array(n * n).fill(1), hot = new Float32Array(n * n);
    for (const f of flows) {
      for (let i = 0; i < f.pts.length - 1; i++) {
        const [ax, az] = f.pts[i], [bx, bz] = f.pts[i + 1];
        const ex = bx - ax, ez = bz - az, el2 = ex * ex + ez * ez || 1;
        const u = f.s[i] / f.length;
        const hw = f.w0 + (f.w1 - f.w0) * u;
        const R = hw * 2.3;
        const i0 = Math.floor((Math.min(ax, bx) - R - x0) / res), i1 = Math.ceil((Math.max(ax, bx) + R - x0) / res);
        const j0 = Math.floor((Math.min(az, bz) - R - z0) / res), j1 = Math.ceil((Math.max(az, bz) + R - z0) / res);
        for (let j = Math.max(0, j0); j <= Math.min(n - 1, j1); j++) {
          const cz = z0 + (j + 0.5) * res;
          for (let k = Math.max(0, i0); k <= Math.min(n - 1, i1); k++) {
            const cx = x0 + (k + 0.5) * res;
            let t = ((cx - ax) * ex + (cz - az) * ez) / el2;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            const px = ax + ex * t, pz = az + ez * t;
            const qq = Math.hypot(cx - px, cz - pz) / hw;
            const id = j * n + k;
            if (qq < q[id]) {
              q[id] = qq; s[id] = f.s[i] + t * Math.sqrt(el2);
              side[id] = (ex * (cz - az) - ez * (cx - ax)) >= 0 ? 1 : -1;
              hot[id] = f.hot * (1 - 0.65 * u);
            }
          }
        }
      }
    }
    return { x0, z0, size, res, n, q, s, side, hot };
  }
  const near = rasterize(VIEW.x - 900, VIEW.z - 1300, 2200, 2);
  const far = rasterize(-5000, -8000, 10000, 8);

  const sampleGrid = (g, x, z) => {
    const fx = (x - g.x0) / g.res - 0.5, fz = (z - g.z0) / g.res - 0.5;
    const i = Math.floor(fx), j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= g.n - 1 || j >= g.n - 1) return null;
    const tx = fx - i, tz = fz - j, id = j * g.n + i;
    const a = g.q[id], b = g.q[id + 1], c = g.q[id + g.n], d = g.q[id + g.n + 1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  };
  const lavaQ = (x, z) => sampleGrid(near, x, z) ?? sampleGrid(far, x, z) ?? 9;

  /** Relieve final: cauce de fondo plano y diques a los lados de cada colada. */
  function height(x, z) {
    const h = base(x, z);
    const q = lavaQ(x, z);
    if (q > 2.2) return h;
    return h - 1.6 * smoothstep(1.15, 0.8, q) + 1.2 * Math.exp(-(((q - 1.25) / 0.35) ** 2));
  }

  return { V, VIEW, base, height, flows, near, far, lavaQ };
}

/**
 * Textura RGBA (q, s en metros/1000, calor, lado) para el sombreador. En 32 bits si la GPU filtra
 * floats (s llega a 5000 m: la media precisión daría escalones de 2–4 m en el avance de la costra).
 */
export function lavaTexture(g, full = true) {
  const N = g.n * g.n;
  let data;
  if (full) {
    data = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) { data[i * 4] = Math.min(g.q[i], 9); data[i * 4 + 1] = g.s[i] / 1000; data[i * 4 + 2] = g.hot[i]; data[i * 4 + 3] = g.side[i]; }
  } else {
    const h = THREE.DataUtils.toHalfFloat;
    data = new Uint16Array(N * 4);
    for (let i = 0; i < N; i++) { data[i * 4] = h(Math.min(g.q[i], 9)); data[i * 4 + 1] = h(g.s[i] / 1000); data[i * 4 + 2] = h(g.hot[i]); data[i * 4 + 3] = h(g.side[i]); }
  }
  const t = new THREE.DataTexture(data, g.n, g.n, THREE.RGBAFormat, full ? THREE.FloatType : THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
