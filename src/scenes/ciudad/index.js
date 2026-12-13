import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadPBR } from '../../core/textures.js';
import { mulberry32 } from '../../core/noise.js';
import { isMobile } from '../../core/quality.js';
import { PlanarReflection } from '../../core/reflector.js';
import { STREET, GF, FH, createLots, buildBuildings, createFacadeMaterial } from './buildings.js';
import { buildStreet, streetHeight } from './street.js';
import { createNeonAtlas, createNeonMesh, createHalos, H_WORDS, V_WORDS, NEON_COLORS } from './neon.js';
import { createRain } from './rain.js';

const MODELS = import.meta.env.BASE_URL + 'assets/models/';
const LIGHTS_BY_LEVEL = { bajo: 6, medio: 10, alto: 14, ultra: 18 };

/** Prepara las mallas de un glTF para instanciarlas (opcionalmente una sola pieza, centrada en planta y apoyada en y=0). */
function modelParts(root, { pick = null, center = true } = {}) {
  root.updateMatrixWorld(true);
  const meshes = [];
  root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  const sel = pick != null ? [meshes[pick]] : meshes;
  const parts = sel.map((m) => ({ geo: m.geometry.clone().applyMatrix4(m.matrixWorld), mat: m.material, name: m.material.name }));
  if (center) {
    const box = new THREE.Box3();
    for (const p of parts) { p.geo.computeBoundingBox(); box.union(p.geo.boundingBox); }
    const c = box.getCenter(new THREE.Vector3());
    for (const p of parts) p.geo.translate(-c.x, -box.min.y, -c.z);
  }
  return parts;
}

/** Instancia las piezas según { pos, rot, scale (número o Vector3) }. */
function instanceParts(parts, items, { cast = true } = {}) {
  const group = new THREE.Group();
  if (!items.length) return group;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (const p of parts) {
    const im = new THREE.InstancedMesh(p.geo, p.mat, items.length);
    items.forEach((it, i) => {
      q.setFromAxisAngle(up, it.rot ?? 0);
      if (it.scale?.isVector3) s.copy(it.scale); else s.setScalar(it.scale ?? 1);
      im.setMatrixAt(i, m.compose(it.pos, q, s));
    });
    im.castShadow = cast; im.receiveShadow = true;
    im.computeBoundingSphere();
    group.add(im);
  }
  return group;
}

/** Cúpula de cielo nocturno nublado con contaminación lumínica. */
function createNightSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vDir;
      uniform float uTime;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float y = max(vDir.y, 0.0);
        vec3 horizon = vec3(0.06, 0.038, 0.03);
        vec3 zenith = vec3(0.008, 0.009, 0.016);
        vec3 col = mix(horizon, zenith, pow(y, 0.45));
        vec2 uv = vDir.xz / (vDir.y + 0.15) * 1.5 + vec2(uTime * 0.01, 0.0);
        float c = n2(uv) * 0.6 + n2(uv * 2.3) * 0.3 + n2(uv * 5.1) * 0.1;
        col *= 0.7 + 0.6 * c;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}

/** Mapa de entorno: cielo oscuro con manchas de neón y luz cálida a la altura de la calle. */
function createCityEnv(renderer, sky) {
  const envScene = new THREE.Scene();
  envScene.add(sky.clone());
  const quad = (pos, size, color, k) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[1]), new THREE.MeshBasicMaterial({ color: new THREE.Color(...color).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(...pos); m.lookAt(0, pos[1], 0);
    envScene.add(m);
  };
  // calle: paredes oscuras a ambos lados con ventanas y neones
  const wallMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.012, 0.011, 0.012), side: THREE.DoubleSide });
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(400, 40), wallMat);
    w.rotation.y = Math.PI / 2; w.position.set(s * 8, 20, 0);
    envScene.add(w);
  }
  const rand = mulberry32(4);
  for (let i = 0; i < 26; i++) {
    const s = rand() < 0.5 ? -1 : 1;
    const c = NEON_COLORS[Math.floor(rand() * NEON_COLORS.length)];
    quad([s * 7.8, 3 + rand() * 6, (rand() - 0.5) * 120], [2 + rand() * 2, 0.6 + rand()], c, 3);
  }
  for (let i = 0; i < 40; i++) {
    const s = rand() < 0.5 ? -1 : 1;
    quad([s * 7.9, 5 + rand() * 25, (rand() - 0.5) * 160], [1.2, 1.6], [1, 0.7, 0.45], 0.5 + rand());
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(envScene, 0.02).texture;
  pmrem.dispose();
  return env;
}

