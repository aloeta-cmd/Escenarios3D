import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadPBRSets } from '../../core/textures.js';
import { isMobile } from '../../core/quality.js';
import { mulberry32 } from '../../core/noise.js';
import { PlanarReflection } from '../../core/reflector.js';
import { makeWet } from '../ciudad/street.js';
import { createRain } from '../ciudad/rain.js';
import { createSteam } from '../volcan/lava.js';
import { CANYON, planCity, buildTowers, createTowerMaterial } from './towers.js';
import { NEON, createPanels, createStrips, createTraffic, createCloudDeck, createCitySky } from './signs.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
const LIGHTS_BY_LEVEL = { bajo: 4, medio: 6, alto: 8, ultra: 10 };

/**
 * Megaciudad de neón (diseño propio): una pasarela mojada a 150 m de altura asomada a un cañón de
 * megatorres. Abajo, la calle y el vapor; arriba, nubes bajas teñidas de magenta. Tráfico aéreo
 * (solo luces) en carriles a varias alturas, paneles luminosos sin texto legible y lluvia.
 */
export default {
  async create({ renderer, onProgress, quality }) {
    const manager = new THREE.LoadingManager();
    const done = new Promise((res) => { manager.onLoad = res; manager.onError = (u) => console.warn('No se pudo cargar', u); });
    manager.onProgress = (_u, l, t) => onProgress?.(0.1 + 0.4 * (l / t), 'Texturas');
    const tex = await loadPBRSets({ deck: 'concrete_floor_worn_001', street: 'asphalt_02' }, manager, renderer);

    const scene = new THREE.Scene();
    const mobile = isMobile();
    const W = CANYON.walkY;

    // ── Cielo y entorno ──────────────────────────────────────────
    onProgress?.(0.5, 'Torres');
    const sky = createCitySky();
    scene.add(sky);
    // entorno: cielo + manchas de neón alrededor, para que el vidrio y lo mojado reflejen color
    const envScene = new THREE.Scene();
    envScene.add(createCitySky());
    const er = mulberry32(4);
    for (let i = 0; i < 60; i++) {
      const c = NEON[Math.floor(er() * NEON.length)].clone().multiplyScalar(1.5 + er() * 4);
      const q = new THREE.Mesh(new THREE.PlaneGeometry(0.4 + er() * 1.2, 0.6 + er() * 2), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
      const a = er() * Math.PI * 2, y = (er() - 0.3) * 6;
      q.position.set(Math.cos(a) * 8, y, Math.sin(a) * 8); q.lookAt(0, y, 0);
      envScene.add(q);
    }
    for (let i = 0; i < 200; i++) { // ventanas lejanas
      const q = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.1), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.85, 0.65).multiplyScalar(0.6 + er()) }));
      const a = er() * Math.PI * 2, y = (er() - 0.5) * 8;
      q.position.set(Math.cos(a) * 9, y, Math.sin(a) * 9); q.lookAt(0, y, 0);
      envScene.add(q);
    }
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(envScene, 0.02);
    pmrem.dispose();
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.6;
    scene.add(new THREE.HemisphereLight(new THREE.Color(0.25, 0.08, 0.2), new THREE.Color(0.02, 0.03, 0.05), 0.25));

    // ── Torres ───────────────────────────────────────────────────
    await tick();
    const towers = planCity(21);
    const towerMat = createTowerMaterial();
    const city = new THREE.Mesh(buildTowers(towers, { mobile }), towerMat);
    scene.add(city);

    // ── Calle del fondo: asfalto mojado con regueros de luz ─────
    let streetU;
    const streetMat = makeWet(new THREE.MeshStandardMaterial({
      map: tex.street.diff, normalMap: tex.street.nor, roughnessMap: tex.street.arm, roughness: 1, color: 0x404048,
    }), { uniforms: streetU = { uTime: { value: 0 }, uRain: { value: 1 }, uMirror: { value: null }, uMirrorMatrix: { value: new THREE.Matrix4() }, uMirrorOn: { value: 0 } }, puddles: 0.6 });
    for (const t of [tex.street.diff, tex.street.nor, tex.street.arm]) t.repeat.set(1 / 6, 1 / 6);
    const street = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2), streetMat);
    scene.add(street);
    // líneas de luz de los carriles de la calle
    const laneG = [];
    for (const [z, c] of [[-30, 0], [-12, 2], [12, 2], [30, 1]]) {
      const g = new THREE.PlaneGeometry(3200, 0.6).rotateX(-Math.PI / 2);
      g.translate(300, 0.05, z);
      const col = [new THREE.Color(0.15, 0.9, 1.0), new THREE.Color(1.0, 0.25, 0.7), new THREE.Color(1.0, 0.6, 0.2)][c].multiplyScalar(2.5);
      const n = g.attributes.position.count;
      g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [col.r, col.g, col.b]).flat(), 3));
      laneG.push(g);
    }
    scene.add(new THREE.Mesh(mergeGeometries(laneG), new THREE.MeshBasicMaterial({ vertexColors: true })));

    // ── Pasarela ─────────────────────────────────────────────────
    const shared = { uTime: { value: 0 }, uRain: { value: 1 } };
    const reflection = new PlanarReflection({ level: W, scale: quality.reflection });
    Object.assign(shared, reflection.uniforms);
    for (const t of [tex.deck.diff, tex.deck.nor, tex.deck.arm]) t.repeat.set(1 / 3, 1 / 3);
    const deckMat = makeWet(new THREE.MeshStandardMaterial({
      map: tex.deck.diff, normalMap: tex.deck.nor, roughnessMap: tex.deck.arm, aoMap: tex.deck.arm, roughness: 1, color: 0x9a9aa0,
    }), { uniforms: shared, puddles: 1, joints: 1.5 });
    const DECK = { x0: -6, x1: 30, z0: -46, z1: -18 };
    const deckG = new THREE.BoxGeometry(DECK.x1 - DECK.x0, 1.2, DECK.z1 - DECK.z0);
    deckG.translate((DECK.x0 + DECK.x1) / 2, W - 0.6, (DECK.z0 + DECK.z1) / 2);
    const deck = new THREE.Mesh(deckG, deckMat);
    deck.receiveShadow = true;
    scene.add(deck);
    reflection.attach(deck, [deck]);
    // barandilla de vidrio con pasamanos luminoso, y vigas bajo la pasarela
    const metal = new THREE.MeshStandardMaterial({ color: 0x1a1b20, metalness: 0.9, roughness: 0.3 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x88a0b0, metalness: 0, roughness: 0.05, transmission: 0.9, transparent: true, opacity: 0.25, depthWrite: false });
    const rail = new THREE.Group();
    const edge = [[DECK.x0, DECK.z1, DECK.x1, DECK.z1], [DECK.x0, DECK.z0 + 0.1, DECK.x0, DECK.z1], [DECK.x1, DECK.z0 + 0.1, DECK.x1, DECK.z1]];
    const strip = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.9, 1.0).multiplyScalar(3) });
    for (const [ax, az, bx, bz] of edge) {
      const L = Math.hypot(bx - ax, bz - az), cx = (ax + bx) / 2, cz = (az + bz) / 2, rot = Math.atan2(bz - az, bx - ax);
      const pane = new THREE.Mesh(new THREE.BoxGeometry(L, 1.05, 0.04), glass);
      pane.position.set(cx, W + 0.55, cz); pane.rotation.y = -rot;
      const top = new THREE.Mesh(new THREE.BoxGeometry(L, 0.06, 0.1), strip);
      top.position.set(cx, W + 1.1, cz); top.rotation.y = -rot;
      const kick = new THREE.Mesh(new THREE.BoxGeometry(L, 0.12, 0.14), metal);
      kick.position.set(cx, W + 0.06, cz); kick.rotation.y = -rot;
      rail.add(pane, top, kick);
      for (let s = 0; s <= L; s += 3) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.1, 0.08), metal);
        post.position.set(ax + (bx - ax) * (s / L), W + 0.55, az + (bz - az) * (s / L));
        rail.add(post);
      }
    }
    for (let x = DECK.x0 + 2; x < DECK.x1; x += 8) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.8, 2.5, DECK.z1 - DECK.z0), metal);
      beam.position.set(x, W - 2.4, (DECK.z0 + DECK.z1) / 2);
      rail.add(beam);
    }
    // marquesina sobre la entrada a la torre, con tira de luz cálida
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(22, 0.4, 7), metal);
    canopy.position.set(12, W + 5.5, DECK.z0 + 3.5);
    const warm = new THREE.Mesh(new THREE.BoxGeometry(21, 0.05, 0.2), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.7, 0.4).multiplyScalar(4) }));
    warm.position.set(12, W + 5.28, DECK.z0 + 6.8);
    rail.add(canopy, warm);
    scene.add(rail);

    // ── Neones, tráfico, nubes y vapor ───────────────────────────
    await tick();
    const panels = createPanels(towers, { count: mobile ? 70 : 140 });
    const strips = createStrips(towers);
    const traffic = createTraffic({ count: mobile ? 350 : 900 });
    const clouds = createCloudDeck(640);
    scene.add(panels, strips, traffic, clouds);
    const sr = mulberry32(12);
    const vents = [];
    for (let i = 0; i < 26; i++) vents.push([new THREE.Vector3(-500 + sr() * 1600, 0, (sr() - 0.5) * 70), 25 + sr() * 45]);
    for (let i = 0; i < 10; i++) { // chimeneas en azoteas
      const t = towers[Math.floor(sr() * towers.length)];
      vents.push([new THREE.Vector3(t.x, t.h, t.z), 30 + sr() * 50]);
    }
    const steam = createSteam(vents);
    scene.add(steam);

    // luces puntuales: los paneles más próximos a la pasarela tiñen el suelo mojado
    const near = panels.userData.items
      .map((it) => ({ it, d: Math.hypot(it.x - 12, it.y - W, it.z + 30) }))
      .sort((a, b) => a.d - b.d);
    const pool = [];
    const maxLights = mobile ? 4 : 10;
    for (let i = 0; i < maxLights && i < near.length; i++) {
      const { it } = near[i];
      const l = new THREE.PointLight(NEON[it.color], 0, 0, 2);
      // luz de área aproximada: intensidad ∝ superficie del panel
      l.userData.base = it.w * it.h * 6;
      l.position.set(it.x, it.y, it.z - it.side * 4);
      scene.add(l);
      pool.push(l);
    }
    const lamp = new THREE.PointLight(new THREE.Color(1, 0.72, 0.45), 160, 0, 2);
    lamp.position.set(12, W + 5, DECK.z0 + 6);
    scene.add(lamp);
    let activeLights = pool.length;

    const rainMax = mobile ? 5000 : 16000;
    const rain = createRain(rainMax, 6);
    const rainU = rain.userData.uniforms;
    rainU.uBox.value.set(40, 22, 40);
    rainU.uSpeed.value = 11;
    rainU.uAmbient.value.setRGB(0.09, 0.05, 0.09);
    scene.add(rain);

    await done;
    onProgress?.(0.95, 'Compilando');

    // ── Vistas y planos ──────────────────────────────────────────
    const view = {
      orbitTarget: [200, 180, 0],
      orbitPosition: [-260, 260, 160],
      spawn: { position: [12, W, -24], yaw: -Math.PI / 2, pitch: 0.08 },
    };
    const shots = [
      // 0 · en la pasarela, mirando por el cañón hacia la megatorre
      { from: [4, W + 1.7, -30], to: [14, W + 1.7, -26], lookFrom: [600, W + 60, 0], look: [700, W + 90, 20], duration: 15, fov: 55 },
      // 1 · a ras del suelo mojado: reflejos y lluvia
      { from: [24, W + 0.35, -40], to: [20, W + 0.4, -36], lookFrom: [-200, W + 30, -10], look: [-200, W + 50, 0], duration: 13, fov: 50 },
      // 2 · asomado a la barandilla, mirando abajo hacia la calle y el tráfico
      { from: [6, W + 4, -14], to: [18, W + 3, -12], lookFrom: [260, 20, 5], look: [320, 30, 0], duration: 13, fov: 58 },
      // 3 · vuelo por el cañón entre el tráfico
      { from: [-600, 210, -6], to: [100, 240, 10], lookFrom: [600, 260, 0], look: [1300, 360, 40], duration: 18, fov: 58 },
      // 4 · sobre las nubes de abajo: el bosque de torres desde lo alto
      { from: [-900, 560, 700], to: [-700, 600, 500], lookFrom: [300, 200, 0], look: [400, 220, -50], duration: 16, fov: 50 },
    ];

    const applyQuality = (q, lvl) => {
      reflection.scale = q.reflection;
      reflection.enabled = q.reflection > 0;
      activeLights = Math.min(pool.length, mobile ? 4 : LIGHTS_BY_LEVEL[lvl] ?? 8);
      rain.geometry.instanceCount = Math.floor(rainMax * Math.max(0.35, q.vegetation));
    };

    const atmosphere = {
      color: new THREE.Color(0.11, 0.045, 0.09), sunColor: new THREE.Color(0.11, 0.045, 0.09),
      sunDir: new THREE.Vector3(0, 1, 0), density: 0.0006, falloff: 0.0025, base: 0, sunPower: 8,
    };

    return {
      scene, sun: null, sunDir: new THREE.Vector3(0, 1, 0), shadowRange: 60, cameraFar: 9000,
      exposure: 1.0, bloom: 0.75, atmosphere,
      ao: { aoRadius: 1.5, intensity: 1.0 },
      bounds: [DECK.x0 + 0.5, DECK.z0 + 0.5, DECK.x1 - 0.5, DECK.z1 - 0.5],
      heightAt: () => W, walkSpeed: 0.8,
      view, shots,
      update(dt, t, cam) {
        shared.uTime.value = t;
        streetU.uTime.value = t;
        towerMat.userData.uniforms.uTime.value = t;
        panels.userData.uniforms.uTime.value = t;
        clouds.userData.uniforms.uTime.value = t;
        steam.userData.uniforms.uTime.value = t;
        traffic.userData.update(t);
        rainU.uTime.value = t;
        rainU.uCam.value.copy(cam.position);
        pool.forEach((l, i) => {
          const on = i < activeLights;
          // los paneles parpadean a veces: la luz los sigue
          const fl = Math.sin(t * 1.3 + i * 2.1) > 0.97 ? 0.3 : 1;
          l.intensity = on ? l.userData.base * fl : 0;
          if (i < 6) {
            rainU.uLightPos.value[i].copy(l.position);
            rainU.uLightCol.value[i].copy(l.color).multiplyScalar(on ? 0.4 : 0);
          }
        });
        reflection.request();
      },
      applyQuality,
      resize(w, h) { reflection.setSize(w, h); },
      dispose() { reflection.dispose(); envRT.dispose(); },
    };
  },
};
