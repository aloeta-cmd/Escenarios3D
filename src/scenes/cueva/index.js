import * as THREE from 'three';
import { loadPBRSets } from '../../core/textures.js';
import { PlanarReflection } from '../../core/reflector.js';
import { isMobile } from '../../core/quality.js';
import { createCave, buildShell, buildFloor, buildOculusRim, createCaveRockMaterial, createPoolMaterial, createDust } from './cave.js';
import { crystalGeometry, createCrystalMaterial, placeCrystals, crystalMesh, CRYSTAL_COLORS } from './crystals.js';

const tick = () => new Promise((r) => setTimeout(r, 0));

/** Entorno de la gruta: roca cálida en penumbra con la mancha brillante del óculo. */
function createCaveEnv(renderer, sunDir) {
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, uniforms: { uSun: { value: sunDir } },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */`
      uniform vec3 uSun; varying vec3 vD;
      void main() {
        vec3 d = normalize(vD);
        vec3 c = mix(vec3(0.03, 0.022, 0.016), vec3(0.012, 0.01, 0.01), smoothstep(-0.3, 0.6, d.y));
        c += vec3(1.0, 0.92, 0.8) * 3.0 * smoothstep(0.996, 0.999, dot(d, uSun));
        c += vec3(0.03, 0.024, 0.016) * pow(max(dot(d, uSun), 0.0), 8.0);
        c += vec3(0.02, 0.016, 0.012) * smoothstep(0.0, -0.6, d.y); // suelo iluminado por el haz
        gl_FragColor = vec4(c, 1.0);
      }`,
  })));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(s, 0);
  pmrem.dispose();
  return rt;
}

/**
 * Gruta de cristales: una cámara subterránea atravesada por vigas de cristal lechoso de hasta 45 m,
 * racimos de amatista y cristal azul en paredes y suelo, un lago quieto que lo refleja todo y un
 * único haz de sol que entra por un óculo del techo, se hace visible en el polvo y enciende por
 * dentro los cristales que atraviesa.
 */
