import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { loadPBR } from '../../core/textures.js';
import { createSky, sunDirection, celestial, createStars } from '../../core/sky.js';
import { createFirVariants, createFoliageMaterial } from '../bosque/trees.js';

const MODELS = import.meta.env.BASE_URL + 'assets/models/';
const TEX = import.meta.env.BASE_URL + 'assets/textures/';

// Planta (metros): salón x∈[-8,8], z∈[-5,5]; ventanal en z=5; patio hasta z=14.
const ROOM = { x0: -8, x1: 8, z0: -5, z1: 5, h: 3.4, slab: 0.35, wall: 0.3, patioZ: 14, patioH: 3.2 };

/** Proyección plana en coordenadas de mundo según la normal de cada cara (texturas continuas entre piezas). */
function worldUV(geo, scale) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    const [u, v] = ax > 0.5 ? [p.getZ(i), p.getY(i)] : ay > 0.5 ? [p.getX(i), p.getZ(i)] : [p.getX(i), p.getY(i)];
    uv.setXY(i, u / scale, v / scale);
  }
  uv.needsUpdate = true;
  return geo;
}

/** Caja entre dos esquinas con UV en metros. */
function block(x0, y0, z0, x1, y1, z1, scale = 2) {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return worldUV(g, scale);
}

function merge(geos) {
  // fusión simple de geometrías indexadas con los mismos atributos
  let vOff = 0;
  const pos = [], nrm = [], uv = [], idx = [];
  for (const g of geos) {
    pos.push(...g.attributes.position.array); nrm.push(...g.attributes.normal.array); uv.push(...g.attributes.uv.array);
    for (const i of g.index.array) idx.push(i + vOff);
    vOff += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  out.computeBoundingSphere();
  return out;
}

/** Piezas de un glTF listas para colocar (centradas en planta, apoyadas en y=0, opcionalmente a una altura dada). */
function prepModel(root, { fitHeight = null } = {}) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const c = box.getCenter(new THREE.Vector3());
  const k = fitHeight ? fitHeight / (box.max.y - box.min.y) : 1;
  const g = new THREE.Group();
  const inner = new THREE.Group();
  inner.add(root);
  root.position.set(-c.x, -box.min.y, -c.z);
  inner.scale.setScalar(k);
  g.add(inner);
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    const m = o.material;
    if (m.transparent && m.map) { m.alphaTest = 0.5; m.transparent = false; m.side = THREE.DoubleSide; }
  });
  return g;
}

function place(proto, x, y, z, rot = 0) {
  const o = proto.clone(true);
  o.position.set(x, y, z);
  o.rotation.y = rot;
  return o;
}

