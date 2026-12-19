import * as THREE from 'three';
import { createNoise2D, fbm, smoothstep } from '../../core/noise.js';
import { addWorldVaryings } from '../../core/materials.js';

/**
 * Gruta de cristales (diseño propio): una cámara elipsoidal de ~150 × 110 m con el suelo casi plano,
 * un lago quieto en la parte baja y un óculo en el techo por el que entra un haz de sol.
 */
export function createCave(seed = 6) {
  const n1 = createNoise2D(seed), n2 = createNoise2D(seed + 1), n3 = createNoise2D(seed + 2);
  const C = new THREE.Vector3(0, 9, 0);
  const R = new THREE.Vector3(74, 31, 56);
  const POOL = { x: -26, z: 14, r: 20, level: -0.6 };
  const OCULUS = new THREE.Vector3(16, 0, -10); // y se calcula: el techo sobre ese punto
  const OC_R = 5.5;

  // ruido "3D" barato sobre la dirección (tres proyecciones 2D, sin costura)
  const n3d = (d, s) => (n1(d.x * s, d.y * s) + n2(d.y * s + 7, d.z * s) + n3(d.z * s, d.x * s + 3)) / 3;

  /** Radio relativo de la pared (multiplica a R) para una dirección unitaria desde C. */
  function wallScale(d) {
    return 1 + 0.16 * n3d(d, 1.6) + 0.07 * n3d(d, 4.5) + 0.025 * n3d(d, 12);
  }

  function floorH(x, z) {
    let h = 1.6 * fbm(n1, x * 0.03, z * 0.03, 4) + 0.5 * fbm(n2, x * 0.12, z * 0.12, 3);
    // rampas hacia las paredes
    const e = Math.hypot(x / R.x, z / R.z);
    h += 9 * (smoothstep(0.62, 1.0, e) ** 2);
    // cuenca del lago
    const pd = Math.hypot(x - POOL.x, (z - POOL.z) * 1.25) / (POOL.r * (1 + 0.18 * n3(x * 0.05, z * 0.05)));
    h = THREE.MathUtils.lerp(h, -3.2, smoothstep(1.15, 0.6, pd));
    return h;
  }

  /** Punto de la pared en la dirección d (unitaria) desde C. */
  const wallPoint = (d, out = new THREE.Vector3()) => {
    const s = wallScale(d);
    return out.set(C.x + d.x * R.x * s, C.y + d.y * R.y * s, C.z + d.z * R.z * s);
  };

  // altura del techo sobre el óculo
  {
    const d = new THREE.Vector3(OCULUS.x / R.x, 1, OCULUS.z / R.z).normalize();
    for (let i = 0; i < 20; i++) { // ajustar d para que su xz caiga sobre el óculo
      const p = wallPoint(d);
      d.x += (OCULUS.x - p.x) / R.x * 0.8; d.z += (OCULUS.z - p.z) / R.z * 0.8; d.normalize();
    }
    OCULUS.y = wallPoint(d).y;
  }

  /** Dentro del elipsoide (con margen m en metros). */
  function inside(p, m = 0) {
    const d = new THREE.Vector3().subVectors(p, C);
    const len = d.length() || 1;
    d.divideScalar(len);
    const s = wallScale(d);
    const rr = 1 / Math.sqrt((d.x / (R.x * s)) ** 2 + (d.y / (R.y * s)) ** 2 + (d.z / (R.z * s)) ** 2);
    return len < rr - m && p.y > floorH(p.x, p.z) + m * 0.3;
  }

  return { C, R, POOL, OCULUS, OC_R, floorH, wallScale, wallPoint, inside };
}