export default {
  async create({ renderer, onProgress, quality, camera }) {
    const manager = new THREE.LoadingManager();
    const done = new Promise((res) => { manager.onLoad = res; manager.onError = (u) => console.warn('No se pudo cargar', u); });
    manager.onProgress = (_u, l, t) => onProgress?.(0.1 + 0.5 * (l / t), 'Texturas');
    const { dark, ochre } = await loadPBRSets({ dark: 'dark_rock_02', ochre: 'rock_face' }, manager, renderer);

    const scene = new THREE.Scene();
    const mobile = isMobile();
    const cave = createCave(6);
    const { POOL, OCULUS, floorH } = cave;

    // ── Haz de sol por el óculo ──────────────────────────────────
    const SPOT = new THREE.Vector3(6, 0, 3); SPOT.y = floorH(SPOT.x, SPOT.z);
    const sunDir = new THREE.Vector3().subVectors(OCULUS, SPOT).normalize();
    const sunColor = new THREE.Color(1.0, 0.9, 0.74);
    const beam = { origin: OCULUS.clone(), dir: sunDir.clone().negate(), radius: 4.2, color: sunColor };
    const sun = new THREE.DirectionalLight(sunColor, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(quality.shadowSize);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.3;
    sun.shadow.radius = quality.shadowRadius;
    scene.add(sun, sun.target);
    // luz rebotada desde la mancha del suelo (cálida, sin sombra) y penumbra general
    const bounce = new THREE.PointLight(new THREE.Color(1.0, 0.82, 0.62), 80, 80, 2);
    bounce.position.copy(SPOT).add(new THREE.Vector3(0, 7, 0));
    scene.add(bounce);
    scene.add(new THREE.HemisphereLight(new THREE.Color(0.1, 0.09, 0.08), new THREE.Color(0.06, 0.045, 0.03), 0.3));

    const envRT = createCaveEnv(renderer, sunDir);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 1;
    scene.background = new THREE.Color(0.75, 0.86, 1.0).multiplyScalar(2.5); // cielo, solo visible por el óculo

    // ── Roca ─────────────────────────────────────────────────────
    onProgress?.(0.65, 'Gruta');
    await tick();
    const rockMat = createCaveRockMaterial({ dark, ochre }, { poolLevel: POOL.level });
    rockMat.shadowSide = THREE.DoubleSide;
    const shell = new THREE.Mesh(buildShell(cave, mobile ? 140 : 230), rockMat);
    shell.castShadow = true; shell.receiveShadow = true;
    const floor = new THREE.Mesh(buildFloor(cave, [170, 130], mobile ? 150 : 280), rockMat);
    floor.receiveShadow = true; floor.castShadow = true;
    const rim = new THREE.Mesh(buildOculusRim(cave), rockMat);
    rim.castShadow = true;
    scene.add(shell, floor, rim);

    // ── Lago ─────────────────────────────────────────────────────
    const reflection = new PlanarReflection({ level: POOL.level, scale: quality.reflection });
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(POOL.r * 3, POOL.r * 2.6).rotateX(-Math.PI / 2), createPoolMaterial(reflection));
    pool.position.set(POOL.x, POOL.level, POOL.z);
    pool.receiveShadow = true;
    scene.add(pool);
    reflection.attach(pool, [pool]);

    // ── Planos (antes de repartir cristales: se dejan libres sus trayectorias) ──
    const at = (x, z, dy) => new THREE.Vector3(x, floorH(x, z) + dy, z);
    const P = {
      beamFrom: at(-12, 22, 1.7), beamTo: at(-6, 17, 1.7),
      glideFrom: new THREE.Vector3(-52, 9, -18), glideTo: new THREE.Vector3(-14, 13, -26),
      poolFrom: new THREE.Vector3(POOL.x - 14, POOL.level + 1.1, POOL.z + 14), poolTo: new THREE.Vector3(POOL.x - 9, POOL.level + 0.9, POOL.z + 9),
      highFrom: new THREE.Vector3(-34, 19, 30), highTo: new THREE.Vector3(-26, 21, 24),
    };
    const lane = (a, b, r) => ({ p: a, d: new THREE.Vector3().subVectors(b, a).normalize(), r });
    const keepClear = [lane(P.beamFrom, P.beamTo, 4), lane(P.glideFrom, P.glideTo, 5), lane(P.poolFrom, P.poolTo, 4), lane(P.highFrom, P.highTo, 5)];

    // ── Cristales ────────────────────────────────────────────────
    onProgress?.(0.75, 'Cristales');
    await tick();
    const placed = placeCrystals(cave, beam, { beams: mobile ? 10 : 12, clusters: mobile ? 160 : 280, keepClear });
    const crystalMat = createCrystalMaterial({ beam });
    const beamsMesh = crystalMesh(placed.beams, crystalGeometry(0.05), crystalMat);
    const smallMesh = crystalMesh(placed.small, crystalGeometry(0.22), crystalMat, { castShadow: !mobile });
    scene.add(beamsMesh, smallMesh);

    // ── Polvo en el aire ─────────────────────────────────────────
    const dust = createDust(mobile ? 2500 : 6000, 36, beam);
    scene.add(dust);

    await done;
    onProgress?.(0.95, 'Compilando');

    // racimo de amatista para el primer plano macro
    const amethyst = new Set(CRYSTAL_COLORS.amethyst.map(String));
    let macro = null, best = Infinity;
    for (const c of placed.small) {
      if (!amethyst.has(String(c.color)) || c.dir.y < 0.5 || c.length < 1.2) continue;
      if (Math.abs(c.pos.y - floorH(c.pos.x, c.pos.z)) > 0.6) continue;
      const d = Math.hypot(c.pos.x - SPOT.x, c.pos.z - SPOT.z);
      if (d > 6 && d < best) { best = d; macro = c; }
    }
    const mFocus = macro ? macro.pos.clone().addScaledVector(macro.dir, macro.length * 0.6) : at(18, 20, 1);
    const mSide = new THREE.Vector3(SPOT.x - mFocus.x, 0, SPOT.z - mFocus.z).normalize(); // de espaldas al haz: contraluz
    const mCam = mFocus.clone().addScaledVector(mSide, -5).add(new THREE.Vector3(0, 0.4, 0));
    mCam.y = Math.max(mCam.y, floorH(mCam.x, mCam.z) + 0.6);

    const v = (p) => p.toArray();
    const view = {
      orbitTarget: v(SPOT.clone().add(new THREE.Vector3(0, 6, 0))),
      orbitPosition: [-30, 12, 34],
      spawn: { position: [P.beamFrom.x, 0, P.beamFrom.z], yaw: Math.atan2(-(SPOT.x - P.beamFrom.x), -(SPOT.z - P.beamFrom.z)), pitch: 0.2 },
    };
    const shots = [
      // 0 · el haz desde el suelo: sube la mirada de la mancha de luz al óculo
      { from: v(P.beamFrom), to: v(P.beamTo), lookFrom: v(SPOT.clone().add(new THREE.Vector3(0, 3, 0))), look: v(OCULUS.clone().lerp(SPOT, 0.3)), duration: 14, fov: 64 },
      // 1 · vuelo entre las vigas gigantes
      { from: v(P.glideFrom), to: v(P.glideTo), lookFrom: [0, 8, 6], look: [16, 12, 0], duration: 15, fov: 62 },
      // 2 · el lago: reflejo del haz y de los cristales
      { from: v(P.poolFrom), to: v(P.poolTo), lookFrom: v(SPOT.clone().add(new THREE.Vector3(0, 3, 0))), look: v(SPOT.clone().add(new THREE.Vector3(0, 7, 0))), duration: 14, fov: 58 },
      // 3 · racimo de amatista a contraluz
      { from: v(mCam), to: v(mCam.clone().lerp(mFocus, 0.35)), lookFrom: v(mFocus), look: v(mFocus.clone().add(new THREE.Vector3(0, 0.2, 0))), duration: 12, fov: 40 },
      // 4 · vista general desde una repisa alta
      { from: v(P.highFrom), to: v(P.highTo), lookFrom: v(SPOT.clone().add(new THREE.Vector3(0, 2, 0))), look: v(SPOT.clone().add(new THREE.Vector3(4, 5, -4))), duration: 15, fov: 66 },
    ];

    const volumetric = {
      sunDir, sunColor: sunColor.clone().multiplyScalar(5), ambient: new THREE.Color(0.006, 0.005, 0.004),
      density: 0.022, falloff: 0.0, base: 0, maxDist: 110, g: 0.6, tailLit: 0.0, noise: 0.35,
    };
    const atmosphere = {
      fallbackOnly: true, color: new THREE.Color(0.02, 0.016, 0.012), sunColor: sunColor.clone().multiplyScalar(0.2),
      sunDir, density: 0.012, falloff: 0.0001, base: 0, sunPower: 10,
    };

    return {
      scene, sun, sunDir, shadowRange: 105, cameraFar: 600,
      exposure: 2.6, bloom: 0.6, atmosphere, volumetric,
      ao: { aoRadius: 2, distanceFalloff: 1, intensity: 2 },
      bounds: [-50, -38, 50, 38],
      heightAt: (x, z) => Math.max(floorH(x, z), POOL.level - 0.4), walkSpeed: 0.8,
      view, shots,
      update(dt, t, cam) {
        dust.userData.uniforms.uTime.value = t;
        dust.userData.uniforms.uCam.value.copy(cam.position);
        pool.material.userData.uniforms.uTime.value = t;
        reflection.request();
      },
      applyQuality(q) {
        sun.shadow.mapSize.setScalar(q.shadowSize);
        sun.shadow.radius = q.shadowRadius;
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
        reflection.scale = q.reflection;
        reflection.enabled = q.reflection > 0;
      },
      resize(w, h) { reflection.setSize(w, h); },
      dispose() { reflection.dispose(); envRT.dispose(); },
    };
  },
};
