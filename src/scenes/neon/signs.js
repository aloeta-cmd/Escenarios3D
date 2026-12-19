import * as THREE from 'three';
import { mulberry32 } from '../../core/noise.js';
import { CANYON } from './towers.js';

export const NEON = [
  new THREE.Color(1.0, 0.18, 0.62), new THREE.Color(0.15, 0.9, 1.0), new THREE.Color(1.0, 0.62, 0.15),
  new THREE.Color(0.55, 0.3, 1.0), new THREE.Color(0.3, 1.0, 0.55),
];

/**
 * Paneles luminosos gigantes en las fachadas del cañón. Sin texto legible: glifos inventados
 * (bloques de 3×5 al azar), barras que se desplazan, anillos que laten y ondas. Cada panel tiene
 * su color, su ritmo y un parpadeo ocasional.
 */
export function createPanels(towers, { count = 70, seed = 5 } = {}) {
  const rand = mulberry32(seed);
  const items = [];
  const canyonSide = towers.filter((t) => Math.abs(t.z) - t.d / 2 < CANYON.halfWidth + 30 && !t.home && t.shape === 'box');
  for (let guard = 0; items.length < count && guard < 4000; guard++) {
    const t = canyonSide[Math.floor(rand() * canyonSide.length)];
    if (!t) break;
    const side = t.z > 0 ? -1 : 1;
    const w = 8 + rand() * 26, h = rand() < 0.5 ? w * (0.4 + rand() * 0.5) : w * (1.5 + rand() * 2.5);
    const y = h / 2 + 12 + rand() * Math.max(0, Math.min(420, t.h * 0.85 - h));
    const x = t.x + (rand() - 0.5) * (t.w - w);
    items.push({ x, y, z: t.z + side * (t.d / 2 + 0.6), w, h, side, kind: Math.floor(rand() * 4), color: Math.floor(rand() * NEON.length), seed: rand() });
  }
  const g = new THREE.PlaneGeometry(1, 1);
  const m = new THREE.InstancedMesh(g, null, items.length);
  const prm = new Float32Array(items.length * 4), col = new Float32Array(items.length * 3);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion();
  items.forEach((it, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), it.side > 0 ? 0 : Math.PI);
    m.setMatrixAt(i, M.compose(new THREE.Vector3(it.x, it.y, it.z), q, new THREE.Vector3(it.w, it.h, 1)));
    prm.set([it.kind, it.seed, it.w, it.h], i * 4);
    const c = NEON[it.color]; col.set([c.r, c.g, c.b], i * 3);
  });
  g.setAttribute('aPrm', new THREE.InstancedBufferAttribute(prm, 4));
  g.setAttribute('aCol', new THREE.InstancedBufferAttribute(col, 3));
  const uniforms = { uTime: { value: 0 }, uBright: { value: 1 } };
  m.material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      attribute vec4 aPrm; attribute vec3 aCol; varying vec2 vUv; varying vec4 vPrm; varying vec3 vCol;
      void main() { vUv = uv; vPrm = aPrm; vCol = aCol; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uBright; varying vec2 vUv; varying vec4 vPrm; varying vec3 vCol;
      float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        float kind = vPrm.x, sd = vPrm.y; vec2 size = vPrm.zw;
        vec2 p = vUv * size; // metros
        float I = 0.0; vec3 c = vCol;
        float border = step(min(min(p.x, size.x - p.x), min(p.y, size.y - p.y)), 0.5);
        if (kind < 0.5) {
          // glifos inventados en columnas verticales, que cambian de vez en cuando
          vec2 cs = vec2(2.4, 3.4);
          vec2 cell = floor(p / cs), f = fract(p / cs) * vec2(4.0, 6.0) - vec2(0.5);
          float t = floor(uTime * 0.7 + h1(cell + sd) * 6.0);
          vec2 b = floor(f);
          float on = step(0.0, b.x) * step(b.x, 2.0) * step(0.0, b.y) * step(b.y, 4.0);
          on *= step(0.45, h1(b + cell * 3.1 + sd * 17.0 + t * 0.37));
          float gap = step(0.15, fract(f.x)) * step(0.12, fract(f.y));
          I = on * gap * 1.2;
        } else if (kind < 1.5) {
          // barras horizontales que se desplazan
          float row = floor(p.y / 1.2);
          float len = 0.3 + 0.7 * fract(sin(row * 3.1 + floor(uTime * 2.0 + sd * 9.0)) * 43758.5);
          I = step(fract(p.x / size.x - uTime * 0.1 * (0.5 + h1(vec2(row, sd)))), len) * step(0.25, fract(p.y / 1.2)) * 0.9;
          c = mix(vCol, vec3(1.0), step(0.93, h1(vec2(row, floor(uTime * 3.0)))) * 0.4);
        } else if (kind < 2.5) {
          // anillos concéntricos que laten
          vec2 cc = p - size * 0.5;
          float r = length(cc) / (min(size.x, size.y) * 0.5);
          I = smoothstep(0.08, 0.0, abs(fract(r * 3.0 - uTime * 0.5) - 0.5) - 0.18) * step(r, 1.0);
          I += smoothstep(0.03, 0.0, abs(r - 0.98)) * 1.5;
        } else {
          // onda
          float y = 0.5 + 0.35 * sin(vUv.x * 12.0 + uTime * 2.0 + sd * 6.0) * sin(vUv.x * 3.0 - uTime * 0.7);
          I = smoothstep(0.05, 0.0, abs(vUv.y - y)) * 1.6 + 0.08;
        }
        I += border * 1.3;
        // parpadeo ocasional (tubo que falla)
        float fl = step(0.97, h1(vec2(floor(uTime * 12.0), sd))) * step(0.7, sd);
        I *= 1.0 - 0.85 * fl;
        vec3 col = c * I * 5.0 * uBright + vCol * 0.03;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  m.userData.uniforms = uniforms;
  m.userData.items = items;
  m.computeBoundingSphere();
  return m;
}

