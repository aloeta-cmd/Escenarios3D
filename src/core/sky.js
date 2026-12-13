import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

/** Dirección del sol a partir de elevación y azimut (grados; azimut desde +X hacia +Z). */
export function sunDirection(elevationDeg, azimuthDeg) {
  const e = THREE.MathUtils.degToRad(elevationDeg), a = THREE.MathUtils.degToRad(azimuthDeg);
  return new THREE.Vector3(Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)).normalize();
}

// Color e intensidad relativa del sol según su altura (grados): rojizo al ras, blanco cálido arriba.
const SUN_KEYS = [
  [-4, [0.9, 0.25, 0.1], 0], [-1, [1.0, 0.32, 0.12], 0.05], [1, [1.0, 0.45, 0.2], 0.35], [3, [1.0, 0.56, 0.3], 0.6],
  [8, [1.0, 0.7, 0.45], 0.8], [15, [1.0, 0.8, 0.6], 0.92], [30, [1.0, 0.9, 0.8], 1.0], [60, [1.0, 0.96, 0.92], 1.05],
];

/** { color: Color, intensity } del sol a una altura dada (interpolado). */
export function sunLook(elevDeg) {
  let a = SUN_KEYS[0], b = SUN_KEYS[SUN_KEYS.length - 1];
  for (let i = 0; i < SUN_KEYS.length - 1; i++) {
    if (elevDeg >= SUN_KEYS[i][0] && elevDeg <= SUN_KEYS[i + 1][0]) { a = SUN_KEYS[i]; b = SUN_KEYS[i + 1]; break; }
  }
  if (elevDeg < SUN_KEYS[0][0]) b = a;
  if (elevDeg > b[0]) a = b;
  const t = b[0] === a[0] ? 0 : (elevDeg - a[0]) / (b[0] - a[0]);
  const c = new THREE.Color().setRGB(...a[1]).lerp(new THREE.Color().setRGB(...b[1]), t);
  return { color: c, intensity: a[2] + (b[2] - a[2]) * t };
}

/**
 * Factores para mover el sol de una escena desde su altura original: multiplican el color y
 * la intensidad configurados, así a la altura original todo queda exactamente igual.
 */
export function sunRelative(baseDeg, deg) {
  const b = sunLook(baseDeg), n = sunLook(deg);
  return {
    color: new THREE.Color(n.color.r / b.color.r, n.color.g / b.color.g, n.color.b / b.color.b),
    intensity: n.intensity / Math.max(b.intensity, 1e-3),
  };
}

function nightTint(mat) {
  mat.uniforms.uNight = { value: 0 };
  mat.fragmentShader = mat.fragmentShader
    .replace('uniform float time;', 'uniform float time;\nuniform float uNight;')
    .replace('gl_FragColor = vec4( texColor, 1.0 );', `
      float lum = dot(texColor, vec3(0.2126, 0.7152, 0.0722));
      vec3 night = vec3(0.12, 0.18, 0.35) * (lum * 0.6 + 0.004 * (0.4 + 0.6 * max(vWorldPosition.y, 0.0) / length(vWorldPosition)));
      gl_FragColor = vec4( mix(texColor, night, uNight), 1.0 );`);
}

/**
 * Cielo físico (Preetham + nubes) con entorno IBL generado desde el propio cielo
 * y un cubo pequeño para teñir la niebla con el color del horizonte.
 * setSun(dir, regenerar) mueve el sol; con regenerar=true rehace el entorno (más costoso).
 */