/** Bóveda y paredes: esfera deformada, con el interior hacia dentro y el óculo abierto. */
export function buildShell(cave, segs = 220) {
  const { floorH, wallPoint, OCULUS, OC_R } = cave;
  const g = new THREE.SphereGeometry(1, segs, Math.round(segs / 2));
  const p = g.attributes.position;
  const d = new THREE.Vector3(), w = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    d.set(p.getX(i), p.getY(i), p.getZ(i)).normalize();
    wallPoint(d, w);
    const f = floorH(w.x, w.z) - 2.5;
    if (w.y < f) w.y = f; // la pared baja se mete bajo el suelo
    p.setXYZ(i, w.x, w.y, w.z);
  }
  // quitar triángulos del óculo e invertir el orden (caras hacia dentro)
  const idx = g.index.array, out = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < idx.length; i += 3) {
    a.fromBufferAttribute(p, idx[i]); b.fromBufferAttribute(p, idx[i + 1]); c.fromBufferAttribute(p, idx[i + 2]);
    const cx = (a.x + b.x + c.x) / 3, cy = (a.y + b.y + c.y) / 3, cz = (a.z + b.z + c.z) / 3;
    const ang = Math.atan2(cz - OCULUS.z, cx - OCULUS.x);
    const rim = OC_R * (1 + 0.25 * Math.sin(ang * 3 + 1) + 0.12 * Math.sin(ang * 7));
    if (cy > OCULUS.y - 8 && Math.hypot(cx - OCULUS.x, cz - OCULUS.z) < rim) continue;
    out.push(idx[i], idx[i + 2], idx[i + 1]);
  }
  g.setIndex(out);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** Suelo de la gruta (rejilla regular para detalle). */
export function buildFloor(cave, size = [170, 130], seg = 260) {
  const g = new THREE.PlaneGeometry(size[0], size[1], seg, Math.round(seg * size[1] / size[0]));
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, cave.floorH(p.getX(i), p.getZ(i)));
  g.computeVertexNormals();
  return g;
}

/**
 * Roca de la gruta: mezcla triplanar de roca oscura y roca ocre, costras blancas de yeso
 * en las paredes, suelo húmedo (más brillante) cerca del lago y en las partes bajas.
 */
