import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createNoise2D, mulberry32 } from '../../core/noise.js';

/** Mata de hierba: varias hojas curvas y afiladas. */
function grassClumpGeometry(rand, blades = 6) {
  const parts = [];
  for (let b = 0; b < blades; b++) {
    const segs = 4;
    const h = 0.35 + rand() * 0.55;
    const w = 0.025 + rand() * 0.02;
    const bend = 0.15 + rand() * 0.35;
    const pos = [], col = [], idx = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const y = t * h;
      const z = bend * t * t * h;
      const ww = w * (1 - t * 0.92);
      pos.push(-ww, y, z, ww, y, z);
      const c = 0.25 + 0.75 * t; // oscuro en la base
      col.push(c, c, c, c, c, c);
    }
    for (let s = 0; s < segs; s++) {
      const a = s * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.rotateY(rand() * Math.PI * 2);
    g.translate((rand() - 0.5) * 0.25, 0, (rand() - 0.5) * 0.25);
    parts.push(g);
  }
  const m = mergeGeometries(parts);
  // normales hacia arriba: iluminación suave tipo césped
  const n = new Float32Array(m.attributes.position.count * 3);
  for (let i = 0; i < n.length; i += 3) { n[i] = 0; n[i + 1] = 1; n[i + 2] = 0; }
  m.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  return m;
}

export function createGrass({ height, slopeAt, region, maxCount, sunDir, sunColor, accept, colors }) {
  const rand = mulberry32(42);
  const geo = grassClumpGeometry(rand, 6);
  const uniforms = {
    uTime: { value: 0 },
    uSunDirW: { value: sunDir.clone().normalize() },
    uSunCol: { value: sunColor.clone() },
    uFadeFar: { value: 140 },
  };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime; uniform float uFadeFar;
        varying float vTip;
        varying vec3 vGWPos;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 ip = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float dcam = distance(ip, cameraPosition);
        float fade = 1.0 - smoothstep(uFadeFar * 0.7, uFadeFar, dcam);
        transformed *= fade;
        float tip = clamp(position.y / 0.9, 0.0, 1.0);
        vTip = tip;
        float gust = sin(uTime * 0.7 + ip.x * 0.035 + ip.z * 0.02) * 0.5 + 0.5;
        float w = sin(uTime * 2.1 + ip.x * 0.4 + ip.z * 0.3) * 0.35 + sin(uTime * 3.7 + ip.z * 0.9) * 0.12;
        vec2 sway = vec2(0.85, 0.45) * (w + gust * 0.9) * tip * tip * 0.35;
        transformed.xz += (inverse(mat3(instanceMatrix)) * vec3(sway.x, 0.0, sway.y)).xz;`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
        vGWPos = ip;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uSunDirW; uniform vec3 uSunCol;
        varying float vTip; varying vec3 vGWPos;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // translucidez a contraluz
        vec3 vdirW = normalize(vGWPos - cameraPosition);
        float back = pow(max(dot(vdirW, uSunDirW), 0.0), 3.0);
        totalEmissiveRadiance += diffuseColor.rgb * uSunCol * back * vTip * 0.9;`);
  };
  mat.customProgramCacheKey = () => 'grass';

  const mesh = new THREE.InstancedMesh(geo, mat, maxCount);
  mesh.frustumCulled = false;
  mesh.layers.set(1);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  const noise = createNoise2D(5);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color();
  const dry = colors?.dry ?? new THREE.Color(0.55, 0.5, 0.28), green = colors?.green ?? new THREE.Color(0.25, 0.38, 0.13), lush = colors?.lush ?? new THREE.Color(0.16, 0.3, 0.1);
  let count = 0, tries = 0;
  const [minX, minZ, maxX, maxZ] = region;
  while (count < maxCount && tries < maxCount * 8) {
    tries++;
    const x = minX + rand() * (maxX - minX);
    const z = minZ + rand() * (maxZ - minZ);
    const dens = noise(x * 0.03, z * 0.03) * 0.5 + 0.5;
    if (rand() > 0.25 + dens * 0.9) continue;
    const y = height(x, z);
    const slope = slopeAt(x, z);
    if (!accept(x, y, z, slope)) continue;
    p.set(x, y - 0.03, z);
    q.setFromAxisAngle(up, rand() * Math.PI * 2);
    const sc = (0.7 + rand() * 0.7) * (0.75 + dens * 0.5);
    s.set(sc, sc * (0.8 + rand() * 0.5), sc);
    m.compose(p, q, s);
    mesh.setMatrixAt(count, m);
    const v = noise(x * 0.011 + 7, z * 0.011);
    c.copy(green).lerp(dry, THREE.MathUtils.clamp(v * 0.7 + 0.3, 0, 1)).lerp(lush, rand() * 0.25);
    mesh.setColorAt(count, c);
    count++;
  }
  mesh.count = count;
  mesh.userData.maxCount = count;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor.needsUpdate = true;
  mesh.userData.uniforms = uniforms;
  return mesh;
}

/** Geometría de roca: icosaedro deformado con ruido. */
function rockGeometry(seed, detail = 4) {
  const n = createNoise2D(seed);
  const n2 = createNoise2D(seed + 9);
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const a = n(v.x * 1.3 + v.z * 0.7, v.y * 1.3) * 0.22 + n2(v.x * 3.1, v.z * 3.1 + v.y) * 0.08;
    // caras planas: cortes tipo facetas
    let r = 1 + a;
    r = Math.min(r, 1.05 - Math.abs(v.y) * 0.05);
    v.multiplyScalar(r);
    v.y *= 0.62;
    if (v.y < -0.25) v.y = -0.25 + (v.y + 0.25) * 0.3;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

export function createRocks({ material, placements, seed = 3 }) {
  const geos = [rockGeometry(seed, 4), rockGeometry(seed + 17, 4), rockGeometry(seed + 33, 3)];
  const meshes = geos.map((g) => {
    const list = placements.filter((_, i) => i % geos.length === geos.indexOf(g));
    const mesh = new THREE.InstancedMesh(g, material, Math.max(1, list.length));
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    list.forEach((pl, i) => {
      e.set(pl.tilt[0], pl.rot, pl.tilt[1]);
      q.setFromEuler(e);
      m.compose(new THREE.Vector3(...pl.pos), q, new THREE.Vector3(...pl.scale));
      mesh.setMatrixAt(i, m);
    });
    mesh.count = list.length;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    return mesh;
  });
  return meshes;
}
