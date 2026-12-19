import * as THREE from 'three';
import { loadPBRSets } from '../../core/textures.js';
import { createModelLoader } from '../../core/assets.js';
import { instanceGltf, cullGroup } from '../../core/instancing.js';
import { sunDirection } from '../../core/sky.js';
import { isMobile } from '../../core/quality.js';
import { mulberry32 } from '../../core/noise.js';
import { buildTerrain } from '../cumbre/terrain.js';
import { createNightSky } from '../cumbre/aurora.js';
import { createLunarTerrain, createRegolithMaterial } from './terrain.js';
import { createEarth, createSunDisc } from './earth.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
const SUN_ELEV = 12, SUN_AZ = 12;
// tamaño de los modelos de Poly Haven (10–20 cm): factor para que escala 1 ≈ 1 m
const ROCK_NORM = [4.8, 9, 13];

/**
 * Superficie lunar: tierras altas saturadas de cráteres, el borde de un gran cráter como mirador,
 * sol rasante sin atmósfera (sombras negras y nítidas, cielo negro) y un planeta azul en el cielo.
 */
export default {
  async create({ renderer, onProgress, quality, camera }) {
    const manager = new THREE.LoadingManager();
    const done = new Promise((res) => { manager.onLoad = res; manager.onError = (u) => console.warn('No se pudo cargar', u); });
    manager.onProgress = (_u, l, t) => onProgress?.(0.1 + 0.45 * (l / t), 'Texturas');
    const rocksP = Promise.all(['moon_rock_01', 'moon_rock_03', 'moon_rock_05'].map(createModelLoader(manager)));
    const { a, b } = await loadPBRSets({ a: 'moon_01', b: 'moon_dusted_02' }, manager, renderer);

    const scene = new THREE.Scene();
    const mobile = isMobile();

    // ── Sol, cielo y planeta ─────────────────────────────────────
    const sunDir = sunDirection(SUN_ELEV, SUN_AZ);
    const earthDir = new THREE.Vector3(-0.28, 0.3, -0.91).normalize();
    const sky = createNightSky({ glowDir: earthDir, air: 0, twinkle: 0, bright: 0.3 });
    sky.userData.uniforms.uGlow.value = 0;
    scene.add(sky);
    const earth = createEarth({ dir: earthDir, sunDir });
    scene.add(earth, createSunDisc(sunDir));

    const sun = new THREE.DirectionalLight(new THREE.Color(1.0, 0.98, 0.95), 5.5);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(quality.shadowSize);
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.5;
    sun.shadow.radius = 1; // sin atmósfera las sombras son nítidas
    scene.add(sun, sun.target);
    // luz de la Tierra (azulada, muy tenue) y rebote del propio regolito
    const earthshine = new THREE.DirectionalLight(new THREE.Color(0.55, 0.7, 1.0), 0.03);
    earthshine.position.copy(earthDir).multiplyScalar(100);
    scene.add(earthshine);
    scene.add(new THREE.HemisphereLight(new THREE.Color(0, 0, 0), new THREE.Color(0.5, 0.48, 0.45), 0.12));
    // entorno casi negro: sin cielo que rellene, solo un suelo gris iluminado
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'varying vec3 vD; void main(){ float y = normalize(vD).y; gl_FragColor = vec4(vec3(0.05, 0.048, 0.045) * smoothstep(0.1, -0.3, y), 1.0); }',
    })));
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(envScene, 0);
    pmrem.dispose();
    scene.environment = envRT.texture;

    // ── Terreno ──────────────────────────────────────────────────
    onProgress?.(0.6, 'Cráteres');
    await tick();
    const { height, BIG, VIEW, CLOSE } = createLunarTerrain(5);
    const mat = createRegolithMaterial({ a, b }, { sunDir });
    const NEAR = [-2200, -2600, 2200, 1400];
    const FAR = [-24000, -26000, 24000, 22000];
    const close = new THREE.Mesh(buildTerrain(height, CLOSE, mobile ? 260 : 520, null, 3), mat);
    await tick();
    const near = new THREE.Mesh(buildTerrain(height, NEAR, mobile ? 420 : 820, [CLOSE[0] + 4, CLOSE[1] + 4, CLOSE[2] - 4, CLOSE[3] - 4], 8), mat);
    await tick();
    const far = new THREE.Mesh(buildTerrain(height, FAR, mobile ? 160 : 260, [NEAR[0] + 60, NEAR[1] + 60, NEAR[2] - 60, NEAR[3] - 60]), mat);
    for (const m of [close, near]) { m.receiveShadow = true; m.castShadow = true; }
    far.receiveShadow = true;
    scene.add(close, near, far);

    // ── Rocas ────────────────────────────────────────────────────
    onProgress?.(0.8, 'Rocas');
    const rocks = await rocksP;
    const rand = mulberry32(9);
    const rockGroups = [];
    rocks.forEach((proto, k) => {
      if (!proto) return;
      proto.traverse((o) => { if (o.isMesh) { o.material.color?.multiplyScalar(0.3); o.material.envMapIntensity = 0.3; } });
      const items = [];
      const n = Math.round((mobile ? 350 : 900) * (0.5 + 0.5 * quality.vegetation));
      for (let i = 0; i < n; i++) {
        const ring = rand() < 0.35; // eyección del gran cráter
        let x, z;
        if (ring) {
          const ang = rand() * Math.PI * 2, d = BIG.r * (0.92 + rand() * rand() * 0.5);
          x = BIG.x + Math.cos(ang) * d; z = BIG.z + Math.sin(ang) * d;
        } else { const r = 15 + Math.pow(rand(), 1.6) * 260, a2 = rand() * Math.PI * 2; x = VIEW.x + Math.cos(a2) * r; z = VIEW.z + Math.sin(a2) * r; }
        const s = (0.3 + Math.pow(rand(), 3.5) * 2.2) * ROCK_NORM[k];
        items.push({ pos: new THREE.Vector3(x, height(x, z) - s * 0.012, z), rot: rand() * 6.28, scale: s });
      }
      for (let i = 0; i < 12; i++) { // bloques grandes en el borde y la pared
        const ang = -Math.PI / 2 + (rand() - 0.5) * 2.2 + Math.PI, d = BIG.r * (0.85 + rand() * 0.3);
        const x = BIG.x + Math.cos(ang) * d, z = BIG.z + Math.sin(ang) * d;
        const s = (2 + rand() * 3) * ROCK_NORM[k];
        items.push({ pos: new THREE.Vector3(x, height(x, z) - s * 0.015, z), rot: rand() * 6.28, scale: s });
      }
      const g = instanceGltf(proto, items, { chunk: 80, maxDist: 600 });
      rockGroups.push(g);
      scene.add(g);
    });

    await done;
    onProgress?.(0.95, 'Compilando');

    // ── Vistas y planos ──────────────────────────────────────────
    const at = (x, z, dy) => [x, height(x, z) + dy, z];
    const camAt = (x, z, dy) => new THREE.Vector3(x, height(x, z) + dy, z);
    const e0 = camAt(VIEW.x, VIEW.z, 1.7);
    /** Punto hacia el planeta (girando `yaw` rad en horizontal) con una inclinación `pitch` (rad). */
    const aim = (from, yaw, pitch) => {
      const h = new THREE.Vector3(earthDir.x, 0, earthDir.z).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      return from.clone().addScaledVector(h, 1000).add(new THREE.Vector3(0, Math.tan(pitch) * 1000, 0)).toArray();
    };
    const view = {
      orbitTarget: [BIG.x, height(BIG.x, BIG.z) + 40, BIG.z],
      orbitPosition: [VIEW.x + 500, height(VIEW.x, VIEW.z) + 260, VIEW.z + 600],
      spawn: { position: [VIEW.x, 0, VIEW.z], yaw: Math.atan2(-earthDir.x, -earthDir.z), pitch: 0.05 },
    };
    const shots = [
      // 0 · desde el borde del gran cráter: la pared en sombra y el planeta azul encima
      { from: at(VIEW.x - 20, VIEW.z + 6, 1.7), to: at(VIEW.x + 20, VIEW.z - 4, 1.7), lookFrom: aim(e0, -0.2, 0.06), look: aim(e0, 0.05, 0.12), duration: 15, fov: 50 },
      // 1 · teleobjetivo sobre el planeta
      { from: e0.toArray(), to: e0.clone().add(new THREE.Vector3(3, 0, 0)).toArray(), lookFrom: e0.clone().addScaledVector(earthDir, 30000).toArray(), look: e0.clone().addScaledVector(earthDir, 30000).add(new THREE.Vector3(60, 0, 0)).toArray(), duration: 12, fov: 7 },
      // 2 · a ras de suelo entre rocas, contraluz rasante
      { from: at(VIEW.x + 50, VIEW.z + 70, 0.7), to: at(VIEW.x + 35, VIEW.z + 55, 0.8), lookFrom: at(VIEW.x - 20, VIEW.z + 10, 0.5), look: at(VIEW.x - 70, VIEW.z - 30, 1), duration: 13, fov: 55 },
      // 3 · vuelo sobre el gran cráter
      { from: [BIG.x - 1100, height(BIG.x, BIG.z) + 750, BIG.z + 1100], to: [BIG.x - 700, height(BIG.x, BIG.z) + 650, BIG.z + 1250], lookFrom: [BIG.x, height(BIG.x, BIG.z), BIG.z], look: [BIG.x + 100, height(BIG.x, BIG.z), BIG.z - 100], duration: 16, fov: 55 },
      // 4 · desde el fondo del cráter hacia el borde y el planeta
      { from: at(BIG.x + 60, BIG.z + 430, 1.8), to: at(BIG.x + 40, BIG.z + 390, 1.8), lookFrom: aim(camAt(BIG.x + 60, BIG.z + 430, 1.8), -0.1, 0.16), look: aim(camAt(BIG.x + 40, BIG.z + 390, 1.8), 0.0, 0.2), duration: 14, fov: 62 },
    ];

    return {
      scene, sun, sunDir, shadowRange: 260, cameraFar: 60000,
      exposure: 1.6, bloom: 0.45,
      ao: { aoRadius: 2, intensity: 1.2 },
      bounds: [CLOSE[0] - 600, CLOSE[1] - 900, CLOSE[2] + 600, CLOSE[3] + 400],
      heightAt: height, walkSpeed: 1.0,
      view, shots,
      update(dt, t, cam) {
        earth.userData.uniforms.uTime.value = t;
        for (const g of rockGroups) cullGroup(g, cam.position);
      },
      applyQuality(q) {
        sun.shadow.mapSize.setScalar(q.shadowSize);
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      },
      dispose() { envRT.dispose(); },
    };
  },
};
