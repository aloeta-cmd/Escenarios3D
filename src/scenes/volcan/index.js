import * as THREE from 'three';
import { loadPBRSets } from '../../core/textures.js';
import { createSky, sunDirection } from '../../core/sky.js';
import { isMobile } from '../../core/quality.js';
import { mulberry32 } from '../../core/noise.js';
import { buildTerrain } from '../cumbre/terrain.js';
import { createVolcano, lavaTexture } from './volcano.js';
import { createVolcanicMaterial, createPlume, createSteam, createEmbers } from './lava.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
const SUN_ELEV = -1.2, SUN_AZ = -118;

/**
 * Volcán al anochecer: el sol se acaba de poner detrás del volcán, que se recorta contra el cielo
 * encendido. Del cráter sale una columna de ceniza iluminada desde abajo; una colada de lava baja
 * por el flanco y cruza el campo de basalto junto al mirador, con costra que se resquebraja y
 * avanza, chispas y fumarolas.
 */
export default {
  async create({ renderer, onProgress, quality, camera }) {
    const manager = new THREE.LoadingManager();
    const done = new Promise((res) => { manager.onLoad = res; manager.onError = (u) => console.warn('No se pudo cargar', u); });
    manager.onProgress = (_u, l, t) => onProgress?.(0.1 + 0.4 * (l / t), 'Texturas');
    const { basalt, cinder } = await loadPBRSets({ basalt: 'dark_rock_02', cinder: 'gravel_floor_02' }, manager, renderer);

    const scene = new THREE.Scene();
    const mobile = isMobile();

    // ── Cielo y sol ──────────────────────────────────────────────
    onProgress?.(0.52, 'Cielo');
    const sunDir = sunDirection(SUN_ELEV, SUN_AZ);
    const sunColor = new THREE.Color(1.0, 0.42, 0.18);
    const skyObj = createSky(renderer, sunDir, {
      turbidity: 8, rayleigh: 2.4, mieCoefficient: 0.0035, mieDirectionalG: 0.82,
      cloudCoverage: 0.38, cloudDensity: 0.5, cloudElevation: 0.45, cloudScale: 0.00022,
    });
    skyObj.sky.scale.setScalar(15000);
    scene.add(skyObj.sky);
    scene.environment = skyObj.envMap;
    scene.environmentIntensity = 0.8;

    const sun = new THREE.DirectionalLight(sunColor, 0.5);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(quality.shadowSize);
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.8;
    sun.shadow.radius = quality.shadowRadius;
    scene.add(sun, sun.target);

    // ── Relieve y coladas ────────────────────────────────────────
    onProgress?.(0.56, 'Volcán');
    await tick();
    const vol = createVolcano(12);
    const { V, VIEW, height, flows } = vol;
    const floatLinear = renderer.extensions.has('OES_texture_float_linear');
    const nearTex = lavaTexture(vol.near, floatLinear), farTex = lavaTexture(vol.far, floatLinear);
    const mat = createVolcanicMaterial({ basalt, cinder }, { near: vol.near, far: vol.far, nearTex, farTex, V });
    const CLOSE = [VIEW.x - 700, VIEW.z - 900, VIEW.x + 700, VIEW.z + 500];
    const MID = [-5200, -8600, 5200, 2400];
    const FAR = [-20000, -24000, 20000, 16000];
    const close = new THREE.Mesh(buildTerrain(height, CLOSE, mobile ? 260 : 520, null, 3), mat);
    await tick();
    const mid = new THREE.Mesh(buildTerrain(height, MID, mobile ? 380 : 760, [CLOSE[0] + 10, CLOSE[1] + 10, CLOSE[2] - 10, CLOSE[3] - 10]), mat);
    await tick();
    const far = new THREE.Mesh(buildTerrain(height, FAR, mobile ? 120 : 200, [MID[0] + 60, MID[1] + 60, MID[2] - 60, MID[3] - 60]), mat);
    for (const m of [close, mid]) { m.receiveShadow = true; m.castShadow = true; }
    far.receiveShadow = true;
    scene.add(close, mid, far);

    // ── Columna eruptiva, fumarolas y chispas ────────────────────
    onProgress?.(0.8, 'Ceniza');
    const plume = createPlume({ base: new THREE.Vector3(V.x, height(V.x, V.z) + 40, V.z), width: 5200, height: 7500, sunColor });
    scene.add(plume);
    const rand = mulberry32(4);
    const main = flows[0];
    const nearPts = main.pts.filter(([x, z]) => Math.hypot(x - VIEW.x, z - VIEW.z) < 260);
    const steamPos = [];
    for (let i = 0; i < 9; i++) {
      const [x, z] = nearPts[Math.floor(rand() * nearPts.length)];
      const side = rand() < 0.5 ? -1 : 1;
      const px = x + side * (25 + rand() * 40), pz = z + (rand() - 0.5) * 40;
      steamPos.push([new THREE.Vector3(px, height(px, pz) - 3, pz), 18 + rand() * 25]);
    }
    for (let i = 0; i < 5; i++) { // fumarolas del cono
      const a = Math.PI / 2 + (rand() - 0.5) * 2, d = 600 + rand() * 1400;
      const px = V.x + Math.cos(a) * d, pz = V.z + Math.sin(a) * d;
      steamPos.push([new THREE.Vector3(px, height(px, pz), pz), 220 + rand() * 260]);
    }
    const steam = createSteam(steamPos);
    scene.add(steam);
    const emberSrc = nearPts.map(([x, z]) => new THREE.Vector3(x, height(x, z) + 0.5, z));
    const embers = createEmbers(emberSrc, mobile ? 600 : 1800);
    scene.add(embers);

    // luces de la colada cercana (iluminan rocas y cámara); el resto del resplandor va en el sombreador
    const lavaLights = [];
    for (let i = 0; i < 5; i++) {
      const [x, z] = nearPts[Math.floor((i + 0.5) / 5 * nearPts.length)];
      const l = new THREE.PointLight(new THREE.Color(1.0, 0.38, 0.1), 220, 160, 2);
      l.position.set(x, height(x, z) + 12, z);
      scene.add(l); lavaLights.push(l);
    }
    const craterLight = new THREE.PointLight(new THREE.Color(1.0, 0.35, 0.1), 4e5, 3000, 2);
    craterLight.position.set(V.x, height(V.x, V.z) + 150, V.z);
    scene.add(craterLight);

    await done;
    onProgress?.(0.95, 'Compilando');

    // ── Vistas y planos ──────────────────────────────────────────
    const at = (x, z, dy) => [x, height(x, z) + dy, z];
    const P = main.pts;
    const idxNear = P.reduce((b, p, i) => (Math.hypot(p[0] - VIEW.x, p[1] - VIEW.z) < Math.hypot(P[b][0] - VIEW.x, P[b][1] - VIEW.z) ? i : b), 0);
    const pAt = (k) => P[Math.max(0, Math.min(P.length - 1, k))];
    const up = pAt(idxNear - 120), dn = pAt(idxNear + 90);
    /** Punto a un lado de la colada (d metros, perpendicular al cauce). */
    const side = (k, d, dy) => {
      const a = pAt(k - 2), b = pAt(k + 2), [x, z] = pAt(k);
      const ex = b[0] - a[0], ez = b[1] - a[1], l = Math.hypot(ex, ez) || 1;
      const px = x - (ez / l) * d, pz = z + (ex / l) * d;
      return at(px, pz, dy);
    };
    const view = {
      orbitTarget: [V.x, 700, V.z],
      orbitPosition: [VIEW.x + 600, 260, VIEW.z + 900],
      spawn: { position: [VIEW.x - 70, 0, VIEW.z + 40], yaw: Math.atan2(-(V.x - VIEW.x), -(V.z - VIEW.z)) + 0.15, pitch: 0.08 },
    };
    const shots = [
      // 0 · el volcán recortado contra el ocaso, la colada en primer plano
      { from: at(VIEW.x - 90, VIEW.z + 60, 2.2), to: at(VIEW.x - 70, VIEW.z + 20, 2.2), lookFrom: [V.x, 900, V.z], look: [V.x + 300, 1100, V.z], duration: 15, fov: 50 },
      // 1 · a ras de la lava: costra que avanza y grietas incandescentes
      { from: side(idxNear - 15, 22, 2.6), to: side(idxNear - 35, 20, 2.4), lookFrom: at(...pAt(idxNear - 60), 0.5), look: at(...pAt(idxNear - 110), 1), duration: 13, fov: 55 },
      // 2 · vuelo sobre la colada hacia el volcán
      { from: at(dn[0] + 40, dn[1] + 120, 90), to: at(up[0] + 20, up[1] - 260, 140), lookFrom: [V.x, 600, V.z], look: [V.x, 1000, V.z], duration: 16, fov: 58 },
      // 3 · fumarolas y campo de basalto, chispas al contraluz
      { from: at(VIEW.x + 80, VIEW.z - 40, 1.7), to: at(VIEW.x + 60, VIEW.z - 70, 1.8), lookFrom: at(pAt(idxNear - 30)[0], pAt(idxNear - 30)[1], 3), look: at(pAt(idxNear - 60)[0], pAt(idxNear - 60)[1], 6), duration: 13, fov: 60 },
      // 4 · gran plano: la columna eruptiva sobre el cono
      { from: [VIEW.x + 1400, 380, VIEW.z - 400], to: [VIEW.x + 1200, 420, VIEW.z - 800], lookFrom: [V.x, 1800, V.z], look: [V.x + 500, 2600, V.z], duration: 15, fov: 52 },
    ];

    const atmosphere = {
      color: new THREE.Color(0.36, 0.27, 0.32), sunColor: new THREE.Color(1.2, 0.5, 0.25),
      sunDir, density: 0.00022, falloff: 0.0009, base: 0, sunPower: 6, skyCube: skyObj.skyCube,
    };

    return {
      scene, sun, sunDir, shadowRange: 220, cameraFar: 40000,
      exposure: 1.5, bloom: 0.7, atmosphere,
      ao: { aoRadius: 4, intensity: 1.6 },
      bounds: [CLOSE[0] - 400, CLOSE[1] - 1200, CLOSE[2] + 400, CLOSE[3] + 600],
      heightAt: height, walkSpeed: 1.4,
      view, shots,
      update(dt, t) {
        skyObj.update(t);
        mat.userData.uniforms.uTime.value = t;
        plume.userData.uniforms.uTime.value = t;
        steam.userData.uniforms.uTime.value = t;
        embers.userData.uniforms.uTime.value = t;
        const fl = 0.85 + 0.15 * Math.sin(t * 2.3) * Math.sin(t * 3.7 + 1);
        lavaLights.forEach((l, i) => { l.intensity = 220 * (fl + 0.05 * Math.sin(t * 5 + i)); });
        craterLight.intensity = 4e5 * fl;
      },
      applyQuality(q) {
        sun.shadow.mapSize.setScalar(q.shadowSize);
        sun.shadow.radius = q.shadowRadius;
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      },
      dispose() { skyObj.dispose(); nearTex.dispose(); farTex.dispose(); },
    };
  },
};
