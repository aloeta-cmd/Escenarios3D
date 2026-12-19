import * as THREE from 'three';
import { mulberry32 } from '../../core/noise.js';

const NOISE_GLSL = /* glsl */`
  float ah(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  float an(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(ah(i), ah(i + vec2(1, 0)), f.x), mix(ah(i + vec2(0, 1)), ah(i + vec2(1, 1)), f.x), f.y); }
  float afbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * an(p); p *= 2.03; a *= 0.5; } return s; }
`;

/**
 * Cielo nocturno: degradado azul muy oscuro, resplandor atmosférico verde en el horizonte,
 * Vía Láctea (banda de polvo y estrellas) y estrellas de distintos brillos y colores.
 */
export function createNightSky({ glowDir, air = 1, twinkle = 1, bright = 1 }) {
  const uniforms = { uGlowDir: { value: glowDir.clone().normalize() }, uGlow: { value: 1 }, uTime: { value: 0 }, uAir: { value: air }, uTwinkle: { value: twinkle }, uBright: { value: bright } };
  const mat = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() { vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: NOISE_GLSL + /* glsl */`
      uniform vec3 uGlowDir; uniform float uGlow, uTime, uAir, uTwinkle, uBright; varying vec3 vDir;
      vec3 stars(vec3 d, float scale, float thr) {
        vec3 p = d * scale;
        vec3 i = floor(p), f = fract(p) - 0.5;
        float h = ah(i.xy + i.z * 17.13);
        if (h < thr) return vec3(0.0);
        vec3 o = vec3(ah(i.yz + 3.1), ah(i.zx + 5.7), ah(i.xy + 9.2)) - 0.5;
        float r = length(f - o * 0.6);
        float b = pow((h - thr) / (1.0 - thr), 3.0);
        float tw = 1.0 - uTwinkle * (0.2 - 0.2 * sin(uTime * (2.0 + h * 5.0) + h * 40.0));
        vec3 c = mix(vec3(1.0, 0.75, 0.55), vec3(0.7, 0.8, 1.0), ah(i.xz));
        return c * b * tw * smoothstep(0.09, 0.0, r) * 6.0;
      }
      void main() {
        vec3 d = normalize(vDir);
        float mu = d.y;
        vec3 col = mix(vec3(0.004, 0.006, 0.018), vec3(0.0006, 0.001, 0.005), pow(max(mu, 0.0), 0.5));
        col *= mix(0.08, 1.0, uAir); // sin atmósfera el cielo es negro
        // resplandor de la aurora y del aire cerca del horizonte
        float g = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uGlowDir.x, 0.0, uGlowDir.z))), 0.0);
        col += vec3(0.006, 0.03, 0.02) * pow(g, 3.0) * exp(-max(mu, 0.0) * 6.0) * uGlow;
        col += vec3(0.008, 0.012, 0.01) * exp(-abs(mu) * 12.0) * uAir;
        // Vía Láctea: banda inclinada con polvo oscuro
        vec3 gp = normalize(vec3(0.35, 0.6, -0.72));
        float band = exp(-pow(dot(d, gp) / 0.16, 2.0));
        vec2 bq = vec2(atan(d.z, d.x) * 3.0, d.y * 6.0);
        float dust = smoothstep(0.35, 0.7, afbm(bq * 2.0));
        col += vec3(0.02, 0.019, 0.022) * band * (0.5 + afbm(bq * 4.0)) * (1.0 - 0.7 * dust);
        if (mu > -0.05) {
          col += stars(d, 220.0, 0.9) + stars(d, 520.0, 0.93) * 0.6 + stars(d, 900.0, 0.86) * band * 0.7;
        }
        if (mu < 0.0) col *= 0.4;
        gl_FragColor = vec4(col * uBright, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  sky.onBeforeRender = (_r, _s, cam) => { sky.position.copy(cam.position); sky.updateMatrixWorld(); };
  sky.userData.uniforms = uniforms;
  return sky;
}

/**
 * Aurora boreal: cortinas (cintas verticales a lo largo de curvas) a 100–300 km de altura escaladas a la
 * escena. Rayos verticales finos que se mueven, borde inferior verde intenso y parte alta rojiza/violeta.
 * Los pliegues ondulan con el tiempo.
 */
export function createAurora({ curtains = 4, center = new THREE.Vector3(0, 0, -9000), seed = 3 } = {}) {
  const rand = mulberry32(seed);
  const group = new THREE.Group();
  const uniforms = { uTime: { value: 0 }, uIntensity: { value: 1 } };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      attribute float aU; attribute float aSeed;
      uniform float uTime;
      varying vec2 vUv; varying float vSeed;
      void main() {
        vec3 p = position;
        // pliegues: la cinta se desplaza en horizontal con ondas que viajan
        float w = sin(aU * 18.0 + uTime * 0.25 + aSeed * 7.0) * 0.6 + sin(aU * 47.0 - uTime * 0.4 + aSeed * 3.0) * 0.25;
        p.z += w * 900.0;
        p.x += sin(aU * 9.0 + uTime * 0.15) * 300.0;
        // el borde inferior sube y baja en ondas largas (pliegues vistos de frente)
        p.y += (sin(aU * 6.0 + aSeed * 5.0 + uTime * 0.07) * 0.6 + sin(aU * 17.0 - uTime * 0.11) * 0.4) * 900.0;
        vUv = uv; vSeed = aSeed;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: NOISE_GLSL + /* glsl */`
      uniform float uTime, uIntensity; varying vec2 vUv; varying float vSeed;
      void main() {
        float u = vUv.x, v = vUv.y; // v: 0 abajo → 1 arriba
        // rayos verticales que se deslizan
        float rays = an(vec2(u * 380.0 + uTime * 0.4 + vSeed * 50.0, v * 1.2)) * 0.65 + an(vec2(u * 1100.0 - uTime * 0.9, v * 2.5)) * 0.35;
        rays = pow(rays, 1.6);
        // brillo a lo largo de la cinta (manchas que laten)
        float along = afbm(vec2(u * 14.0 + uTime * 0.05 + vSeed * 9.0, uTime * 0.03));
        float lowerEdge = 0.05 + 0.08 * an(vec2(u * 60.0, uTime * 0.2));
        float dv = v - lowerEdge;
        float body = smoothstep(0.0, 0.03, dv) * (0.35 + 0.65 * exp(-dv * 8.0)) * exp(-max(dv, 0.0) * 2.2);
        float ends = smoothstep(0.0, 0.12, u) * smoothstep(1.0, 0.88, u);
        vec3 green = vec3(0.15, 1.0, 0.45), pink = vec3(0.9, 0.2, 0.55), violet = vec3(0.35, 0.2, 0.9);
        vec3 c = mix(green, violet, smoothstep(0.35, 0.8, v));
        c = mix(pink * 0.5, c, smoothstep(0.0, 0.03, dv)); // borde inferior magenta tenue
        float I = body * ends * (0.15 + 1.1 * rays) * smoothstep(0.42, 0.8, along) * uIntensity * 0.5;
        gl_FragColor = vec4(c * I * 0.9, 1.0);
      }`,
  });
  for (let k = 0; k < curtains; k++) {
    const len = 26000 + rand() * 14000;
    const segs = 220;
    const pos = [], uv = [], au = [], as = [], idx = [];
    const zOff = (rand() - 0.5) * 7000, xOff = (rand() - 0.5) * 6000, bend = (rand() - 0.5) * 5000;
    const base = 3600 + rand() * 1400, top = base + 6000 + rand() * 3000;
    const sd = rand();
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const x = center.x + xOff + (t - 0.5) * len;
      const z = center.z + zOff + Math.sin(t * Math.PI * (1.2 + rand() * 0.05)) * bend + Math.sin(t * 11 + k) * 700;
      for (const [yy, vv] of [[base, 0], [top, 1]]) {
        pos.push(x, yy, z); uv.push(t, vv); au.push(t); as.push(sd);
      }
    }
    for (let i = 0; i < segs; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aU', new THREE.Float32BufferAttribute(au, 1));
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute(as, 1));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = false;
    m.renderOrder = -5;
    group.add(m);
  }
  group.userData.uniforms = uniforms;
  group.userData.material = mat;
  return group;
}
