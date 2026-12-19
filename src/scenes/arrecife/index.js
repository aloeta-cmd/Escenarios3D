import * as THREE from 'three';
import { loadPBRSets } from '../../core/textures.js';
import { createModelLoader } from '../../core/assets.js';
import { instanceGltf, cullGroup } from '../../core/instancing.js';
import { sunDirection } from '../../core/sky.js';
import { mulberry32 } from '../../core/noise.js';
import { isMobile } from '../../core/quality.js';
import { createGrass } from '../costa/vegetation.js';
import { createReef, buildSeabed, createSeabedMaterial } from './seabed.js';
import { createSurface, createLightCaster, createWaterEnv, createMarineSnow, causticUniforms, withCaustics } from './water.js';
import { branchingCoral, tableCoral, brainCoral, fanGeometry, softCoral, createCoralMaterial, CORAL_COLORS } from './corals.js';
import { createSchool } from './fish.js';

const BOUNDS = [-160, -160, 160, 160];
const tick = () => new Promise((r) => setTimeout(r, 0));

/**
 * Arrecife de coral a 5–15 m de profundidad: cáusticas sobre la arena y los corales, haces de luz
 * (luz volumétrica a través del patrón de las olas), la superficie vista desde abajo con su ventana
 * de Snell, cardúmenes, nieve marina y un cantil que cae al azul.
 */
