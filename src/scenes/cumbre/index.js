import * as THREE from 'three';
import { loadPBRSets } from '../../core/textures.js';
import { PlanarReflection } from '../../core/reflector.js';
import { mulberry32, createNoise2D } from '../../core/noise.js';
import { isMobile } from '../../core/quality.js';
import { createFirVariants, createFoliageMaterial, Forest } from '../bosque/trees.js';
import { createMountains, buildTerrain, createSnowMaterial } from './terrain.js';
import { createNightSky, createAurora } from './aurora.js';
import { createIceMaterial, createCabin } from './lake.js';

const BOUNDS = [-1800, -1800, 1800, 1800];
const FAR = [-12000, -12000, 12000, 12000];
const TEX = import.meta.env.BASE_URL + 'assets/textures/';
const tick = () => new Promise((r) => setTimeout(r, 0));

/** Abetos con nieve: el follaje se blanquea en las puntas y en las ramas altas. */
function snowyFoliage(mat) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float snowy = smoothstep(0.35, 0.8, vTip + 0.35 * fract(sin(dot(floor(vFWPos.xz * 3.0), vec2(12.9898, 78.233))) * 43758.5453));
      float farF = smoothstep(120.0, 700.0, distance(vFWPos, cameraPosition));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.86, 0.95), snowy * mix(0.7, 0.25, farF)) * mix(1.0, 0.55, farF);`);
  };
  mat.customProgramCacheKey = () => 'fir-foliage-nieve';
  return mat;
}

/**
 * Cumbre nevada bajo la aurora boreal: mirador en una arista, valle glaciar con un lago helado que
 * refleja la aurora, abetos nevados, un refugio con luz cálida y una cordillera al norte.
 */
export default {
  async create({ renderer, onProgress, quality, camera }) {
    const manager = new THREE.LoadingManager();
    const done = new Promise((res) => { manager.onLoad = res; manager.onError = (u) => console.warn('No se pudo cargar', u); });
    manager.onProgress = (_u, l, t) => onProgress?.(0.1 + 0.5 * (l / t), 'Texturas');
    const tl = new THREE.TextureLoader(manager);
    const twig = tl.load(TEX + 'fir_tree_01/twig.webp');
    twig.colorSpace = THREE.SRGBColorSpace; twig.anisotropy = 4;
    const bark = { diff: tl.load(TEX + 'fir_tree_01/bark_diff.webp'), nor: tl.load(TEX + 'fir_tree_01/bark_nor.webp'), arm: tl.load(TEX + 'fir_tree_01/bark_arm.webp') };
    bark.diff.colorSpace = THREE.SRGBColorSpace;
    for (const t of Object.values(bark)) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    const { snow, rock, wood } = await loadPBRSets({ snow: 'snow_02', rock: 'dark_rock_02', wood: 'wood_floor' }, manager, renderer);
    for (const t of Object.values(wood)) t.repeat.set(2, 1.5);

    const scene = new THREE.Scene();
    const mobile = isMobile();
    const { height, LAKE, RIDGE, lakeDist } = createMountains(8);

    // ── Cielo y aurora ───────────────────────────────────────────
    onProgress?.(0.62, 'Aurora');
    const auroraDir = new THREE.Vector3(0.1, 0.35, -1).normalize();
    const sky = createNightSky({ glowDir: auroraDir });
    scene.add(sky);
    const aurora = createAurora({ curtains: 3, center: new THREE.Vector3(0, 0, -7000) });
    scene.add(aurora);

    // entorno: el cielo y la aurora vistos desde el valle (la nieve se tiñe de verde)
    const envScene = new THREE.Scene();
    const envSky = sky.clone(); envSky.onBeforeRender = () => {}; envSky.scale.setScalar(100);
    envScene.add(envSky);
    const envAurora = new THREE.Group();
    for (const c of aurora.children) envAurora.add(new THREE.Mesh(c.geometry, aurora.userData.material));
    envScene.add(envAurora);
    const pmrem = new THREE.PMREMGenerator(renderer);
    aurora.userData.uniforms.uIntensity.value = 0.15; // en el entorno, la aurora solo tiñe
    const envRT = pmrem.fromScene(envScene, 0.04, 1, 40000);
    aurora.userData.uniforms.uIntensity.value = 1;
    pmrem.dispose();
    scene.environment = envRT.texture;
    scene.environmentIntensity = 1.0;

    // luz principal: el resplandor de la aurora (verde, baja, del norte) con sombras suaves
    const auroraLight = new THREE.DirectionalLight(new THREE.Color(0.45, 1.0, 0.75), 0.09);
    auroraLight.castShadow = true;
    auroraLight.shadow.mapSize.setScalar(quality.shadowSize);
    auroraLight.shadow.bias = -0.0005;
    auroraLight.shadow.normalBias = 0.6;
    auroraLight.shadow.radius = quality.shadowRadius + 3;
    scene.add(auroraLight, auroraLight.target);
    // luz de las estrellas: azulada, cenital, sin sombras
    const starLight = new THREE.HemisphereLight(new THREE.Color(0.2, 0.28, 0.6), new THREE.Color(0.04, 0.05, 0.09), 0.26);
    scene.add(starLight);

    // ── Terreno ──────────────────────────────────────────────────
    onProgress?.(0.66, 'Montañas');
    await tick();
    const snowMat = createSnowMaterial({ snow, rock }, { glintDir: auroraDir });
    const near = new THREE.Mesh(buildTerrain(height, BOUNDS, mobile ? 380 : 760), snowMat);
    near.receiveShadow = true; near.castShadow = true;
    scene.add(near);
    await tick();
    const far = new THREE.Mesh(buildTerrain(height, FAR, mobile ? 180 : 300, [BOUNDS[0] + 40, BOUNDS[1] + 40, BOUNDS[2] - 40, BOUNDS[3] - 40]), snowMat);
    far.receiveShadow = true;
    scene.add(far);

    // ── Lago helado con reflejo ──────────────────────────────────
    const reflection = new PlanarReflection({ level: 0, scale: quality.reflection });
    const ice = new THREE.Mesh(new THREE.PlaneGeometry(LAKE.r * 3.2, LAKE.r * 2.4).rotateX(-Math.PI / 2), createIceMaterial(reflection, { snow, lakeDist }));
    ice.receiveShadow = true;
    scene.add(ice);
    reflection.attach(ice, [ice]);

    // ── Abetos nevados en el valle (hasta el límite del bosque) ──
    onProgress?.(0.75, 'Árboles');
    await tick();
    const rand = mulberry32(5);
    const dens = createNoise2D(3);
    const placements = [];
    for (let guard = 0; placements.length < (mobile ? 1500 : 4200) && guard < 120000; guard++) {
      const x = -1700 + rand() * 3400, z = -1500 + rand() * 2600;
      const h = height(x, z);
      if (h < 1 || h > 230 + 60 * dens(x * 0.003, z * 0.003) || lakeDist(x, z) < 1.15) continue;
      if (dens(x * 0.006, z * 0.006) < -0.15 + rand() * 0.3) continue;
      const e = 2, sl = Math.hypot(height(x + e, z) - height(x - e, z), height(x, z + e) - height(x, z - e)) / (2 * e);
      if (sl > 0.6) continue;
      const shade = 0.45 + rand() * 0.3;
      placements.push({ pos: new THREE.Vector3(x, h - 0.3, z), rot: rand() * 6.28, scale: 0.32 + rand() * 0.38, stretch: 0.9 + rand() * 0.3, variant: Math.floor(rand() * 3), tint: [shade, shade * 1.02, shade * 1.05] });
    }
    const folUniforms = { uTime: { value: 0 }, uSunDirW: { value: auroraDir }, uSunCol: { value: new THREE.Color(0.05, 0.2, 0.1) } };
    const foliageMat = snowyFoliage(createFoliageMaterial(twig, folUniforms));
    const trunkMat = new THREE.MeshStandardMaterial({ map: bark.diff, normalMap: bark.nor, roughnessMap: bark.arm, color: 0x8a7f78 });
    const forest = new Forest({ variants: createFirVariants(3, 41), placements, trunkMat, foliageMat, nearDist: 70, midDist: 220, farDist: 1600 });
    forest.setFraction(Math.min(1, 0.5 + quality.vegetation * 0.5));
    scene.add(forest);

    // ── Refugio junto al lago ────────────────────────────────────
    const CABIN = { x: 330, z: 150 };
    const cabin = createCabin({ wood, snowMat });
    cabin.position.set(CABIN.x, height(CABIN.x, CABIN.z) - 0.2, CABIN.z);
    cabin.rotation.y = Math.atan2(LAKE.x - CABIN.x, LAKE.z - CABIN.z);
    scene.add(cabin);

    await done;
    onProgress?.(0.95, 'Compilando');
    forest.update(camera.position, true);

    // ── Vistas y planos ──────────────────────────────────────────
    // cima del mirador: el punto más alto de la arista cerca del eje
    let top = { x: 0, z: RIDGE.z, y: -1 };
    for (let x = -500; x <= 500; x += 10) for (let z = RIDGE.z - 300; z <= RIDGE.z + 300; z += 10) {
      const y = height(x, z);
      if (y > top.y) top = { x, z, y };
    }
    const at = (x, z, dy) => [x, height(x, z) + dy, z];
    const view = {
      orbitTarget: [LAKE.x, 40, LAKE.z],
      orbitPosition: [top.x + 200, top.y + 120, top.z + 300],
      spawn: { position: [CABIN.x - 40, 0, CABIN.z - 60], yaw: Math.PI * 0.85, pitch: 0.15 },
    };
    const shots = [
      // 0 · desde la cima: valle, lago y cordillera bajo la aurora
      { from: at(top.x - 12, top.z + 6, 1.8), to: at(top.x + 6, top.z - 4, 1.8), lookFrom: [-300, 1300, -4000], look: [500, 1700, -5000], duration: 15, fov: 64 },
      // 1 · orilla del lago: la aurora reflejada en el hielo, el refugio a un lado
      { from: [CABIN.x - 120, 3, CABIN.z - 40], to: [CABIN.x - 160, 2.5, CABIN.z - 110], lookFrom: [-200, 170, -900], look: [-400, 330, -1600], duration: 14, fov: 60 },
      // 2 · vuelo a lo largo de la arista
      { from: [-900, top.y + 160, RIDGE.z + 250], to: [400, top.y + 120, RIDGE.z + 150], lookFrom: [0, 1700, -4000], look: [800, 1900, -4500], duration: 15, fov: 55 },
      // 3 · entre abetos nevados mirando al cielo
      { from: at(-520, -380, 1.6), to: at(-500, -360, 1.8), lookFrom: [-450, 500, -1300], look: [-300, 1400, -2400], duration: 12, fov: 70 },
      // 4 · el refugio y el lago, la aurora encima
      { from: [CABIN.x + 60, 14, CABIN.z + 70], to: [CABIN.x + 30, 8, CABIN.z + 45], lookFrom: [CABIN.x, 5, CABIN.z], look: [LAKE.x - 100, 480, LAKE.z - 1200], duration: 14, fov: 58 },
    ];

    const atmosphere = {
      color: new THREE.Color(0.005, 0.008, 0.02), sunColor: new THREE.Color(0.006, 0.02, 0.016),
      sunDir: auroraDir, density: 0.00012, falloff: 0.003, base: 0, sunPower: 3,
    };

    return {
      scene, sun: auroraLight, sunDir: auroraDir, shadowRange: 160, cameraFar: 32000,
      exposure: 2.6, bloom: 0.5, atmosphere,
      ao: { aoRadius: 3, intensity: 1.6 },
      bounds: [BOUNDS[0] + 40, BOUNDS[1] + 40, BOUNDS[2] - 40, BOUNDS[3] - 40],
      heightAt: (x, z) => Math.max(height(x, z), 0), walkSpeed: 1.2,
      view, shots,
      update(dt, t, cam) {
        sky.userData.uniforms.uTime.value = t;
        aurora.userData.uniforms.uTime.value = t;
        folUniforms.uTime.value = t * 0.5;
        forest.update(cam.position);
        reflection.request();
      },
      applyQuality(q) {
        auroraLight.shadow.mapSize.setScalar(q.shadowSize);
        auroraLight.shadow.radius = q.shadowRadius + 3;
        if (auroraLight.shadow.map) { auroraLight.shadow.map.dispose(); auroraLight.shadow.map = null; }
        reflection.scale = q.reflection;
        reflection.enabled = q.reflection > 0;
        forest.setFraction(Math.min(1, 0.5 + q.vegetation * 0.5));
      },
      resize(w, h) { reflection.setSize(w, h); },
      dispose() { reflection.dispose(); envRT.dispose(); ice.material.userData.shore.dispose(); },
    };
  },
};
