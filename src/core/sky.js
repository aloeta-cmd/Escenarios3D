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

/**
 * Cielo físico (Preetham + nubes) con entorno IBL generado desde el propio cielo
 * y un cubo pequeño para teñir la niebla con el color del horizonte.
 * setSun(dir, regenerar) mueve el sol; con regenerar=true rehace el entorno (más costoso).
 */
export function createSky(renderer, sunDir, params = {}) {
  const sky = new Sky();
  sky.scale.setScalar(4000);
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
    if (regenerate) bake();
    return out.envMap;
  };
  out.dispose = () => { envRT?.dispose(); cubeRT.dispose(); envSky.geometry.dispose(); envSky.material.dispose(); };
  return out;
}