export default {
  async create({ renderer, onProgress, quality }) {
    const manager = new THREE.LoadingManager();
    const done = new Promise((res) => { manager.onLoad = res; manager.onError = (u) => console.warn('No se pudo cargar', u); });
    manager.onProgress = (_u, l, t) => onProgress?.(0.1 + 0.5 * (l / t), 'Texturas y modelos');
    const modelsP = Promise.all(['lambis_shell'].map(createModelLoader(manager)));
    const { sand, rock } = await loadPBRSets({ sand: 'sand_01', rock: 'coral_ground_02' }, manager, renderer);

    const scene = new THREE.Scene();
    const mobile = isMobile();
    const { height, reef, WALL_X } = createReef(4);
    const deep = new THREE.Color(0.012, 0.075, 0.11);
    scene.background = deep.clone();

    // ── Luz: el sol entra casi vertical (refracción) y tintado por el agua ──
    const SUN_ELEV = 66, SUN_AZ = 35;
    const sunDir = sunDirection(SUN_ELEV, SUN_AZ);
    const sunColor = new THREE.Color(0.78, 0.97, 1.0);
    const sun = new THREE.DirectionalLight(sunColor, 3.4);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(quality.shadowSize);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.25;
    sun.shadow.radius = quality.shadowRadius;
    sun.shadow.intensity = 0.7; // bajo el agua la luz difusa rellena mucho las sombras
    scene.add(sun, sun.target);
    const envRT = createWaterEnv(renderer, {
      top: new THREE.Color(0.35, 0.7, 0.8), horizon: new THREE.Color(0.03, 0.16, 0.22), bottom: new THREE.Color(0.005, 0.03, 0.05),
    });
    scene.environment = envRT.texture;
    scene.environmentIntensity = 1.0;
    causticUniforms.uCSunDir.value.copy(sunDir);
    causticUniforms.uCSunCol.value.copy(sunColor).multiplyScalar(3.4 * 0.55);

    // ── Fondo ────────────────────────────────────────────────────
    onProgress?.(0.62, 'Fondo');
    await tick();
    const seabedMat = createSeabedMaterial({ sand, rock });
    const seabed = new THREE.Mesh(buildSeabed(height, reef, BOUNDS, mobile ? 260 : 520), seabedMat);
    seabed.receiveShadow = true; seabed.castShadow = true;
    scene.add(seabed);

    const surface = createSurface({ y: 0, sunDir, deepColor: deep });
    scene.add(surface);
    const caster = createLightCaster({ size: 260, y: -0.8 });
    scene.add(caster);

    // ── Corales ──────────────────────────────────────────────────
    onProgress?.(0.7, 'Corales');
    await tick();
    const rand = mulberry32(12);
    const slopeAt = (x, z) => {
      const e = 0.4;
      const n = new THREE.Vector3(height(x - e, z) - height(x + e, z), 2 * e, height(x, z - e) - height(x, z + e)).normalize();
      return 1 - n.y;
    };
    const kinds = {
      branching: { geos: [1, 2, 3].map(branchingCoral), mat: createCoralMaterial({ pattern: 'polyps', roughness: 0.7 }), n: 2600, scale: [0.7, 1.8], reef: 0.3, maxSlope: 0.45 },
      table: { geos: [1, 2].map(tableCoral), mat: createCoralMaterial({ pattern: 'table', roughness: 0.8 }), n: 260, scale: [0.6, 1.4], reef: 0.35, maxSlope: 0.3 },
      brain: { geos: [1, 2, 3].map(brainCoral), mat: createCoralMaterial({ pattern: 'brain', roughness: 0.6 }), n: 900, scale: [0.4, 1.5], reef: 0.25, maxSlope: 0.5 },
      fan: { geos: [fanGeometry()], mat: createCoralMaterial({ pattern: 'fan', sway: 0.05, side: THREE.DoubleSide }), n: 500, scale: [0.7, 1.8], reef: 0.3, maxSlope: 0.7, noShadow: true },
      soft: { geos: [1, 2].map(softCoral), mat: createCoralMaterial({ pattern: 'polyps', sway: 0.12, roughness: 0.5 }), n: 1400, scale: [0.6, 1.6], reef: 0.2, maxSlope: 0.55 },
    };
    // cada tipo se instancia por bloques de 24 m: recorte por frustum y por distancia (la niebla oculta lo lejano)
    const coralGroups = [];
    const c4 = new THREE.Color();
    for (const [name, k] of Object.entries(kinds)) {
      const items = [];
      const pal = CORAL_COLORS[name];
      for (let guard = 0; items.length < k.n && guard < k.n * 60; guard++) {
        const x = -110 + rand() * (WALL_X + 10 + 110), z = -85 + rand() * 170;
        if (reef(x, z) < k.reef || slopeAt(x, z) > k.maxSlope) continue;
        const s = k.scale[0] + Math.pow(rand(), 1.5) * (k.scale[1] - k.scale[0]);
        items.push({
          pos: new THREE.Vector3(x, height(x, z) - 0.05 * s, z), mesh: Math.floor(rand() * k.geos.length), scale: s,
          rot: name === 'fan' ? 0.8 + (rand() - 0.5) * 0.6 : rand() * 6.28, tilt: [(rand() - 0.5) * 0.25, (rand() - 0.5) * 0.25],
          color: c4.setRGB(...pal[Math.floor(rand() * pal.length)]).multiplyScalar(0.8 + rand() * 0.35).clone(),
        });
      }
      const proto = new THREE.Group();
      for (const g of k.geos) proto.add(new THREE.Mesh(g, k.mat));
      const group = instanceGltf(proto, items, { cast: !k.noShadow && name !== 'soft', chunk: 24, maxDist: 75 });
      scene.add(group);
      coralGroups.push(group);
    }

    // ── Pradera de fanerógamas en la arena ───────────────────────
    const grass = createGrass({
      height, slopeAt: () => 0, maxCount: mobile ? 6000 : 26000, sunDir, sunColor,
      region: [-120, -120, 40, 120],
      accept: (x, y, z) => reef(x, z) < 0.05 && Math.sin(x * 0.05 + z * 0.03) + 0.6 * Math.sin(z * 0.11) > 0.4,
      colors: { dry: new THREE.Color(0.32, 0.38, 0.12), green: new THREE.Color(0.18, 0.36, 0.14), lush: new THREE.Color(0.12, 0.3, 0.16) },
    });
    scene.add(grass);

    // ── Caracolas ────────────────────────────────────────────────
    const [shell] = await modelsP;
    if (shell) {
      shell.traverse((o) => { if (o.isMesh) withCaustics(o.material, 'shell'); });
      const items = [];
      for (let guard = 0; items.length < 30 && guard < 4000; guard++) {
        const x = -90 + rand() * 150, z = -90 + rand() * 180;
        if (reef(x, z) > 0.1) continue;
        items.push({ pos: new THREE.Vector3(x, height(x, z) + 0.02, z), rot: rand() * 6.28, scale: 1 + rand() * 0.6 });
      }
      scene.add(instanceGltf(shell, items, { chunk: 60 }));
    }

    // ── Peces y nieve marina ─────────────────────────────────────
    onProgress?.(0.85, 'Peces');
    const loop = (cx, cy, cz, rx, rz, ry) => (u, out) => {
      const a = u * Math.PI * 2;
      return out.set(cx + Math.cos(a) * rx, cy + Math.sin(a * 2) * ry, cz + Math.sin(a) * rz);
    };
    const schools = [
      createSchool({ count: mobile ? 120 : 260, size: 0.22, seed: 3, speed: 0.012, spread: [3.5, 1.8, 5],
        path: loop(30, -4.5, 0, 22, 26, 1.2), colors: { back: [0.25, 0.4, 0.55], belly: [0.85, 0.9, 0.95], stripe: [0.95, 0.85, 0.2] } }),
      createSchool({ count: mobile ? 60 : 140, size: 0.3, seed: 7, speed: 0.009, spread: [2.5, 1.2, 3.5],
        path: loop(30, -6, -30, 18, 22, 1), colors: { back: [0.9, 0.75, 0.15], belly: [0.95, 0.9, 0.6], stripe: [0.15, 0.2, 0.35] } }),
      createSchool({ count: mobile ? 40 : 90, size: 0.42, seed: 9, speed: 0.006, spread: [5, 2.5, 6],
        path: loop(55, -14, 20, 30, 40, 3), colors: { back: [0.35, 0.42, 0.48], belly: [0.8, 0.85, 0.88] } }),
    ];
    for (const s of schools) scene.add(s);
    const snow = createMarineSnow(mobile ? 1200 : 3000, 36);
    scene.add(snow);

    await done;
    onProgress?.(0.95, 'Compilando');

    // ── Vistas y planos ──────────────────────────────────────────
    const at = (x, z, dy) => [x, height(x, z) + dy, z];
    const view = {
      orbitTarget: [44, -8, 0],
      orbitPosition: [20, -3, 24],
      spawn: { position: [22, 0, 4], yaw: -Math.PI / 2, pitch: 0.1 },
    };
    const shots = [
      // 0 · deslizándose sobre la cresta del arrecife, hacia los haces de luz
      { from: at(40, -70, 5), to: at(43, -36, 4.6), lookFrom: at(48, -20, 1), look: at(52, 4, 1), duration: 14, fov: 55 },
      // 1 · a ras de los corales, con el cardumen pasando por encima
      { from: at(32, -6, 1.6), to: at(35, 2, 1.8), lookFrom: at(46, 8, 1.5), look: at(50, 16, 2.5), duration: 13, fov: 50 },
      // 2 · desde la arena, mirando a la superficie: ventana de Snell y rayos
      { from: [14, -12.5, 14], to: [18, -11.5, 8], lookFrom: [30, -2, 0], look: [36, 0, -6], duration: 12, fov: 62 },
      // 3 · borde del cantil hacia el azul
      { from: [WALL_X - 30, -5, -30], to: [WALL_X - 8, -6, -10], lookFrom: [WALL_X + 30, -25, 0], look: [WALL_X + 50, -35, 30], duration: 14, fov: 55 },
      // 4 · canal de arena con fanerógamas y cáusticas
      { from: at(-70, 10, 2.5), to: at(-48, 6, 2), lookFrom: at(-30, 4, 0.5), look: at(-12, 2, 0.5), duration: 13, fov: 50 },
    ];


    let coralFraction = Math.max(0.45, quality.vegetation);
    const waterCol = new THREE.Color(0.015, 0.11, 0.16);
    const volumetric = {
      sunDir, sunColor: new THREE.Color(0.22, 0.7, 0.85).multiplyScalar(4.0), ambient: new THREE.Color(0.0, 0.055, 0.085),
      density: 0.035, falloff: 0.0, base: 0, maxDist: 60, g: 0.72, tailLit: 0.18, noise: 0.15,
    };
    const atmosphere = {
      fallbackOnly: true, color: waterCol, sunColor: new THREE.Color(0.2, 0.45, 0.5),
      sunDir, density: 0.045, falloff: 0.0001, base: 0, sunPower: 6,
    };

    return {
      scene, sun, sunDir, shadowRange: 55, waterLevel: null,
      exposure: 1.0, bloom: 0.3, atmosphere, volumetric,
      ao: { aoRadius: 1.2, distanceFalloff: 1, intensity: 2.2 },
      bounds: [BOUNDS[0] + 15, BOUNDS[1] + 15, WALL_X - 5, BOUNDS[3] - 15],
      heightAt: height, walkSpeed: 0.7,
      view, shots,
      update(dt, t, camera) {
        causticUniforms.uCTime.value = t;
        surface.userData.uniforms.uTime.value = t;
        caster.userData.uniforms.uTime.value = t;
        caster.follow(camera);
        snow.userData.uniforms.uTime.value = t;
        snow.userData.uniforms.uCam.value.copy(camera.position);
        grass.userData.uniforms.uTime.value = t * 0.6;
        for (const s of schools) s.update(t);
        for (const g of coralGroups) cullGroup(g, camera.position, coralFraction);
      },
      applyQuality(q) {
        sun.shadow.mapSize.setScalar(q.shadowSize);
        sun.shadow.radius = q.shadowRadius;
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
        grass.count = Math.floor(grass.userData.maxCount * q.vegetation);
        coralFraction = Math.max(0.45, q.vegetation);
        snow.geometry.setDrawRange(0, Math.floor(snow.geometry.attributes.position.count * Math.max(0.3, q.vegetation)));
      },
      dispose() { envRT.dispose(); },
    };
  },
};
