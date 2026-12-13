import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadPBR } from '../../core/textures.js';
import { createSky, sunDirection, celestial, createStars } from '../../core/sky.js';
import { mulberry32, createNoise2D } from '../../core/noise.js';
import { isMobile } from '../../core/quality.js';
import { createForestTerrain, buildGroundGeometry, createForestGroundMaterial } from './ground.js';
import { createFirVariants, createFoliageMaterial, Forest } from './trees.js';
import { createGrass } from '../costa/vegetation.js';

const BOUNDS = [-330, -330, 330, 330];
const MODELS = import.meta.env.BASE_URL + 'assets/models/';
const TEX = import.meta.env.BASE_URL + 'assets/textures/';

function shuffle(arr, rand) {
  for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr;
}

/**
 * Instancia las mallas de un glTF según una lista de transformaciones, en bloques espaciales
 * (cada bloque es un InstancedMesh con su propia esfera envolvente → recorte por frustum y distancia).
 */
function instanceGltf(gltfScene, items, { cast = true, receive = true, chunk = 60, maxDist = Infinity } = {}) {
  const meshes = [];
  gltfScene.updateMatrixWorld(true);
  gltfScene.traverse((o) => { if (o.isMesh) meshes.push(o); });
  const group = new THREE.Group();
  group.userData.maxDist = maxDist;
  const buckets = new Map();
  for (const it of items) {
    const mi = it.mesh ?? 0;
    const k = `${mi}:${Math.floor(it.pos.x / chunk)}:${Math.floor(it.pos.z / chunk)}`;
    if (!buckets.has(k)) buckets.set(k, { mi, list: [] });
    buckets.get(k).list.push(it);
  }
  const geos = meshes.map((src) => src.geometry.clone().applyMatrix4(src.matrixWorld));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3();
  for (const { mi, list } of buckets.values()) {
    const src = meshes[mi % meshes.length];
    const im = new THREE.InstancedMesh(geos[mi % meshes.length], src.material, list.length);
    list.forEach((it, i) => {
      q.setFromEuler(e.set(it.tilt?.[0] ?? 0, it.rot ?? 0, it.tilt?.[1] ?? 0));
      m.compose(it.pos, q, sc.setScalar(it.scale ?? 1));
      im.setMatrixAt(i, m);
    });
    im.castShadow = cast; im.receiveShadow = receive;
    im.computeBoundingSphere();
    im.userData.full = list.length;
    group.add(im);
  }
  return group;
}

/** Oculta los bloques lejanos de un grupo creado con instanceGltf. */
function cullGroup(group, camPos, fraction = 1) {
  const md = group.userData.maxDist;
  for (const im of group.children) {
    const c = im.boundingSphere.center;
    const d = Math.hypot(c.x - camPos.x, c.z - camPos.z) - im.boundingSphere.radius;
    im.visible = d < md;
    im.count = Math.max(1, Math.floor(im.userData.full * fraction));
  }
}