export default {
  async create({ renderer, onProgress, quality, level }) {
    const manager = new THREE.LoadingManager();
    const done = new Promise((res) => { manager.onLoad = res; manager.onError = (u) => console.warn('No se pudo cargar', u); });
    manager.onProgress = (_u, l, t) => onProgress?.(0.1 + 0.6 * (l / t), 'Texturas y modelos');

    const tex = {
      asphalt: loadPBR('asphalt_02', manager, renderer),
      pavement: loadPBR('concrete_floor_worn_001', manager, renderer),
      brick: loadPBR('red_brick_03', manager, renderer),
      plaster: loadPBR('painted_plaster_wall', manager, renderer),
      concrete: loadPBR('concrete_wall_008', manager, renderer),
    };
    const gl = new GLTFLoader(manager);
    const loadModel = (name) => new Promise((res) => gl.load(`${MODELS}${name}/${name}.gltf`, (g) => res(g.scene), undefined, () => res(null)));
    const modelNames = ['street_lamp_02', 'covered_car', 'metal_trash_can', 'modular_fire_escape', 'rollershutter_door', 'utility_box_01', 'water_manhole_cover', 'exterior_aircon_unit'];
    const modelsP = Promise.all(modelNames.map(loadModel));

    const scene = new THREE.Scene();
    const mobile = isMobile();

    // ── Cielo, entorno y niebla ──────────────────────────────────
    onProgress?.(0.04, 'Cielo');
    const sky = createNightSky();
    scene.add(sky);
    scene.environment = createCityEnv(renderer, sky);
    scene.environmentIntensity = 0.3;
    scene.fog = new THREE.FogExp2(new THREE.Color(0.028, 0.024, 0.027), 0.012);
    const moon = new THREE.HemisphereLight(new THREE.Color(0.06, 0.07, 0.1), new THREE.Color(0.02, 0.015, 0.012), 0.2);
    scene.add(moon);

    // ── Uniformes compartidos ────────────────────────────────────
    const reflection = new PlanarReflection({ level: 0, scale: quality.reflection });
    const shared = {
      uTime: { value: 0 }, uRain: { value: 1 }, uRoomBright: { value: 0.75 },
      ...reflection.uniforms,
    };

    // ── Edificios ────────────────────────────────────────────────
    onProgress?.(0.06, 'Edificios');
    const lots = createLots(11);
    const geo = buildBuildings(lots);
    const styleMats = [
      createFacadeMaterial(tex.brick, { scale: 2.2, uniforms: shared }),
      createFacadeMaterial(tex.plaster, { scale: 3, uniforms: shared }),
      createFacadeMaterial(tex.concrete, { scale: 3, uniforms: shared }),
    ];
    const buildings = new THREE.Group();
    geo.styles.forEach((g, i) => {
      const m = new THREE.Mesh(g, styleMats[i]);
      m.castShadow = m.receiveShadow = true;
      buildings.add(m);
    });
    const trim = new THREE.Mesh(geo.trim, styleMats[2]);
    trim.castShadow = trim.receiveShadow = true;
    buildings.add(trim);
    scene.add(buildings);

    // ── Calle ────────────────────────────────────────────────────
    const { roadMesh, walk } = buildStreet({ asphalt: tex.asphalt, pavement: tex.pavement, uniforms: shared });
    scene.add(roadMesh, walk);
    reflection.attach(roadMesh, [roadMesh, walk]);

    // ── Emisores de luz: farolas, neones, escaparates ────────────
    const rand = mulberry32(21);
    const emitters = []; // { pos, color:[r,g,b], intensity, range, flicker }
    const lotAt = (side, z) => lots.find((L) => L.side === side && z >= L.za && z < L.zb);
    const facadePoint = (L, u, y, out = 0) => new THREE.Vector3(L.fx - L.side * out, y, L.side > 0 ? L.za + u : L.zb - u);
    const facadeRot = (L) => -L.side * Math.PI / 2;

    const atlas = createNeonAtlas();
    const signs = [], halos = [], cabinets = [];
    let hi = 0, vi = 0;
    for (const L of lots) {
      const n = new THREE.Vector3(-L.side, 0, 0);
      const right = new THREE.Vector3(0, 0, L.side);
      if (L.shop === 2 && rand() < 0.8) {
        const w = Math.min(L.width * 0.55, 3.2 + rand() * 1.5), h = w / 4;
        const col = NEON_COLORS[Math.floor(rand() * NEON_COLORS.length)];
        const c = facadePoint(L, L.width / 2, GF - 0.52, 0.2);
        const flicker = rand() < 0.12 ? rand() + 0.01 : 0;
        signs.push({ center: c, right: right.clone().multiplyScalar(w), up: new THREE.Vector3(0, h, 0), slot: atlas.slots.h[hi++ % H_WORDS.length], color: col, power: 1.6, flicker });
        halos.push({ pos: c, size: w * 1.1, color: col, power: 0.16 });
        emitters.push({ pos: c.clone().addScaledVector(n, 0.8), color: col, intensity: 9 * w, range: 14, flicker });
      }
      if (L.shop === 2) {
        emitters.push({ pos: facadePoint(L, L.width / 2, 1.8, 1.2), color: [1, 0.8, 0.62], intensity: 14, range: 10, flicker: 0 });
      }
      if (L.floors >= 3 && rand() < 0.45) {
        const h = 2.8 + rand() * 1.8, w = h / 4;
        const col = NEON_COLORS[Math.floor(rand() * NEON_COLORS.length)];
        const u = rand() < 0.5 ? 1.0 : L.width - 1.0;
        const c = facadePoint(L, u, GF + 1.2 + h / 2, 0.35 + w / 2);
        const slot = atlas.slots.v[vi++ % V_WORDS.length];
        const flicker = rand() < 0.15 ? rand() + 0.01 : 0;
        // dos caras, una hacia cada lado de la calle
        signs.push({ center: c.clone().add(new THREE.Vector3(0, 0, 0.09)), right: new THREE.Vector3(w, 0, 0), up: new THREE.Vector3(0, h, 0), slot, color: col, power: 1.8, flicker });
        signs.push({ center: c.clone().add(new THREE.Vector3(0, 0, -0.09)), right: new THREE.Vector3(-w, 0, 0), up: new THREE.Vector3(0, h, 0), slot, color: col, power: 1.8, flicker });
        cabinets.push({ pos: c, size: new THREE.Vector3(w * 1.02, h * 1.02, 0.16) });
        halos.push({ pos: c, size: h * 1.1, color: col, power: 0.14 });
        emitters.push({ pos: c.clone(), color: col, intensity: 14 * h, range: 16, flicker });
      }
    }

    // ── Modelos ──────────────────────────────────────────────────
    const [lampM, carM, trashM, escapeM, shutterM, boxM, manholeM, acM] = await modelsP;
    onProgress?.(0.72, 'Mobiliario urbano');
    const props = new THREE.Group();
    scene.add(props);

    // farolas de pared, alternando lados
    const lampItems = [];
    let bulbLocal = new THREE.Vector3(0, 0.6, 0.6);
    if (lampM) {
      lampM.updateMatrixWorld(true);
      lampM.traverse((o) => {
        if (!o.isMesh) return;
        if (/bulb/i.test(o.material.name)) {
          o.geometry.computeBoundingBox();
          bulbLocal = o.geometry.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(o.matrixWorld);
          o.material.emissive = new THREE.Color(1, 0.75, 0.45);
          o.material.emissiveIntensity = 40;
        }
        if (/glass/i.test(o.material.name)) { o.material.transparent = true; o.material.opacity = 0.35; o.material.depthWrite = false; }
      });
    }
    let side = 1;
    for (let z = STREET.z0 + 10; z < STREET.z1 - 6; z += 21) {
      side = -side;
      const L = lotAt(side, z);
      if (!L) continue;
      const pos = new THREE.Vector3(L.fx - L.side * 0.02, 5.6, z);
      const rot = facadeRot(L);
      lampItems.push({ pos, rot, scale: 1.6 });
      const b = bulbLocal.clone().multiplyScalar(1.6).applyAxisAngle(new THREE.Vector3(0, 1, 0), rot).add(pos);
      const warm = rand() < 0.75;
      const col = warm ? [1.0, 0.62, 0.3] : [0.85, 0.9, 1.0];
      emitters.push({ pos: b.clone().add(new THREE.Vector3(0, -0.2, 0)), color: col, intensity: 90, range: 26, flicker: 0 });
      halos.push({ pos: b, size: 2.6, color: col, power: 0.5 });
    }
    // dos farolas dentro del callejón
    for (const [x, z, rot] of [[22, STREET.alley[0], 0], [33, STREET.alley[1], Math.PI]]) {
      const pos = new THREE.Vector3(x, 4.6, z);
      lampItems.push({ pos, rot, scale: 1.6 });
      const b = bulbLocal.clone().multiplyScalar(1.6).applyAxisAngle(new THREE.Vector3(0, 1, 0), rot).add(pos);
      emitters.push({ pos: b.clone().add(new THREE.Vector3(0, -0.2, 0)), color: [1.0, 0.55, 0.25], intensity: 70, range: 22, flicker: 0 });
      halos.push({ pos: b, size: 2.4, color: [1.0, 0.55, 0.25], power: 0.5 });
    }
    if (lampM) props.add(instanceParts(modelParts(lampM, { center: false }), lampItems, { cast: false }));

    // coches aparcados junto al bordillo
    const carItems = [];
    for (let i = 0; i < 7; i++) {
      const s = i % 2 ? 1 : -1;
      carItems.push({ pos: new THREE.Vector3(s * 3.35, 0, -120 + i * 36 + rand() * 12), rot: (s > 0 ? 0 : Math.PI) + (rand() - 0.5) * 0.04, scale: 1 });
    }
    if (carM) props.add(instanceParts(modelParts(carM), carItems));

    // cubos de basura, cajas eléctricas y aparatos de aire acondicionado
    const trashItems = [], boxItems = [], acItems = [[], []], shutterItems = [[], []], escapeItems = [];
    for (const L of lots) {
      const rot = facadeRot(L);
      if (rand() < 0.45) {
        const u = 0.6 + rand() * (L.width - 1.2);
        const k = 1 + Math.floor(rand() * 3);
        for (let j = 0; j < k; j++) trashItems.push({ pos: facadePoint(L, u + j * 0.72, STREET.curb, 0.42), rot: rot + (rand() - 0.5) * 0.5, scale: 1 });
      }
      if (rand() < 0.25) boxItems.push({ pos: new THREE.Vector3(L.side * (STREET.road + 0.45), STREET.curb, (L.za + L.zb) / 2), rot: rot + Math.PI, scale: 1 });
      // ventanas: aire acondicionado bajo algunas
      const nx = Math.floor(L.width / L.spacing), m0 = (L.width - nx * L.spacing) / 2;
      for (let f = 0; f < L.floors; f++) {
        for (let ix = 0; ix < nx; ix++) {
          if (rand() > 0.09) continue;
          const u = m0 + (ix + 0.5) * L.spacing + (rand() - 0.5) * 0.3;
          acItems[rand() < 0.5 ? 0 : 1].push({ pos: facadePoint(L, u, GF + f * FH + 0.12, 0.2), rot, scale: 1 });
        }
      }
      // persianas metálicas en las plantas bajas cerradas
      if (L.shop === 1) {
        const n = L.width > 11 ? 2 : 1;
        for (let j = 0; j < n; j++) {
          const u = (L.width / (n + 1)) * (j + 1);
          shutterItems[rand() < 0.5 ? 0 : 1].push({ pos: facadePoint(L, u, STREET.curb, 0.0), rot, scale: new THREE.Vector3(2.1, 1.12, 1) });
        }
      }
      // escaleras de incendios en edificios de ladrillo altos
      if (L.style === 0 && L.floors >= 4 && rand() < 0.7) {
        escapeItems.push({ pos: facadePoint(L, L.width / 2, GF - 0.2, 0.75), rot, scale: 1 });
      }
    }
    // tapas de registro en la calzada
    const manholeItems = [];
    for (let z = STREET.z0 + 15; z < STREET.z1; z += 31) manholeItems.push({ pos: new THREE.Vector3((rand() - 0.5) * 4, 0.0, z), rot: rand() * 6.28, scale: 1.1 });

    if (trashM) props.add(instanceParts(modelParts(trashM), trashItems));
    if (boxM) props.add(instanceParts(modelParts(boxM), boxItems));
    if (acM) acItems.forEach((items, k) => props.add(instanceParts(modelParts(acM, { pick: k }), items)));
    if (shutterM) shutterItems.forEach((items, k) => props.add(instanceParts(modelParts(shutterM, { pick: k }), items)));
    if (escapeM) props.add(instanceParts(modelParts(escapeM), escapeItems));
    if (manholeM) props.add(instanceParts(modelParts(manholeM), manholeItems, { cast: false }));

    // cajas de los rótulos verticales
    if (cabinets.length) {
      const cab = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.35, metalness: 0.6 }), cabinets.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion();
      // la caja es perpendicular a la fachada: ancho en X, grosor en Z
      cabinets.forEach((c, i) => cab.setMatrixAt(i, m.compose(c.pos, q, c.size)));
      props.add(cab);
    }

    const neon = createNeonMesh(signs, atlas.tex, shared);
    neon.material.side = THREE.FrontSide;
    scene.add(neon);
    const haloMesh = createHalos(halos);
    scene.add(haloMesh);

    // ── Grupo de luces dinámicas (las más cercanas a la cámara) ──
    const nLights = mobile ? 6 : LIGHTS_BY_LEVEL[level] ?? 12;
    const pool = [];
    for (let i = 0; i < nLights; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 20, 2);
      scene.add(l);
      pool.push(l);
    }
    let activeLights = nLights;

    // ── Lluvia ───────────────────────────────────────────────────
    const rainMax = mobile ? 5000 : 16000;
    const rain = createRain(rainMax, 6);
    scene.add(rain);

    await done;
    onProgress?.(0.95, 'Compilando');

    const flick = (seed, t) => {
      if (seed <= 0) return 1;
      const k = Math.floor(t * 14 + seed * 97);
      const r = (Math.sin(k * 12.9898 + seed * 78.233) * 43758.5453) % 1;
      const b = (Math.sin(Math.floor(t * 0.7 + seed * 13) * 4.1) * 9137.1) % 1;
      const burst = Math.abs(b) > 0.6;
      return burst ? (Math.abs(r) > 0.45 ? 1 : 0.1) : 1;
    };

    const order = emitters.map((_, i) => i);
    const d2 = new Float32Array(emitters.length);
    const rainU = rain.userData.uniforms;
    const updateLights = (cam, t) => {
      const cp = cam.position;
      for (let i = 0; i < emitters.length; i++) d2[i] = emitters[i].pos.distanceToSquared(cp);
      order.sort((a, b) => d2[a] - d2[b]);
      const cut = order.length > activeLights ? Math.sqrt(d2[order[activeLights]]) : 1e9;
      for (let i = 0; i < pool.length; i++) {
        const l = pool[i];
        if (i >= activeLights || i >= order.length) { l.intensity = 0; continue; }
        const e = emitters[order[i]];
        const d = Math.sqrt(d2[order[i]]);
        const fade = 1 - THREE.MathUtils.smoothstep(d, cut - 10, cut);
        l.position.copy(e.pos);
        l.color.setRGB(e.color[0], e.color[1], e.color[2]);
        l.intensity = e.intensity * fade * flick(e.flicker, t);
        l.distance = e.range;
        if (i < 6) {
          rainU.uLightPos.value[i].copy(e.pos);
          rainU.uLightCol.value[i].setRGB(e.color[0], e.color[1], e.color[2]).multiplyScalar(l.intensity * 0.012);
        }
      }
    };

    // ── Vistas ───────────────────────────────────────────────────
    const view = {
      orbitTarget: [0, 3, 0],
      orbitPosition: [-3, 10, 34],
      spawn: { position: [2.6, 0, 40], yaw: 0, pitch: 0.02 },
    };
    const shots = [
      { from: [1.4, 0.32, 46], to: [1.1, 0.42, 30], lookFrom: [0.2, 1.6, -40], look: [0, 2.2, -70], duration: 14, fov: 48 },
      { from: [-2.4, 1.7, 8], to: [-1.2, 15, -2], lookFrom: [0, 4, -60], look: [0, 3, -90], duration: 14, fov: 52 },
      { from: [6.1, 1.65, -18], to: [6.0, 1.65, -36], lookFrom: [4.2, 1.7, -40], look: [3.8, 1.7, -58], duration: 14, fov: 55 },
      { from: [-2.5, 1.7, 23], to: [2.5, 1.6, 21], lookFrom: [40, 2.5, 18], look: [40, 3, 21], duration: 12, fov: 50 },
      { from: [0, 32, 70], to: [0, 27, 40], lookFrom: [0, 0, -40], look: [0, 0, -90], duration: 14, fov: 50 },
    ];

    const applyQuality = (q, lvl) => {
      reflection.scale = q.reflection;
      reflection.enabled = q.reflection > 0;
      activeLights = Math.min(pool.length, mobile ? 6 : LIGHTS_BY_LEVEL[lvl] ?? 12);
      rain.geometry.instanceCount = Math.floor(rainMax * Math.max(0.35, q.vegetation));
    };

    return {
      scene, sun: null, sunDir: new THREE.Vector3(0, 1, 0), shadowRange: 60, waterLevel: null,
      exposure: 1.0, bloom: 0.55,
      bounds: [-STREET.facade + 0.7, STREET.z0 + 12, STREET.facade - 0.7, STREET.z1 - 12],
      heightAt: (x) => streetHeight(x), walkSpeed: 0.8,
      view, shots,
      update(dt, t, cam) {
        shared.uTime.value = t;
        sky.material.uniforms.uTime.value = t;
        rainU.uTime.value = t;
        rainU.uCam.value.copy(cam.position);
        updateLights(cam, t);
        reflection.request();
      },
      applyQuality,
      resize(w, h) { reflection.setSize(w, h); },
      dispose() { reflection.dispose(); atlas.tex.dispose(); scene.environment?.dispose(); },
    };
  },
};
