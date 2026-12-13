import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

/** Dirección del sol a partir de elevación y azimut (grados; azimut desde +X hacia +Z). */
export function sunDirection(elevationDeg, azimuthDeg) {
  const e = THREE.MathUtils.degToRad(elevationDeg), a = THREE.MathUtils.degToRad(azimuthDeg);
  return new THREE.Vector3(Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)).normalize();
}

/**
 * Cielo físico (Preetham + nubes) con entorno IBL generado desde el propio cielo
 * y un cubo pequeño para teñir la niebla con el color del horizonte.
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

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = new Sky();
  envSky.scale.setScalar(1000);
  Object.assign(envSky.material.uniforms, THREE.UniformsUtils.clone(u));
  envSky.material.uniforms.showSunDisc.value = 0;
  envScene.add(envSky);
  const envRT = pmrem.fromScene(envScene, 0, 0.1, 2000);
  const cubeRT = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType });
  new THREE.CubeCamera(0.1, 2000, cubeRT).update(renderer, envScene);
  envSky.geometry.dispose(); envSky.material.dispose();
  pmrem.dispose();

  return {
    sky, envMap: envRT.texture, skyCube: cubeRT.texture,
    update(t) { u.time.value = t; },
    dispose() { envRT.dispose(); cubeRT.dispose(); },
  };
}