export default {
  async create({ renderer, onProgress, quality, camera }) {
    const manager = new THREE.LoadingManager();
    const done = new Promise((res, rej) => { manager.onLoad = res; manager.onError = (u) => console.warn('No se pudo cargar', u); });
    manager.onProgress = (_u, l, t) => onProgress?.(0.1 + 0.55 * (l / t), 'Texturas y modelos');

    const floor = loadPBR('brown_mud_leaves_01', manager, renderer);
    const trail = loadPBR('rocky_trail', manager, renderer);
    const moss = loadPBR('mossy_rock', manager, renderer);
    const tl = new THREE.TextureLoader(manager);
    const twig = tl.load(TEX + 'fir_tree_01/twig.webp');
    twig.colorSpace = THREE.SRGBColorSpace; twig.anisotropy = 4;
    const bark = {
      diff: tl.load(TEX + 'fir_tree_01/bark_diff.webp'), nor: tl.load(TEX + 'fir_tree_01/bark_nor.webp'), arm: tl.load(TEX + 'fir_tree_01/bark_arm.webp'),
    };
    bark.diff.colorSpace = THREE.SRGBColorSpace;
    for (const t of Object.values(bark)) t.wrapS = t.wrapT = THREE.RepeatWrapping;

    const gl = new GLTFLoader(manager);
    const loadModel = (name) => new Promise((res) => gl.load(`${MODELS}${name}/${name}.gltf`, (g) => res(g.scene), undefined, () => res(null)));
    const modelsP = Promise.all(['fern_02', 'rock_moss_set_01', 'dead_tree_trunk', 'tree_stump_01'].map(loadModel));

    const scene = new THREE.Scene();
    const terrain = createForestTerrain(5);
    const { height, pathDist, curve, clearing } = terrain;

    // ── Cielo y sol de amanecer ──────────────────────────────────
    onProgress?.(0.04, 'Cielo');
    const SUN_ELEV = 15, SUN_AZ = 14;
    const sunDir = sunDirection(SUN_ELEV, SUN_AZ);
    const sunColor = new THREE.Color(1.0, 0.7, 0.45);
    const sky = createSky(renderer, sunDir, {
      turbidity: 5, rayleigh: 1.6, mieCoefficient: 0.004, mieDirectionalG: 0.82, cloudCoverage: 0.22, cloudElevation: 0.6,
    });
    scene.add(sky.sky);
    const stars = createStars();
    scene.add(stars);
    scene.environment = sky.envMap;
    scene.environmentIntensity = 0.55;

    const sun = new THREE.DirectionalLight(sunColor, 4.2);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(quality.shadowSize);
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.4;
    sun.shadow.radius = quality.shadowRadius;
    scene.add(sun, sun.target);

    // ── Suelo ─────────────────────────────────────────────────────
    onProgress?.(0.06, 'Terreno');
    await new Promise((r) => setTimeout(r, 0));
    const seg = isMobile() ? 220 : 440;
    const ground = new THREE.Mesh(buildGroundGeometry(terrain, BOUNDS, seg), createForestGroundMaterial({ floor, trail, moss }));
    ground.receiveShadow = true;
    scene.add(ground);

    // ── Árboles ───────────────────────────────────────────────────
    onProgress?.(0.08, 'Árboles');
    await new Promise((r) => setTimeout(r, 0));
    const rand = mulberry32(77);
    const dens = createNoise2D(9);
    const placements = [];
    const spacing = 6.6;
    for (let x = BOUNDS[0] + 10; x < BOUNDS[2] - 10; x += spacing) {
      for (let z = BOUNDS[1] + 10; z < BOUNDS[3] - 10; z += spacing) {
        const px = x + (rand() - 0.5) * spacing * 0.9, pz = z + (rand() - 0.5) * spacing * 0.9;
        const d = dens(px * 0.012, pz * 0.012) * 0.5 + 0.5;
        if (rand() > 0.35 + d * 0.75) continue;
        if (pathDist(px, pz) < 3.6 + rand() * 2) continue;
        const cd = Math.hypot(px - clearing.x, pz - clearing.y);
        if (cd < 16 + rand() * 10) continue;
        const variant = Math.floor(rand() * 3);
        const scale = 0.7 + rand() * 0.55;
        const shade = 0.75 + rand() * 0.3;
        placements.push({
          pos: new THREE.Vector3(px, height(px, pz) - 0.15, pz), rot: rand() * Math.PI * 2, scale, stretch: 0.9 + rand() * 0.25,
          variant, tint: [shade * (0.95 + rand() * 0.1), shade, shade * (0.9 + rand() * 0.12)],
        });
      }
    }
    shuffle(placements, rand);
    const variants = createFirVariants(3, 21);
    const folUniforms = { uTime: { value: 0 }, uSunDirW: { value: sunDir.clone() }, uSunCol: { value: sunColor.clone().multiplyScalar(1.4) } };
    const trunkMat = new THREE.MeshStandardMaterial({
      map: bark.diff, normalMap: bark.nor, roughnessMap: bark.arm, aoMap: bark.arm, color: new THREE.Color(0.8, 0.75, 0.7), roughness: 1, metalness: 0,
    });
    const foliageMat = createFoliageMaterial(twig, folUniforms);
    const forest = new Forest({ variants, placements, trunkMat, foliageMat, nearDist: 60, midDist: 115, farDist: 290 });
    forest.setFraction(Math.min(1, 0.55 + quality.vegetation * 0.45));
    scene.add(forest);

    // ── Sotobosque ───────────────────────────────────────────────
    const [fern, rocks, log, stump] = await modelsP;
    onProgress?.(0.75, 'Sotobosque');
    const r2 = mulberry32(5);
    const ferns = [];
    const fernMax = isMobile() ? 2000 : 6000;
    for (let i = 0; ferns.length < fernMax && i < fernMax * 6; i++) {
      const x = -190 + r2() * 380, z = -190 + r2() * 380;
      const pd = pathDist(x, z);
      if (pd < 1.6) continue;
      const nearPath = pd < 9 ? 1 : 0.25;
      const d = dens(x * 0.03 + 4, z * 0.03) * 0.5 + 0.5;
      if (r2() > nearPath * d * 1.3) continue;
      ferns.push({ pos: new THREE.Vector3(x, height(x, z) - 0.05, z), rot: r2() * 6.28, scale: 0.7 + r2() * 0.9, mesh: Math.floor(r2() * 4) });
    }
    const fernGroup = fern ? instanceGltf(fern, ferns, { cast: false, chunk: 30, maxDist: 70 }) : new THREE.Group();
    fernGroup.traverse((o) => {
      if (o.isMesh) {
        o.material.alphaTest = 0.5; o.material.transparent = false; o.material.side = THREE.DoubleSide;
      }
    });
    scene.add(fernGroup);

    const rockItems = [];
    for (let i = 0; rockItems.length < 70 && i < 3000; i++) {
      const x = -200 + r2() * 400, z = -200 + r2() * 400;
      if (pathDist(x, z) < 2.4) continue;
      const s = 0.6 + Math.pow(r2(), 2) * 3.2;
      rockItems.push({ pos: new THREE.Vector3(x, height(x, z) - 0.15 * s, z), rot: r2() * 6.28, scale: s, tilt: [(r2() - 0.5) * 0.3, (r2() - 0.5) * 0.3], mesh: Math.floor(r2() * 6) });
    }
    const rockGroup = rocks ? instanceGltf(rocks, rockItems, { chunk: 50, maxDist: 160 }) : new THREE.Group();
    scene.add(rockGroup);

    const logItems = [], stumpItems = [];
    for (let i = 0; logItems.length < 6 && i < 500; i++) {
      const x = -150 + r2() * 300, z = -150 + r2() * 300;
      const pd = pathDist(x, z);
      if (pd < 3 || pd > 25) continue;
      logItems.push({ pos: new THREE.Vector3(x, height(x, z) - 0.1, z), rot: r2() * 6.28, scale: 0.9 + r2() * 0.4 });
    }
    for (let i = 0; stumpItems.length < 10 && i < 500; i++) {
      const x = -160 + r2() * 320, z = -160 + r2() * 320;
      if (pathDist(x, z) < 2.5) continue;
      stumpItems.push({ pos: new THREE.Vector3(x, height(x, z) - 0.05, z), rot: r2() * 6.28, scale: 0.8 + r2() * 0.5 });
    }
    const propGroups = [];
    if (log) propGroups.push(instanceGltf(log, logItems, { chunk: 80, maxDist: 140 }));
    if (stump) propGroups.push(instanceGltf(stump, stumpItems, { chunk: 80, maxDist: 120 }));
    for (const g of propGroups) scene.add(g);

    let fernFraction = 1;
    // hierba en el claro y bordes del sendero
    const grass = createGrass({
      height, slopeAt: () => 0, maxCount: isMobile() ? 8000 : 30000, sunDir, sunColor,
      region: [clearing.x - 45, clearing.y - 45, clearing.x + 45, clearing.y + 45],
      accept: (x, y, z) => Math.hypot(x - clearing.x, z - clearing.y) < 26 + 8 * dens(x * 0.1, z * 0.1) && pathDist(x, z) > 1.2,
      colors: { dry: new THREE.Color(0.42, 0.45, 0.22), green: new THREE.Color(0.2, 0.34, 0.1), lush: new THREE.Color(0.12, 0.26, 0.07) },
    });
    scene.add(grass);

    await done;
    onProgress?.(0.95, 'Compilando');
    forest.update(camera.position, true);

    // ── Vistas ────────────────────────────────────────────────────
    const onTrail = (t, up = 1.6) => {
      const p = curve.getPointAt(t);
      return [p.x, height(p.x, p.z) + up, p.z];
    };
    const ahead = (t, dt, up = 1.5) => onTrail(Math.min(0.999, t + dt), up);
    const c = [clearing.x, height(clearing.x, clearing.y), clearing.y];
    const sp = curve.getPointAt(0.36), sp2 = curve.getPointAt(0.37);

    const view = {
      orbitTarget: [c[0], c[1] + 3, c[2]],
      orbitPosition: [c[0] - 45, c[1] + 22, c[2] - 38],
      spawn: { position: [sp.x, 0, sp.z], yaw: Math.atan2(-(sp2.x - sp.x), -(sp2.z - sp.z)), pitch: 0.05 },
    };

    const shots = [
      { from: onTrail(0.34, 1.5), to: onTrail(0.385, 1.6), lookFrom: ahead(0.34, 0.06, 2.5), look: ahead(0.385, 0.06, 3), duration: 14, fov: 55 },
      { from: [c[0] - 26, c[1] + 2.2, c[2] - 14], to: [c[0] - 18, c[1] + 2.6, c[2] + 22], look: [c[0] + 40, c[1] + 6, c[2] + 6], duration: 13, fov: 50 },
      { from: onTrail(0.47, 0.5), to: onTrail(0.49, 0.7), lookFrom: [c[0] + 4, c[1] + 0.5, c[2] + 6], look: [c[0] + 18, c[1] + 1.5, c[2] + 10], duration: 12, fov: 42 },
      { from: [c[0], c[1] + 3, c[2]], to: [c[0] - 16, c[1] + 46, c[2] - 12], lookFrom: [c[0] + 30, c[1] + 8, c[2] + 6], look: [c[0] + 220, c[1] + 15, c[2] + 60], duration: 15, fov: 55 },
      { from: onTrail(0.6, 1.6), to: onTrail(0.64, 1.6), lookFrom: onTrail(0.55, 2.5), look: onTrail(0.59, 2.5), duration: 13, fov: 55 },
    ];

    const fogAmbient = new THREE.Color(0.12, 0.125, 0.14);
    const volumetric = {
      sunDir, sunColor: sunColor.clone().multiplyScalar(9.0), ambient: fogAmbient,
      density: 0.02, falloff: 0.02, base: -6, maxDist: 110, g: 0.7, tailLit: 0.3, noise: 0.55,
    };
    const atmosphere = {
      fallbackOnly: true, color: new THREE.Color(0.45, 0.5, 0.58), sunColor: new THREE.Color(1.3, 0.85, 0.55),
      sunDir, density: 0.0045, falloff: 0.02, base: -6, sunPower: 12, skyCube: sky.skyCube,
    };

    return {
      scene, sun, sunDir, shadowRange: 85, waterLevel: null,
      exposure: 1.05, bloom: 0.35, atmosphere, volumetric,
      bounds: [BOUNDS[0] + 15, BOUNDS[1] + 15, BOUNDS[2] - 15, BOUNDS[3] - 15],
      heightAt: height, walkSpeed: 1,
      view, shots,
      timeOfDay: { min: -12, max: 60, value: SUN_ELEV, az: SUN_AZ, side: 'am', maxElev: 55 },
      autoEV: 0,
      setSunElevation(deg, regenerate = true, az = SUN_AZ) {
        const c = celestial(SUN_ELEV, deg, az);
        sunDir.copy(c.dir);
        const env = sky.setSun(sunDirection(deg, az), regenerate);
        if (regenerate) scene.environment = env;
        sun.color.copy(sunColor).multiply(c.color);
        sun.intensity = 4.2 * c.intensity;
        const dim = 1 - 0.93 * c.night;
        folUniforms.uSunDirW.value.copy(sunDir);
        folUniforms.uSunCol.value.copy(sunColor).multiply(c.color).multiplyScalar(1.4 * c.intensity);
        grass.userData.uniforms.uSunDirW.value.copy(sunDir);
        grass.userData.uniforms.uSunCol.value.copy(sunColor).multiply(c.color).multiplyScalar(c.intensity);
        volumetric.sunColor.copy(sunColor).multiply(c.color).multiplyScalar(9.0 * c.intensity);
        volumetric.ambient.setRGB(0.12, 0.125, 0.14).multiplyScalar(dim);
        atmosphere.sunColor.setRGB(1.3, 0.85, 0.55).multiply(c.color).multiplyScalar(Math.min(1, c.intensity));
        stars.setNight(c.night);
        this.autoEV = c.ev;
      },
      update(dt, t, cam) {
        sky.update(t);
        stars.material.uniforms.uTime.value = t;
        folUniforms.uTime.value = t;
        grass.userData.uniforms.uTime.value = t;
        forest.update(cam.position);
        cullGroup(fernGroup, cam.position, fernFraction);
        cullGroup(rockGroup, cam.position);
        for (const g of propGroups) cullGroup(g, cam.position);
      },
      applyQuality(q) {
        sun.shadow.mapSize.setScalar(q.shadowSize);
        sun.shadow.radius = q.shadowRadius;
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
        forest.setFraction(Math.min(1, 0.55 + q.vegetation * 0.45));
        forest.nearDist = 30 + 35 * q.vegetation;
        grass.count = Math.floor(grass.userData.maxCount * q.vegetation);
        fernFraction = Math.max(0.3, q.vegetation);
      },
      dispose() { sky.dispose(); },
    };
  },
};