export function createSky(renderer, sunDir, params = {}) {
  const sky = new Sky();
  sky.scale.setScalar(4000);
  nightTint(sky.material);
  const u = sky.material.uniforms;
  const p = {
    turbidity: 6, rayleigh: 1.5, mieCoefficient: 0.004, mieDirectionalG: 0.8,
    cloudCoverage: 0.3, cloudDensity: 0.4, cloudElevation: 0.5, cloudScale: 0.0002, ...params,
  };
  for (const [k, v] of Object.entries(p)) if (u[k]) u[k].value = v;
  u.sunPosition.value.copy(sunDir);

  const envScene = new THREE.Scene();
  const envSky = new Sky();
  envSky.scale.setScalar(1000);
  nightTint(envSky.material);
  Object.assign(envSky.material.uniforms, THREE.UniformsUtils.clone(u));
  envSky.material.uniforms.showSunDisc.value = 0;
  envScene.add(envSky);
  const cubeRT = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType });
  const cubeCam = new THREE.CubeCamera(0.1, 2000, cubeRT);
  let envRT = null;
  const out = { sky, envMap: null, skyCube: cubeRT.texture };

  const bake = () => {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const prev = envRT;
    envRT = pmrem.fromScene(envScene, 0, 0.1, 2000);
    pmrem.dispose();
    cubeCam.update(renderer, envScene);
    out.envMap = envRT.texture;
    prev?.dispose();
  };
  bake();

  out.update = (t) => { u.time.value = t; envSky.material.uniforms.time.value = t; };
  /** Mueve el sol; devuelve el nuevo envMap si se regeneró. */
  out.setSun = (dir, regenerate = true) => {
    u.sunPosition.value.copy(dir);
    envSky.material.uniforms.sunPosition.value.copy(dir);
    // de noche el modelo de Preetham da un cielo pardo: se lleva a un azul nocturno
    const n = THREE.MathUtils.smoothstep(-dir.y, 0.0, 0.16);
    u.uNight.value = n;
    envSky.material.uniforms.uNight.value = n;
    if (regenerate) bake();
    return out.envMap;
  };
  out.dispose = () => { envRT?.dispose(); cubeRT.dispose(); envSky.geometry.dispose(); envSky.material.dispose(); };
  return out;
}

const sstep = (a, b, x) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Compensación de exposición (EV) según la altura del sol: de noche se abre el diafragma. */
function exposureFor(deg) {
  if (deg >= 8) return 0;
  if (deg > -2) return 1.2 * (8 - deg) / 10;
  return 1.2 + sstep(-2, -10, deg) * 1.8;
}

/**
 * Luz principal para una altura del sol (grados) relativa a la configuración original de la escena:
 * de día es el sol; por debajo de −2,5° pasa a ser una luna azulada y tenue en el lado opuesto.
 * Devuelve { dir, color (factor), intensity (factor), ev (compensación relativa), night (0–1) }.
 */
export function celestial(baseDeg, deg, azDeg) {
  const ev = exposureFor(deg) - exposureFor(baseDeg);
  const night = sstep(-2, -10, deg);
  if (deg > -2.5) {
    const r = sunRelative(baseDeg, deg);
    return { dir: sunDirection(deg, azDeg), color: r.color, intensity: r.intensity, ev, night, moon: false };
  }
  const b = sunLook(baseDeg);
  const m = sstep(-2.5, -9, deg);
  return {
    dir: sunDirection(38, azDeg + 160),
    color: new THREE.Color(0.55 / b.color.r, 0.66 / b.color.g, 1.0 / b.color.b),
    intensity: (0.025 * m) / Math.max(b.intensity, 1e-3), ev, night, moon: true,
  };
}

/** Cúpula de estrellas que aparece de noche (setNight(0–1)). */
export function createStars(count = 2500, radius = 1800) {
  const pos = new Float32Array(count * 3), size = new Float32Array(count);
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < count; i++) {
    const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2;
    const y = Math.abs(u) * 0.98 + 0.02, r = Math.sqrt(1 - y * y);
    pos.set([Math.cos(a) * r * radius, y * radius, Math.sin(a) * r * radius], i * 3);
    size[i] = 0.6 + Math.pow(rnd(), 6) * 2.6;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uNight: { value: 0 }, uTime: { value: 0 } },
    vertexShader: /* glsl */`
      attribute float aSize; uniform float uTime; varying float vTw;
      void main() {
        vTw = 0.75 + 0.25 * sin(uTime * (1.5 + aSize) + position.x * 0.01);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = aSize * 1.6;
      }`,
    fragmentShader: /* glsl */`
      uniform float uNight; varying float vTw;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(vec3(0.8, 0.85, 1.0) * a * vTw * uNight * 1.4, 1.0);
      }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.renderOrder = -1;
  pts.visible = false;
  pts.setNight = (n) => { mat.uniforms.uNight.value = n; pts.visible = n > 0.01; };
  return pts;
}
