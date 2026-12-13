import * as THREE from 'three';
import { loadPBR } from '../../core/textures.js';
import { createTerrainMaterial, createRockMaterial } from '../../core/materials.js';
import { mulberry32 } from '../../core/noise.js';
import { createCoastHeight, buildTerrainGeometry, buildHeightTexture } from './terrain.js';
import { Ocean } from './ocean.js';
import { createGrass, createRocks } from './vegetation.js';
import { isMobile } from '../../core/quality.js';
import { createSky, sunDirection, celestial, createStars } from '../../core/sky.js';

const BOUNDS = [-700, -650, 520, 650];

export default {
  id: 'costa',
  nombre: 'Acantilados al atardecer',
  lugar: 'Costa atlántica',
  descripcion: 'Una cala entre acantilados, farallones en el mar y el sol hundiéndose en el horizonte. Olas de Gerstner, reflejos y espuma en la orilla.',
  async create({ renderer, onProgress, quality }) {
    const manager = new THREE.LoadingManager();
    const done = new Promise((res) => { manager.onLoad = res; });
    manager.onProgress = (_u, loaded, total) => onProgress?.(0.1 + 0.6 * (loaded / total), 'Texturas');
    const rock = loadPBR('rock_face_04', manager, renderer);
    const sand = loadPBR('coast_sand_05', manager, renderer);
    const grassT = loadPBR('grass_path_2', manager, renderer);
    const boulder = loadPBR('rock_boulder_dry', manager, renderer);

    const scene = new THREE.Scene();
    const { height, coastX, STACKS } = createCoastHeight(11);
    const waterLevel = 0;

    // ── Sol y cielo ───────────────────────────────────────────────
    const SUN_ELEV = 3.2, SUN_AZ = 18; // grados; azimut desde +X hacia +Z
    const sunDir = sunDirection(SUN_ELEV, SUN_AZ);
    const sunColor = new THREE.Color(1.0, 0.56, 0.3);
    onProgress?.(0.05, 'Cielo');
    const skyObj = createSky(renderer, sunDir, {
      turbidity: 7, rayleigh: 1.3, mieCoefficient: 0.0035, mieDirectionalG: 0.8,
      cloudCoverage: 0.32, cloudDensity: 0.45, cloudElevation: 0.55, cloudScale: 0.00025,
    });
    scene.add(skyObj.sky);
    const stars = createStars();
    scene.add(stars);
    scene.environment = skyObj.envMap;
    scene.environmentIntensity = 0.7;

    const sun = new THREE.DirectionalLight(sunColor, 5.5);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(quality.shadowSize);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.6;
    sun.shadow.radius = quality.shadowRadius;
    scene.add(sun, sun.target);

    // ── Terreno ───────────────────────────────────────────────────
    onProgress?.(0.08, 'Terreno');
    await new Promise((r) => setTimeout(r, 0));
    const seg = isMobile() ? 360 : 720;
    const tGeo = buildTerrainGeometry(height, BOUNDS, seg, seg);
    const tMat = createTerrainMaterial({ rock, sand, grass: grassT }, { waterLevel, sandTop: 3.6 });
    const terrain = new THREE.Mesh(tGeo, tMat);
    terrain.receiveShadow = true;
    terrain.castShadow = true;
    scene.add(terrain);

    const slopeAt = (x, z) => {
      const e = 1.2;
      const dx = height(x + e, z) - height(x - e, z);
      const dz = height(x, z + e) - height(x, z - e);
      const n = new THREE.Vector3(-dx, 2 * e, -dz).normalize();
      return 1 - n.y;
    };

    // ── Océano ────────────────────────────────────────────────────
    onProgress?.(0.75, 'Océano');
    const hTex = buildHeightTexture(height, BOUNDS, 512);
    const ambient = new THREE.Color(0.2, 0.22, 0.3);
    const ocean = new Ocean({
      heightTexture: hTex,
      heightBounds: [BOUNDS[0], BOUNDS[1], BOUNDS[2] - BOUNDS[0], BOUNDS[3] - BOUNDS[1]],
      sunDir, sunColor: sunColor.clone().multiplyScalar(2.2), ambient, level: waterLevel,
      reflectionScale: quality.reflection,
    });
    scene.add(ocean);

    // ── Rocas ─────────────────────────────────────────────────────
    onProgress?.(0.8, 'Rocas');
    const rand = mulberry32(99);
    const placements = [];
    let guard = 0;
    while (placements.length < 260 && guard++ < 20000) {
      const z = -380 + rand() * 760;
      const x = coastX(z) - 70 + rand() * 120;
      const h = height(x, z);
      if (h < -3.5 || h > 7) continue;
      const sl = slopeAt(x, z);
      // más rocas al pie de los acantilados y en el agua somera
      const nearCliff = slopeAt(x - 6, z) > 0.35 || slopeAt(x + 6, z) > 0.35;
      if (!nearCliff && rand() > 0.18) continue;
      if (sl > 0.5) continue;
      const big = rand() < 0.15;
      const s = big ? 2.2 + rand() * 3.5 : 0.35 + Math.pow(rand(), 2) * 1.8;
      placements.push({
        pos: [x, h - s * 0.18, z], rot: rand() * Math.PI * 2, tilt: [(rand() - 0.5) * 0.5, (rand() - 0.5) * 0.5],
        scale: [s * (0.8 + rand() * 0.5), s * (0.7 + rand() * 0.6), s * (0.8 + rand() * 0.5)],
      });
    }
    // rocas alrededor de los farallones
    for (const [ox, oz, rad] of STACKS) {
      const sx = coastX(oz) + ox;
      for (let i = 0; i < 18; i++) {
        const a = rand() * Math.PI * 2, r = rad * (0.95 + rand() * 0.8);
        const x = sx + Math.cos(a) * r, z = oz + Math.sin(a) * r;
        const s = 0.8 + rand() * 2.8;
        placements.push({ pos: [x, Math.max(height(x, z), -2.5) - s * 0.15, z], rot: rand() * 6.28, tilt: [rand() * 0.4, rand() * 0.4], scale: [s, s * 0.8, s] });
      }
    }
    const rockMat = createRockMaterial(boulder, { scale: 0.42, tint: new THREE.Color(0.86, 0.84, 0.8) });
    for (const m of createRocks({ material: rockMat, placements })) scene.add(m);

    // ── Hierba ────────────────────────────────────────────────────
    onProgress?.(0.85, 'Vegetación');
    await new Promise((r) => setTimeout(r, 0));
    const cliffTopZ = -165;
    const vpX = coastX(cliffTopZ) - 34;
    const maxGrass = isMobile() ? 18000 : 90000;
    const grass = createGrass({
      height, slopeAt, maxCount: maxGrass, sunDir, sunColor,
      region: [vpX - 150, cliffTopZ - 150, vpX + 70, cliffTopZ + 170],
      accept: (x, y, z, slope) => y > 8 && slope < 0.18,
    });
    scene.add(grass);

    await done;
    onProgress?.(0.95, 'Compilando');

    // ── Vistas ────────────────────────────────────────────────────
    const vpY = height(vpX, cliffTopZ);
    const coveX = coastX(10) - 38;
    const beachX = coveX - 22;
    const s0 = STACKS[0], s2 = STACKS[2];
    const stack0 = [coastX(s0[1]) + s0[0], s0[3] * 0.6, s0[1]];
    const stack2 = [coastX(s2[1]) + s2[0], s2[3] * 0.5, s2[1]];

    const view = {
      orbitTarget: [coveX + 20, 2, 0],
      orbitPosition: [vpX - 40, vpY + 30, cliffTopZ - 40],
      spawn: { position: [beachX, 0, 4], yaw: -Math.PI / 2 - 0.15, pitch: 0.02 },
    };

    const shots = [
      { from: [coveX + 260, 6, -40], to: [coveX + 120, 4.5, -10], lookFrom: [coveX - 20, 8, 10], look: [coveX - 30, 10, 0], duration: 13, fov: 50 },
      { from: [vpX - 30, vpY + 2.2, cliffTopZ - 30], to: [vpX + 5, vpY + 2.0, cliffTopZ + 5], lookFrom: [vpX + 300, 4, cliffTopZ + 80], look: [vpX + 400, 0, cliffTopZ + 220], duration: 13, fov: 55 },
      { from: [beachX + 26, 1.0, -26], to: [beachX + 31, 1.1, 18], look: [beachX + 300, 6, 80], duration: 12, fov: 45 },
      { from: [stack0[0] - 60, 14, stack0[2] - 90], to: [stack0[0] + 40, 22, stack0[2] - 110], look: stack0, duration: 12, fov: 50 },
      { from: [stack2[0] + 160, 60, stack2[2] + 140], to: [coveX + 120, 95, -60], lookFrom: stack2, look: [coveX - 40, 10, 0], duration: 14, fov: 55 },
    ];

    const atmosphere = {
      color: new THREE.Color(0.55, 0.47, 0.5),
      sunColor: new THREE.Color(1.4, 0.75, 0.42),
      sunDir, density: 0.0011, falloff: 0.011, base: 0, sunPower: 10, skyCube: skyObj.skyCube,
    };

    return {
      scene, sun, sunDir, shadowRange: 140, waterLevel,
      exposure: 1.1, bloom: 0.18, atmosphere,
      bounds: [BOUNDS[0] + 20, BOUNDS[1] + 20, BOUNDS[2] - 20, BOUNDS[3] - 20],
      heightAt: height,
      view, shots,
      timeOfDay: { min: -12, max: 50, value: SUN_ELEV, az: SUN_AZ, side: 'pm', maxElev: 50 },
      autoEV: 0,
      /** Mueve el sol (o la luna de noche). regenerate=false durante el arrastre, true al soltar. */
      setSunElevation(deg, regenerate = true, az = SUN_AZ) {
        const c = celestial(SUN_ELEV, deg, az);
        sunDir.copy(c.dir);
        const env = skyObj.setSun(sunDirection(deg, az), regenerate);
        if (regenerate) scene.environment = env;
        sun.color.copy(sunColor).multiply(c.color);
        sun.intensity = 5.5 * c.intensity;
        const dim = 1 - 0.95 * c.night;
        ocean.uniforms.uSunDir.value.copy(sunDir);
        ocean.uniforms.uSunColor.value.copy(sunColor).multiply(c.color).multiplyScalar(2.2 * c.intensity * (c.moon ? 0.12 : 1));
        ocean.uniforms.uSkyRefl.value.setRGB(0.5, 0.45, 0.5).multiplyScalar(dim);
        ocean.uniforms.uAmbient.value.copy(ambient).multiplyScalar(dim);
        grass.userData.uniforms.uSunDirW.value.copy(sunDir);
        grass.userData.uniforms.uSunCol.value.copy(sunColor).multiply(c.color).multiplyScalar(c.intensity);
        atmosphere.sunColor.setRGB(1.4, 0.75, 0.42).multiply(c.color).multiplyScalar(Math.min(1, c.intensity));
        atmosphere.color.setRGB(0.55, 0.47, 0.5).multiplyScalar(dim);
        stars.setNight(c.night);
        this.autoEV = c.ev;
      },
      update(dt, t, camera) {
        skyObj.update(t);
        stars.material.uniforms.uTime.value = t;
        ocean.update(t, camera);
        grass.material.userData && (grass.userData.uniforms.uTime.value = t);
      },
      applyQuality(q) {
        sun.shadow.mapSize.setScalar(q.shadowSize);
        sun.shadow.radius = q.shadowRadius;
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
        ocean.reflectionScale = q.reflection;
        ocean.uniforms.uUseMirror.value = q.reflection > 0 ? 1 : 0;
        grass.count = Math.floor(grass.userData.maxCount * q.vegetation);
        grass.userData.uniforms.uFadeFar.value = 60 + 100 * q.vegetation;
      },
      resize(w, h) { ocean.setSize(w, h); },
      dispose() { ocean.dispose(); skyObj.dispose(); hTex.dispose(); },
    };
  },
};
