import * as THREE from 'three';
import { loadPBRSets } from '../../core/textures.js';
import { sunDirection, celestial } from '../../core/sky.js';
import { mulberry32 } from '../../core/noise.js';
import { isMobile } from '../../core/quality.js';
import { createDesert, buildGround, createSandMaterial, WIND, CREST } from './dunes.js';
import { createAlienSky } from './sky.js';
import { createStorm } from './storm.js';
import { spireGeometry, archGeometry, ruinsGeometry, createStoneMaterial } from './monuments.js';
import { createDrift } from './drift.js';

const BOUNDS = [-1600, -1600, 1600, 1600];
const FAR = [-9000, -9000, 9000, 9000];
const tick = () => new Promise((r) => setTimeout(r, 0));

/**
 * Planeta desértico: dunas monumentales bajo dos soles y dos lunas, agujas de arenisca, un arco natural,
 * ruinas colosales de diseño propio en una salina y una tormenta de arena en el horizonte.
 */
export default {
  async create({ renderer, onProgress, quality }) {
    const manager = new THREE.LoadingManager();
    manager.onProgress = (_u, l, t) => onProgress?.(0.1 + 0.5 * (l / t), 'Texturas');
    const { sand, clay, rock, ruin } = await loadPBRSets(
      { sand: 'red_sand', clay: 'mud_cracked_dry_03', rock: 'rock_face', ruin: 'worn_rock_natural_01' }, manager, renderer);

    const scene = new THREE.Scene();
    const desert = createDesert(21);
    const { height, panMask, phase, PAN } = desert;
    const mobile = isMobile();

    // ── Dos soles y dos lunas ────────────────────────────────────
    onProgress?.(0.62, 'Cielo');
    const SUN_ELEV = 21, SUN_AZ = -62;
    const sun2For = (deg, az) => sunDirection(deg - 12, az + 26);
    const sunDir = sunDirection(SUN_ELEV, SUN_AZ);
    const sun2Dir = sun2For(SUN_ELEV, SUN_AZ);
    const sunColor = new THREE.Color(1.0, 0.93, 0.84);
    const sun2Color = new THREE.Color(1.0, 0.5, 0.26);
    const skyObj = createAlienSky(renderer, {
      sunDir, sun2Dir,
      moon1: { dir: sunDirection(21, 104), radius: 0.085 },
      moon2: { dir: sunDirection(47, 66), radius: 0.03 },
    });
    scene.add(skyObj.sky);
    scene.environment = skyObj.envMap;
    scene.environmentIntensity = 0.48;

    const sun = new THREE.DirectionalLight(sunColor, 5.2);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(quality.shadowSize);
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 1.2;
    sun.shadow.radius = quality.shadowRadius;
    scene.add(sun, sun.target);
    const sun2 = new THREE.DirectionalLight(sun2Color, 1.1);
    sun2.position.copy(sun2Dir).multiplyScalar(1000);
    scene.add(sun2);

    // ── Terreno ──────────────────────────────────────────────────
    onProgress?.(0.65, 'Dunas');
    await tick();
    const sandMat = createSandMaterial({ sand, clay, rock }, { sunDir, sunColor, panMask });
    const near = new THREE.Mesh(buildGround(height, BOUNDS, mobile ? 400 : 800), sandMat);
    near.receiveShadow = true; near.castShadow = true;
    scene.add(near);
    await tick();
    const far = new THREE.Mesh(buildGround(height, FAR, mobile ? 180 : 320, [BOUNDS[0] + 30, BOUNDS[1] + 30, BOUNDS[2] - 30, BOUNDS[3] - 30]), sandMat);
    far.receiveShadow = true;
    scene.add(far);

    // ── Agujas de arenisca y arco ────────────────────────────────
    onProgress?.(0.75, 'Rocas');
    await tick();
    const rand = mulberry32(31);
    const stoneMat = createStoneMaterial(rock, { scale: 0.035, tint: new THREE.Color(1.05, 0.8, 0.66) });
    const spireVariants = [3, 8, 13, 19].map((s, i) => spireGeometry(s, 1, 1, { radial: mobile ? 28 : 44, rings: mobile ? 48 : 80 + i * 4 }));
    const spires = [];
    const clusters = [[-900, -1100], [1250, 300], [-1300, 900], [600, 1500], [2600, -900], [-2400, -300], [300, -2600]];
    for (const [cx, cz] of clusters) {
      const k = 2 + Math.floor(rand() * 3);
      for (let i = 0; i < k; i++) {
        const x = cx + (rand() - 0.5) * 260, z = cz + (rand() - 0.5) * 260;
        if (spires.some((s) => Math.hypot(s.x - x, s.z - z) < 130)) continue;
        spires.push({ x, z, h: 140 + rand() * 260, r: 48 + rand() * 40, v: Math.floor(rand() * 4), rot: rand() * 6.28 });
      }
    }
    const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e4 = new THREE.Euler(), v4 = new THREE.Vector3(), s4 = new THREE.Vector3();
    spireVariants.forEach((g, vi) => {
      const list = spires.filter((s) => s.v === vi);
      if (!list.length) return;
      const im = new THREE.InstancedMesh(g, stoneMat, list.length);
      list.forEach((s, k) => {
        q4.setFromEuler(e4.set((rand() - 0.5) * 0.05, s.rot, (rand() - 0.5) * 0.05));
        im.setMatrixAt(k, m4.compose(v4.set(s.x, height(s.x, s.z) - 25, s.z), q4, s4.set(s.r, s.h, s.r)));
      });
      im.castShadow = im.receiveShadow = true;
      im.computeBoundingSphere();
      scene.add(im);
    });
    const ARCH = { x: 1050, z: -650 };
    const arch = new THREE.Mesh(archGeometry(4, 300, 190, 24), stoneMat);
    arch.position.set(ARCH.x, height(ARCH.x, ARCH.z) - 30, ARCH.z);
    arch.rotation.y = 0.5;
    arch.castShadow = arch.receiveShadow = true;
    scene.add(arch);

    // ── Ruinas en la salina ──────────────────────────────────────
    onProgress?.(0.82, 'Ruinas');
    await tick();
    const ruinMat = createStoneMaterial(ruin, { scale: 0.09, tint: new THREE.Color(0.92, 0.8, 0.7), carved: true });
    const ruins = new THREE.Mesh(ruinsGeometry(height, { x: PAN.x, z: PAN.z + 120, dir: 0 }), ruinMat);
    ruins.castShadow = ruins.receiveShadow = true;
    scene.add(ruins);

    // ── Tormenta de arena y arena que vuela de las crestas ───────
    const storm = createStorm({ radius: 7200, height: 2600, azimuth: -2.75, span: 1.4, sunDir });
    scene.add(storm);
    const crestU = (x, z) => { const s = phase(x, z); return s - Math.floor(s); };
    const emitters = [];
    for (let guard = 0; emitters.length < (mobile ? 250 : 700) && guard < 300000; guard++) {
      const x = -1400 + rand() * 2800, z = -1400 + rand() * 2800;
      if (Math.abs(crestU(x, z) - CREST) > 0.004 || panMask(x, z) > 0) continue;
      const y = height(x, z);
      if (y < 45) continue;
      emitters.push({ x, y, z });
    }
    const drift = createDrift({ emitters, wind: WIND, perEmitter: 6 });
    scene.add(drift);
    onProgress?.(0.95, 'Compilando');

    // ── Vistas y planos ──────────────────────────────────────────
    let big = { x: 0, z: 0, y: -1 };
    for (let a = 0; a < Math.PI * 2; a += 0.04) for (let r = 420; r < 900; r += 8) {
      const x = Math.cos(a) * r, z = Math.sin(a) * r, y = height(x, z);
      if (y > big.y) big = { x, z, y };
    }
    const toPan = new THREE.Vector2(-big.x, -big.z).normalize();
    const P = new THREE.Vector2(-WIND.y, WIND.x);
    const at = (x, z, dy = 0) => [x, height(x, z) + dy, z];
    const crest = (t, dy = 3) => {
      // sigue la cresta: en cada punto busca la altura máxima a lo largo del viento
      let bx = big.x + P.x * t, bz = big.z + P.y * t, by = -1e9;
      for (let o = -260; o <= 260; o += 4) { const x = big.x + P.x * t + WIND.x * o, z = big.z + P.y * t + WIND.y * o, y = height(x, z); if (y > by) { by = y; bx = x; bz = z; } }
      return [bx, by + dy, bz];
    };
    const view = {
      orbitTarget: [PAN.x, 30, PAN.z - 40],
      orbitPosition: [PAN.x + 260, 140, PAN.z + 380],
      spawn: { position: [PAN.x + 30, 0, PAN.z + 230], yaw: 0.05, pitch: 0.12 },
    };
    const shots = [
      // 0 · a ras de la salina, a través de la puerta hacia el anillo
      { from: at(110, 560, 2.0), to: at(45, 470, 2.4), lookFrom: [0, 70, 120], look: [-20, 60, -150], duration: 14, fov: 50 },
      // 1 · por la cresta de una megaduna, hacia la tormenta
      { from: crest(-220, 30), to: crest(-60, 22), lookFrom: crest(300, -5), look: crest(600, -20), duration: 14, fov: 55 },
      // 2 · vuelo entre las agujas
      { from: [120, 260, -700], to: [250, 230, -1100], lookFrom: [1100, 260, -2400], look: [1400, 300, -2740], duration: 14, fov: 50 },
      // 3 · a ras de las rizaduras, con las lunas sobre las dunas
      { from: at(big.x - toPan.x * 260 - 8, big.z - toPan.y * 260, 0.7), to: at(big.x - toPan.x * 260 + 6, big.z - toPan.y * 260 + 4, 0.8),
        look: [big.x - toPan.x * 260 - 350, height(big.x, big.z) * 0.5 + 260, big.z - toPan.y * 260 + 1400], duration: 12, fov: 55 },
      // 4 · desde lo alto de la gran duna hacia las ruinas
      { from: [big.x, big.y + 45, big.z], to: [big.x + toPan.x * 220, big.y * 0.6 + 30, big.z + toPan.y * 220], look: [PAN.x, 20, PAN.z - 60], duration: 15, fov: 50 },
    ];

    const atmosphere = {
      color: new THREE.Color(0.95, 0.66, 0.46), sunColor: new THREE.Color(1.35, 1.05, 0.8),
      sunDir, density: 0.00013, falloff: 0.0016, base: 0, sunPower: 8, skyCube: skyObj.skyCube,
    };
    const driftColor = new THREE.Color(1.0, 0.62, 0.4);

    return {
      scene, sun, sunDir, shadowRange: 380, cameraFar: 20000,
      exposure: 0.75, bloom: 0.15, atmosphere,
      ao: { aoRadius: 6, distanceFalloff: 2, intensity: 1.8 },
      bounds: [BOUNDS[0] + 40, BOUNDS[1] + 40, BOUNDS[2] - 40, BOUNDS[3] - 40],
      heightAt: height, walkSpeed: 2.2,
      view, shots,
      timeOfDay: { min: -12, max: 70, value: SUN_ELEV, az: SUN_AZ, side: 'pm', maxElev: 70 },
      autoEV: 0,
      setSunElevation(deg, regenerate = true, az = SUN_AZ) {
        const c = celestial(SUN_ELEV, deg, az);
        sunDir.copy(c.dir);
        const d2 = sun2For(deg, az);
        const env = skyObj.setSun(sunDirection(deg, az), regenerate, d2);
        if (regenerate) scene.environment = env;
        sun.color.copy(sunColor).multiply(c.color);
        sun.intensity = 5.2 * c.intensity;
        const up2 = THREE.MathUtils.smoothstep(d2.y, -0.03, 0.08);
        sun2.position.copy(d2).multiplyScalar(1000);
        sun2.intensity = 1.1 * up2;
        const dim = 1 - 0.95 * c.night;
        sandMat.userData.uniforms.uSunCol.value.copy(sun.color).multiplyScalar(c.moon ? 0 : c.intensity);
        atmosphere.sunColor.setRGB(1.35, 1.05, 0.8).multiply(c.color).multiplyScalar(Math.min(1, c.intensity));
        atmosphere.color.setRGB(0.95, 0.66, 0.46).multiplyScalar(dim);
        storm.userData.uniforms.uSunCol.value.setRGB(1.6, 1.25, 0.95).multiply(c.color).multiplyScalar(c.moon ? 0.004 : Math.min(1, c.intensity));
        storm.userData.uniforms.uAmb.value.setRGB(0.62, 0.38, 0.24).multiplyScalar(dim * dim);
        drift.userData.uniforms.uColor.value.copy(driftColor).multiply(c.color).multiplyScalar(Math.max(0.03, Math.min(1, c.intensity)) * dim);
        this.autoEV = c.ev;
      },
      update(dt, t) {
        skyObj.update(t);
        storm.userData.uniforms.uTime.value = t;
        drift.userData.uniforms.uTime.value = t;
      },
      applyQuality(q) {
        sun.shadow.mapSize.setScalar(q.shadowSize);
        sun.shadow.radius = q.shadowRadius;
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
        drift.geometry.instanceCount = Math.floor(drift.userData.full * Math.max(0.3, q.vegetation));
      },
      dispose() { skyObj.dispose(); sandMat.userData.panTex.dispose(); },
    };
  },
};