/** Franjas de neón verticales en las esquinas de las torres del cañón. */
export function createStrips(towers, seed = 9) {
  const rand = mulberry32(seed);
  const list = [];
  for (const t of towers) {
    if (t.shape !== 'box' || Math.abs(t.z) > 260 || rand() < 0.5) continue;
    const c = NEON[Math.floor(rand() * NEON.length)];
    const h = t.h / t.tiers;
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) if (rand() < 0.6) list.push({ x: t.x + sx * (t.w / 2 + 0.3), z: t.z + sz * (t.d / 2 + 0.3), h, c });
  }
  const m = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, 1, 0.7), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: true }), list.length);
  const M = new THREE.Matrix4();
  list.forEach((s, i) => {
    m.setMatrixAt(i, M.makeScale(1, s.h, 1).setPosition(s.x, s.h / 2, s.z));
    m.setColorAt(i, s.c.clone().multiplyScalar(4));
  });
  m.computeBoundingSphere();
  return m;
}

/**
 * Tráfico aéreo: solo luces. Carriles a lo largo del cañón y transversales, a distintas alturas;
 * cada vehículo es un punto brillante (blanco de frente, rojo de espaldas) con una estela corta.
 */
export function createTraffic({ count = 700, seed = 3 } = {}) {
  const rand = mulberry32(seed);
  const lanes = [];
  for (let i = 0; i < 12; i++) { // a lo largo del cañón
    const dir = i % 2 ? 1 : -1;
    lanes.push({ axis: 'x', y: 70 + (i >> 1) * 48 + rand() * 12, z: dir * (8 + rand() * 24), dir, speed: 45 + rand() * 35, len: 3200, off: -1300 });
  }
  for (let i = 0; i < 8; i++) { // transversales
    const dir = i % 2 ? 1 : -1;
    lanes.push({ axis: 'z', y: 110 + rand() * 300, x: -500 + rand() * 1800, dir, speed: 35 + rand() * 30, len: 2400, off: -1200 });
  }
  const veh = [];
  for (let i = 0; i < count; i++) veh.push({ lane: lanes[Math.floor(rand() * lanes.length)], s: rand(), wob: rand() * 6.28 });
  const pos = new Float32Array(count * 3), vel = new Float32Array(count * 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aVel', new THREE.BufferAttribute(vel, 3));
  const pts = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute vec3 aVel; varying vec3 vCol;
      void main() {
        vec4 mv = viewMatrix * vec4(position, 1.0);
        vec3 toCam = normalize(cameraPosition - position);
        float head = dot(normalize(aVel), toCam);
        vCol = mix(vec3(1.0, 0.08, 0.05) * 1.5, vec3(0.9, 0.95, 1.0) * 3.0, smoothstep(-0.2, 0.4, head));
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(1200.0 / -mv.z, 1.5, 7.0);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol;
      void main() { float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vCol * smoothstep(0.5, 0.0, d) * 2.0, 1.0); }`,
  }));
  pts.frustumCulled = false;
  // estelas
  const tpos = new Float32Array(count * 6), tcol = new Float32Array(count * 6);
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.BufferAttribute(tpos, 3));
  lg.setAttribute('color', new THREE.BufferAttribute(tcol, 3));
  const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  lines.frustumCulled = false;
  const group = new THREE.Group();
  group.add(pts, lines);
  group.userData.update = (t) => {
    veh.forEach((v, i) => {
      const L = v.lane;
      const s = ((v.s * L.len + t * L.speed * L.dir) % L.len + L.len) % L.len + L.off;
      const bob = Math.sin(t * 0.7 + v.wob) * 1.5;
      let x, y = L.y + bob + (v.wob - 3) * 1.2, z;
      if (L.axis === 'x') { x = s; z = L.z + Math.sin(v.wob) * 4; vel[i * 3] = L.dir * L.speed; vel[i * 3 + 2] = 0; } else { z = s; x = L.x + Math.sin(v.wob) * 4; vel[i * 3] = 0; vel[i * 3 + 2] = L.dir * L.speed; }
      vel[i * 3 + 1] = 0;
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      const k = 0.12;
      tpos.set([x, y, z, x - vel[i * 3] * k, y, z - vel[i * 3 + 2] * k], i * 6);
      tcol.set([0.8, 0.12, 0.1, 0, 0, 0], i * 6);
    });
    g.attributes.position.needsUpdate = true; g.attributes.aVel.needsUpdate = true;
    lg.attributes.position.needsUpdate = true; lg.attributes.color.needsUpdate = true;
  };
  return group;
}

/** Techo de nubes bajas teñido desde abajo por la ciudad (magenta y naranja). */
export function createCloudDeck(y = 620, size = 12000) {
  const uniforms = { uTime: { value: 0 } };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(Math.PI / 2), new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'varying vec3 vW; void main(){ vW = (modelMatrix * vec4(position,1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW,1.0); }',
    fragmentShader: /* glsl */`
      uniform float uTime; varying vec3 vW;
      float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
      float fb(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * n2(p); p *= 2.03; a *= 0.5; } return s; }
      void main() {
        vec2 p = vW.xz * 0.0012 + vec2(uTime * 0.004, uTime * 0.0015);
        float d = smoothstep(0.35, 0.75, fb(p) + 0.15 * fb(p * 4.0));
        float r = length(vW.xz - vec2(200.0, 0.0));
        vec3 glow = mix(vec3(0.5, 0.12, 0.35), vec3(0.6, 0.3, 0.12), smoothstep(-0.3, 0.6, n2(vW.xz * 0.0006)));
        glow *= 0.25 + 0.75 * exp(-r / 2500.0);
        gl_FragColor = vec4(glow * (0.3 + d), d * 0.85 * smoothstep(6000.0, 3000.0, r));
      }`,
  }));
  m.position.y = y;
  m.renderOrder = 1;
  m.userData.uniforms = uniforms;
  return m;
}

/** Cielo nocturno urbano: sin estrellas, resplandor magenta-anaranjado sobre el horizonte. */
export function createCitySky() {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }',
    fragmentShader: /* glsl */`
      varying vec3 vD;
      void main() {
        vec3 d = normalize(vD);
        vec3 c = mix(vec3(0.09, 0.03, 0.07), vec3(0.008, 0.006, 0.018), smoothstep(-0.02, 0.35, d.y));
        c += vec3(0.08, 0.04, 0.02) * exp(-abs(d.y) * 14.0);
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  m.frustumCulled = false;
  m.renderOrder = -10;
  m.onBeforeRender = (_r, _s, cam) => { m.position.copy(cam.position); m.updateMatrixWorld(); };
  return m;
}