/** Alfombra de lana generada por código. */
function rugTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 512;
  const g = cv.getContext('2d');
  g.fillStyle = '#c9c0b0'; g.fillRect(0, 0, 512, 512);
  const img = g.getImageData(0, 0, 512, 512);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 26;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  g.strokeStyle = 'rgba(70,60,50,.55)'; g.lineWidth = 10; g.strokeRect(26, 26, 460, 460);
  g.strokeStyle = 'rgba(70,60,50,.3)'; g.lineWidth = 3; g.strokeRect(48, 48, 416, 416);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export default {
  async create({ renderer, onProgress, quality }) {
    RectAreaLightUniformsLib.init();
    const manager = new THREE.LoadingManager();
    const done = new Promise((res) => { manager.onLoad = res; manager.onError = (u) => console.warn('No se pudo cargar', u); });
    manager.onProgress = (_u, l, t) => onProgress?.(0.1 + 0.6 * (l / t), 'Texturas y muebles');

    const tex = {
      wood: loadPBR('wood_floor', manager, renderer),
      concrete: loadPBR('concrete_wall_007', manager, renderer),
      oak: loadPBR('oak_veneer_01', manager, renderer),
      gravel: loadPBR('rocky_trail', manager, renderer),
    };
    const tl = new THREE.TextureLoader(manager);
    const twig = tl.load(TEX + 'fir_tree_01/twig.webp');
    twig.colorSpace = THREE.SRGBColorSpace; twig.anisotropy = 4;
    const bark = { diff: tl.load(TEX + 'fir_tree_01/bark_diff.webp'), nor: tl.load(TEX + 'fir_tree_01/bark_nor.webp'), arm: tl.load(TEX + 'fir_tree_01/bark_arm.webp') };
    bark.diff.colorSpace = THREE.SRGBColorSpace;
    for (const t of Object.values(bark)) t.wrapS = t.wrapT = THREE.RepeatWrapping;

    const gl = new GLTFLoader(manager);
    const loadModel = (name) => new Promise((res) => gl.load(`${MODELS}${name}/${name}.gltf`, (g) => res(g.scene), undefined, () => res(null)));
    const names = ['sofa_02', 'modern_arm_chair_01', 'coffee_table_round_01', 'potted_plant_02', 'potted_plant_04', 'steel_frame_shelves_01', 'modern_ceiling_lamp_01', 'wooden_table_02', 'Ottoman_01'];
    const modelsP = Promise.all(names.map(loadModel));

    const scene = new THREE.Scene();

    // ── Cielo y sol ──────────────────────────────────────────────
    onProgress?.(0.04, 'Cielo');
    const SUN_ELEV = 30, SUN_AZ = 48; // la luz entra desde el patio (+Z) algo de lado
    const sunDir = sunDirection(SUN_ELEV, SUN_AZ);
    const sunColor = new THREE.Color(1.0, 0.86, 0.72);
    const sky = createSky(renderer, sunDir, { turbidity: 4, rayleigh: 1.2, mieCoefficient: 0.003, cloudCoverage: 0.25 });
    scene.add(sky.sky);
    const stars = createStars();
    scene.add(stars);
    scene.environmentIntensity = 1;

    const sun = new THREE.DirectionalLight(sunColor, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(quality.shadowSize);
    sun.shadow.bias = -0.0002;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = quality.shadowRadius;
    scene.add(sun, sun.target);

    // luz de cielo que entra por el ventanal y el lucernario (sin sombras, barata)
    const skyCol = new THREE.Color(0.72, 0.82, 1.0);
    const glazingLight = new THREE.RectAreaLight(skyCol, 0.5, 16, ROOM.h);
    glazingLight.position.set(0, ROOM.h / 2, ROOM.z1 - 0.05);
    glazingLight.lookAt(0, ROOM.h / 2, 0);
    const skylightLight = new THREE.RectAreaLight(skyCol, 1.2, 1.0, 8);
    skylightLight.position.set(4.9, ROOM.h - 0.02, -0.2);
    skylightLight.lookAt(4.9, 0, -0.2);
    const bounce = new THREE.HemisphereLight(new THREE.Color(0.5, 0.55, 0.62), new THREE.Color(0.45, 0.34, 0.24), 0.04);
    scene.add(glazingLight, skylightLight, bounce);

    // lámparas para la noche
    const lampColor = new THREE.Color(1.0, 0.72, 0.45);
    const lamps = [new THREE.PointLight(lampColor, 0, 9, 2), new THREE.PointLight(lampColor, 0, 9, 2), new THREE.PointLight(lampColor, 0, 10, 2)];
    lamps[0].position.set(-5.4, 2.25, 1.4);
    lamps[1].position.set(-4.6, 2.25, 1.4);
    lamps[2].position.set(1.2, 3.1, 1.6);
    scene.add(...lamps);

    // ── Arquitectura ─────────────────────────────────────────────
    onProgress?.(0.06, 'Arquitectura');
    const { x0, x1, z0, z1, h, slab, wall, patioZ, patioH } = ROOM;
    const concreteMat = new THREE.MeshStandardMaterial({
      map: tex.concrete.diff, normalMap: tex.concrete.nor, roughnessMap: tex.concrete.arm, aoMap: tex.concrete.arm,
      color: new THREE.Color(0.98, 0.93, 0.86), roughness: 1, metalness: 0,
    });
    const woodMat = new THREE.MeshStandardMaterial({
      map: tex.wood.diff, normalMap: tex.wood.nor, roughnessMap: tex.wood.arm, aoMap: tex.wood.arm, roughness: 0.8, metalness: 0, envMapIntensity: 0.6,
    });
    const oakMat = new THREE.MeshStandardMaterial({
      map: tex.oak.diff, normalMap: tex.oak.nor, roughnessMap: tex.oak.arm, roughness: 0.8, metalness: 0,
    });
    const gravelMat = new THREE.MeshStandardMaterial({
      map: tex.gravel.diff, normalMap: tex.gravel.nor, roughnessMap: tex.gravel.arm, aoMap: tex.gravel.arm, roughness: 1, metalness: 0,
      color: new THREE.Color(0.85, 0.84, 0.82),
    });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.35, metalness: 0.85 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.06, depthWrite: false, envMapIntensity: 0.5,
      specularIntensity: 1, ior: 1.5,
    });

    const sl = (geos, mat, { cast = true } = {}) => {
      const m = new THREE.Mesh(merge(geos), mat);
      m.castShadow = cast; m.receiveShadow = true;
      scene.add(m);
      return m;
    };
    const cs = 3.2; // metros por repetición de la textura de hormigón
    const concrete = [
      // muro norte con ranura alta (clerestorio)
      block(x0 - wall, 0, z0 - wall, x1 + wall, 2.75, z0, cs),
      block(x0 - wall, 3.1, z0 - wall, x1 + wall, h, z0, cs),
      block(x0 - wall, 2.75, z0 - wall, -6, 3.1, z0, cs),
      block(6, 2.75, z0 - wall, x1 + wall, 3.1, z0, cs),
      // muro oeste con ventana vertical de suelo a techo
      block(x0 - wall, 0, z0, x0, h, -1.25, cs),
      block(x0 - wall, 0, -0.45, x0, h, z1, cs),
      // muro este
      block(x1, 0, z0, x1 + wall, h, z1, cs),
      // forjado con lucernario lineal y alero sobre el patio
      block(x0 - wall, h, z0 - wall, 4.4, h + slab, z1 + 1.6, cs),
      block(5.4, h, z0 - wall, x1 + wall, h + slab, z1 + 1.6, cs),
      block(4.4, h, z0 - wall, 5.4, h + slab, -4.2, cs),
      block(4.4, h, 3.8, 5.4, h + slab, z1 + 1.6, cs),
      // isla de cocina y banco del patio
      block(-6.6, 0, -3.7, -3.4, 0.9, -2.7, cs),
    ];
    sl(concrete, concreteMat);
    // patio: iluminado por el cielo abierto (entorno exterior), no por la sonda interior
    const outdoor = [];
    const patioConcrete = concreteMat.clone();
    outdoor.push(sl([
      block(x0 - wall, -0.1, z1, x0, patioH, patioZ + wall, cs),
      block(x1, -0.1, z1, x1 + wall, patioH, patioZ + wall, cs),
      block(x0 - wall, -0.1, patioZ, x1 + wall, patioH, patioZ + wall, cs),
      block(-6.5, -0.1, patioZ - 0.9, -1.5, 0.42, patioZ - 0.1, cs),
    ], patioConcrete).material);
    // suelo de madera interior y patio de grava
    sl([block(x0, -0.1, z0, x1, 0, z1 + 0.02, 1.6)], woodMat, { cast: false });
    sl([block(x0, -0.2, z1 + 0.02, x1, -0.08, patioZ, 2.2)], gravelMat, { cast: false });
    outdoor.push(gravelMat);
    // losas de paso en el patio
    const pavers = [];
    for (let i = 0; i < 6; i++) pavers.push(block(-1.4 + (i % 2) * 0.25, -0.08, 5.9 + i * 1.25, -0.2 + (i % 2) * 0.25, -0.04, 6.8 + i * 1.25, cs));
    outdoor.push(sl(pavers, patioConcrete, { cast: false }).material);
    // mueble bajo de roble y encimera
    sl([block(x1 - 0.55, 0, -3.6, x1, 0.6, 2.6, 0.9), block(-6.65, 0.9, -3.75, -3.35, 0.95, -2.65, 0.9)], oakMat);
    // ventanal: vidrio, montantes y marcos de acero
    const glass = new THREE.Mesh(block(x0, 0, z1 - 0.01, x1, h, z1 + 0.01), glassMat);
    glass.renderOrder = 2;
    const westGlass = new THREE.Mesh(block(x0 - 0.16, 0, -1.25, x0 - 0.14, h, -0.45), glassMat);
    const skyGlass = new THREE.Mesh(block(4.4, h + slab - 0.02, -4.2, 5.4, h + slab - 0.01, 3.8), glassMat);
    scene.add(glass, westGlass, skyGlass);
    const frames = [block(x0, 0, z1 - 0.04, x1, 0.06, z1 + 0.04), block(x0, h - 0.06, z1 - 0.04, x1, h, z1 + 0.04)];
    for (let i = 0; i <= 5; i++) { const x = x0 + i * (16 / 5); frames.push(block(x - 0.03, 0, z1 - 0.04, x + 0.03, h, z1 + 0.04)); }
    sl(frames, steelMat);

    // alfombra
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.6), new THREE.MeshStandardMaterial({ map: rugTexture(), roughness: 1 }));
    rug.rotation.x = -Math.PI / 2; rug.position.set(1.1, 0.006, 1.7); rug.receiveShadow = true;
    scene.add(rug);

    // ── Abeto del patio ──────────────────────────────────────────
    const folUniforms = { uTime: { value: 0 }, uSunDirW: { value: sunDir.clone() }, uSunCol: { value: sunColor.clone().multiplyScalar(1.4) } };
    const [fir] = createFirVariants(1, 33);
    const trunkMat = new THREE.MeshStandardMaterial({ map: bark.diff, normalMap: bark.nor, roughnessMap: bark.arm, color: new THREE.Color(0.8, 0.75, 0.7), roughness: 1 });
    const foliageMat = createFoliageMaterial(twig, folUniforms);
    outdoor.push(trunkMat, foliageMat);
    const treeM = new THREE.Matrix4().compose(new THREE.Vector3(3.2, -0.1, 10.4), new THREE.Quaternion(), new THREE.Vector3(0.32, 0.3, 0.32));
    for (const [g, mat] of [[fir.high.trunk, trunkMat], [fir.high.foliage, foliageMat]]) {
      const m = new THREE.InstancedMesh(g, mat, 1);
      m.setMatrixAt(0, treeM);
      m.setColorAt?.(0, new THREE.Color(1, 1, 1));
      m.castShadow = m.receiveShadow = true;
      scene.add(m);
    }

    // ── Muebles ──────────────────────────────────────────────────
    const models = await modelsP;
    onProgress?.(0.75, 'Muebles');
    const M = Object.fromEntries(names.map((n, i) => [n, models[i]]));
    const proto = {};
    for (const n of names) if (M[n]) proto[n] = prepModel(M[n], n === 'steel_frame_shelves_01' ? { fitHeight: 2.05 } : {});
    const add = (n, x, y, z, rot) => { if (proto[n]) scene.add(place(proto[n], x, y, z, rot)); };
    add('sofa_02', 1.1, 0, 0.75, 0);
    add('coffee_table_round_01', 1.1, 0, 2.15, 0);
    add('modern_arm_chair_01', -1.25, 0, 2.2, Math.PI / 2);
    add('Ottoman_01', 3.3, 0, 2.3, -Math.PI / 2);
    add('wooden_table_02', -5, 0, 1.4, Math.PI / 2);
    add('modern_arm_chair_01', -5.9, 0, 1.4, Math.PI / 2);
    add('modern_arm_chair_01', -4.1, 0, 1.4, -Math.PI / 2);
    add('steel_frame_shelves_01', 3.4, 0, -4.55, 0);
    add('potted_plant_02', 6.9, 0, 4.2, 0.4);
    add('potted_plant_02', -7.3, 0, 4.3, 1.3);
    add('potted_plant_02', -4.2, -0.08, 13.3, 2.1);
    add('potted_plant_04', -5, 0.8, 1.4, 0);
    add('potted_plant_04', 7.72, 0.6, -1.2, 0.8);
    add('modern_ceiling_lamp_01', -5.4, h - 0.95, 1.4, 0);
    add('modern_ceiling_lamp_01', -4.6, h - 0.95, 1.4, 0);

    await done;

    // ── Sonda de luz interior ────────────────────────────────────
    // El entorno del cielo no se ocluye: dentro de la casa iluminaría todo por igual. En su lugar
    // se captura el salón desde dentro (sol en el suelo, ventanal, techo) con una cámara cúbica y
    // se usa como entorno; cada captura parte de la anterior, así suma rebotes con el tiempo.
    const probeRT = new THREE.WebGLCubeRenderTarget(quality.shadowSize >= 2048 ? 128 : 64, { type: THREE.HalfFloatType });
    const probeCam = new THREE.CubeCamera(0.05, 60, probeRT);
    probeCam.position.set(0, 1.4, 0.5);
    const pmrem = new THREE.PMREMGenerator(renderer);
    let probeEnv = null;
    const setOutdoorEnv = (env) => { for (const m of outdoor) { m.envMap = env; m.needsUpdate = true; } };
    const bakeProbe = () => {
      setOutdoorEnv(sky.envMap);
      const vis = [glass.visible, westGlass.visible, skyGlass.visible];
      glass.visible = westGlass.visible = skyGlass.visible = false;
      probeCam.update(renderer, scene);
      [glass.visible, westGlass.visible, skyGlass.visible] = vis;
      const next = pmrem.fromCubemap(probeRT.texture);
      scene.environment = next.texture;
      probeEnv?.dispose();
      probeEnv = next;
    };
    scene.environment = null;
    bakeProbe(); // primer rebote: luz directa y cielo por las ventanas
    bakeProbe(); // segundo rebote
    onProgress?.(0.95, 'Compilando');

    // ── Vistas ───────────────────────────────────────────────────
    const view = { orbitTarget: [0, 1.2, 1], orbitPosition: [-6.5, 2.6, -3.8], spawn: { position: [-6, 0, -3.5], yaw: Math.atan2(-6, -7), pitch: -0.05 } };
    const shots = [
      { from: [-6.8, 1.5, -3.9], to: [-2.6, 1.5, -4.1], lookFrom: [1, 1.1, 4], look: [4, 1.2, 4], duration: 14, fov: 55 },
      { from: [-3.4, 0.35, -2.6], to: [-1.8, 0.42, -3.0], lookFrom: [1.5, 0.5, 4.5], look: [3.5, 0.7, 4.0], duration: 12, fov: 45 },
      { from: [-4, 1.6, 12.8], to: [0.5, 1.6, 12.8], lookFrom: [-1, 1.4, 0], look: [1.5, 1.4, -1], duration: 13, fov: 50 },
      { from: [1.8, 3.0, -3.6], to: [3.4, 2.4, -3.6], lookFrom: [5.6, 0.2, -1.6], look: [5.2, 0.4, 1.2], duration: 12, fov: 55 },
      { from: [-2.9, 1.25, 3.7], to: [-3.6, 1.2, 3.0], look: [-5, 0.85, 1.4], duration: 12, fov: 40 },
    ];

    const volumetric = {
      sunDir, sunColor: sunColor.clone().multiplyScalar(3.2), ambient: new THREE.Color(0, 0, 0),
      density: 0.012, falloff: 0.0, base: -2, maxDist: 26, g: 0.6, tailLit: 0.0, noise: 0.75,
    };
    const atmosphere = {
      fallbackOnly: true, color: new THREE.Color(0.5, 0.55, 0.62), sunColor: new THREE.Color(1.2, 1.0, 0.8),
      sunDir, density: 0.0012, falloff: 0.0, base: -2, sunPower: 16, skyCube: sky.skyCube,
    };

    const baseGlazing = glazingLight.intensity, baseSkylight = skylightLight.intensity, baseBounce = bounce.intensity;
    return {
      scene, sun, sunDir, shadowRange: 18, waterLevel: null,
      exposure: 1.1, bloom: 0.3, atmosphere: { ...atmosphere, enabled: false }, volumetric,
      ao: { aoRadius: 1.2, distanceFalloff: 0.6, intensity: 3.2 },
      bounds: [x0 + 0.4, z0 + 0.4, x1 - 0.4, patioZ - 0.4],
      heightAt: () => 0, walkSpeed: 0.6,
      view, shots,
      timeOfDay: { min: -12, max: 70, value: SUN_ELEV, az: SUN_AZ, side: 'pm', maxElev: 62 },
      autoEV: 0,
      setSunElevation(deg, regenerate = true, az = SUN_AZ) {
        const c = celestial(SUN_ELEV, deg, az);
        sunDir.copy(c.dir);
        sky.setSun(sunDirection(deg, az), regenerate);
        sun.color.copy(sunColor).multiply(c.color);
        sun.intensity = 9 * c.intensity;
        const day = 1 - c.night;
        // la luz de cielo sigue al sol: fuerte de día, casi nula de noche y algo cálida al atardecer
        const skyK = Math.max(0.03, Math.min(1, (deg + 4) / 16)) * (0.25 + 0.75 * day);
        glazingLight.intensity = baseGlazing * skyK;
        skylightLight.intensity = baseSkylight * skyK;
        bounce.intensity = baseBounce * Math.max(0.15, skyK);
        const lampsOn = THREE.MathUtils.clamp((6 - deg) / 10, 0, 1);
        lamps[0].intensity = lamps[1].intensity = 3.5 * lampsOn;
        lamps[2].intensity = 5 * lampsOn;
        folUniforms.uSunDirW.value.copy(sunDir);
        folUniforms.uSunCol.value.copy(sunColor).multiply(c.color).multiplyScalar(1.4 * c.intensity);
        volumetric.sunColor.copy(sunColor).multiply(c.color).multiplyScalar(3.2 * c.intensity);
        stars.setNight(c.night);
        this.autoEV = c.ev * 0.3; // de noche mandan las lámparas
        if (regenerate) bakeProbe();
      },
      update(dt, t) {
        sky.update(t);
        stars.material.uniforms.uTime.value = t;
        folUniforms.uTime.value = t;
      },
      applyQuality(q) {
        sun.shadow.mapSize.setScalar(q.shadowSize);
        sun.shadow.radius = q.shadowRadius;
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      },
      dispose() { sky.dispose(); probeRT.dispose(); probeEnv?.dispose(); pmrem.dispose(); },
    };
  },
};