export function createCaveRockMaterial({ dark, ochre }, { poolLevel }) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  const uniforms = {
    aDiff: { value: dark.diff }, aNor: { value: dark.nor }, aArm: { value: dark.arm },
    bDiff: { value: ochre.diff }, bNor: { value: ochre.nor }, bArm: { value: ochre.arm },
    uPool: { value: poolLevel },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    addWorldVaryings(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D aDiff, aNor, aArm, bDiff, bNor, bArm; uniform float uPool;')
      .replace('#include <map_fragment>', /* glsl */`
        vec3 gN = normalize(vWNrm);
        vec3 tw = triWeights(gN);
        float mixB = smoothstep(0.35, 0.65, vfbm(vWPos.xz * 0.025 + vWPos.y * 0.03));
        vec3 cA = triSample(aDiff, vWPos, tw, 0.12).rgb * vec3(0.95, 0.9, 0.86);
        vec3 cB = triSample(bDiff, vWPos, tw, 0.07).rgb * vec3(0.85, 0.72, 0.6);
        vec3 armV = mix(triSample(aArm, vWPos, tw, 0.12).rgb, triSample(bArm, vWPos, tw, 0.07).rgb, mixB);
        vec3 tN = normalize(mix(triNormal(aNor, vWPos, gN, tw, 0.12, 1.4), triNormal(bNor, vWPos, gN, tw, 0.07, 1.2), mixB));
        vec3 albedo = mix(cA, cB, mixB);
        // costras de yeso blanco
        float crust = smoothstep(0.66, 0.74, vfbm(vec2(vWPos.x + vWPos.y, vWPos.z - vWPos.y) * 0.35)) * smoothstep(0.4, 0.7, vfbm(vWPos.xz * 0.04 + vWPos.y * 0.05));
        albedo = mix(albedo, vec3(0.62, 0.6, 0.56), crust * 0.6);
        // humedad: suelo bajo y orilla del lago
        float wet = (1.0 - smoothstep(uPool + 0.1, uPool + 1.6, vWPos.y)) * step(0.5, gN.y);
        wet = max(wet, smoothstep(0.55, 0.8, vfbm(vWPos.xz * 0.06)) * step(0.8, gN.y) * 0.6);
        albedo *= 1.0 - 0.45 * wet;
        diffuseColor.rgb *= albedo;
        float rough = mix(clamp(armV.g, 0.55, 1.0), 0.18, wet);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(normalize(mix(tN, gN, wet * 0.7)), 0.0)).xyz);')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= armV.r; reflectedLight.indirectSpecular *= armV.r;');
  };
  mat.customProgramCacheKey = () => 'roca-gruta';
  return mat;
}

/**
 * Lago quieto: agua casi negra y transparente con el reflejo planar (el haz, los cristales) y
 * ondas mínimas cuando cae una gota.
 */
export function createPoolMaterial(reflection) {
  const mat = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.04, metalness: 0 });
  const uniforms = { ...reflection.uniforms, uTime: { value: 0 } };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    addWorldVaryings(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uMirror; uniform mat4 uMirrorMatrix; uniform float uMirrorOn, uTime;')
      .replace('#include <emissivemap_fragment>', /* glsl */`#include <emissivemap_fragment>
        // gotas: anillos que se expanden en celdas aleatorias
        vec2 cell = floor(vWPos.xz / 7.0);
        float ph = fract(uTime * 0.18 + hash12(cell) * 7.0);
        vec2 cen = (cell + 0.2 + 0.6 * vec2(hash12(cell + 3.1), hash12(cell + 5.7))) * 7.0;
        float rd = length(vWPos.xz - cen);
        float ring = sin((rd - ph * 5.0) * 9.0) * exp(-abs(rd - ph * 5.0) * 2.0) * (1.0 - ph) * step(0.6, hash12(cell + 1.3));
        vec3 Vw = normalize(cameraPosition - vWPos);
        float fres = 0.02 + 0.98 * pow(1.0 - max(Vw.y, 0.0), 5.0);
        if (uMirrorOn > 0.5) {
          vec4 mc = uMirrorMatrix * vec4(vWPos, 1.0);
          vec2 muv = mc.xy / mc.w + vec2(ring) * 0.004;
          totalEmissiveRadiance += textureLod(uMirror, muv, 0.0).rgb * mix(0.25, 1.0, fres);
        }`);
  };
  mat.customProgramCacheKey = () => 'lago-gruta';
  return mat;
}

/** Polvo suspendido: casi invisible en la penumbra, brillante dentro del haz de luz. */
export function createDust(count, box, beam) {
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count * 3; i++) pos[i] = Math.random() * box;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const uniforms = {
    uTime: { value: 0 }, uBox: { value: box }, uCam: { value: new THREE.Vector3() },
    uBeamO: { value: beam.origin }, uBeamD: { value: beam.dir }, uBeamR: { value: beam.radius },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      uniform float uTime, uBox, uBeamR; uniform vec3 uCam, uBeamO, uBeamD; varying float vA;
      void main() {
        vec3 p = position + vec3(sin(uTime * 0.11 + position.y) * 0.6, -uTime * 0.03 + sin(uTime * 0.07 + position.z) * 0.3, cos(uTime * 0.09 + position.x) * 0.6);
        p = mod(p - uCam + uBox * 0.5, uBox) + uCam - uBox * 0.5;
        vec3 q = p - uBeamO;
        float db = length(q - uBeamD * dot(q, uBeamD));
        float lit = exp(-db * db / (uBeamR * uBeamR));
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float d = -mv.z;
        vA = (0.04 + lit * 1.6) * smoothstep(0.4, 1.5, d) * (1.0 - smoothstep(uBox * 0.3, uBox * 0.5, d));
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(50.0 / d, 1.0, 5.0);
      }`,
    fragmentShader: /* glsl */`
      varying float vA;
      void main() { float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(1.0, 0.9, 0.75) * smoothstep(0.5, 0.0, d) * vA * 0.5, 1.0); }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.userData.uniforms = uniforms;
  return pts;
}

/** Labio de roca alrededor del óculo (tapa el borde dentado del agujero). */
export function buildOculusRim(cave) {
  const { OCULUS, OC_R } = cave;
  const g = new THREE.TorusGeometry(OC_R * 1.1, 1.5, 12, 64);
  g.rotateX(Math.PI / 2);
  const p = g.attributes.position;
  const n = createNoise2D(31);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const ang = Math.atan2(z, x);
    const k = 1 + 0.25 * Math.sin(ang * 3 + 1) + 0.12 * Math.sin(ang * 7);
    const j = 1 + 0.35 * n(x * 0.4, z * 0.4 + y);
    p.setXYZ(i, x * k, y * j, z * k);
  }
  g.translate(OCULUS.x, OCULUS.y - 1.2, OCULUS.z);
  g.computeVertexNormals();
  return g;
}
