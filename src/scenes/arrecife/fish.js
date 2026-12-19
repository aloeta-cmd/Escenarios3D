import * as THREE from 'three';
import { mulberry32 } from '../../core/noise.js';
import { addWorldVaryings } from '../../core/materials.js';
import { injectCaustics } from './water.js';

/** Pez genérico de 1 m de largo (eje +Z hacia delante): cuerpo fusiforme comprimido y aleta caudal. */
function fishGeometry() {
  const segs = 14, radial = 10;
  const pos = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs; // 0 cola → 1 cabeza
    const z = t - 0.55;
    const r = Math.sin(Math.PI * Math.pow(t, 0.8)) * 0.14 * (t > 0.92 ? 1 - (t - 0.92) * 4 : 1) + 0.008;
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      pos.push(Math.cos(a) * r * 0.45, Math.sin(a) * r, z);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b = a + radial + 1;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  // aleta caudal (dos triángulos) y dorsal
  const base = pos.length / 3;
  pos.push(0, 0, -0.52, 0, 0.17, -0.72, 0, -0.17, -0.72, 0, 0, -0.62);
  idx.push(base, base + 1, base + 3, base, base + 3, base + 2);
  const d = pos.length / 3;
  pos.push(0, 0.12, 0.05, 0, 0.22, -0.1, 0, 0.11, -0.2);
  idx.push(d, d + 1, d + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Cardumen: los peces siguen a un líder que recorre un circuito cerrado; cada uno mantiene un hueco
 * propio en el grupo, con un pequeño vaivén. El coleteo se anima en el vertex shader.
 */
export function createSchool({ count, size, path, colors, seed = 1, spread = [4, 2, 6], speed = 0.05 }) {
  const rand = mulberry32(seed);
  const geo = fishGeometry();
  const phase = new Float32Array(count);
  for (let i = 0; i < count; i++) phase[i] = rand() * 6.28;
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
  const uniforms = { uTime: { value: 0 }, uBack: { value: new THREE.Color(...colors.back) }, uBelly: { value: new THREE.Color(...colors.belly) }, uStripe: { value: new THREE.Color(...(colors.stripe ?? colors.back)) } };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.25, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    addWorldVaryings(shader, { instanced: true });
    injectCaustics(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; attribute float aPhase;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float tail = clamp(0.45 - position.z, 0.0, 1.2);
        transformed.x += sin(uTime * 9.0 + aPhase - position.z * 5.0) * 0.09 * tail * tail;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uBack, uBelly, uStripe;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float up = smoothstep(-0.06, 0.08, vLPos.y);
        vec3 fc = mix(uBelly, uBack, up);
        fc = mix(fc, uStripe, smoothstep(0.012, 0.0, abs(vLPos.y - 0.01 - 0.02 * sin(vLPos.z * 9.0))) * 0.8);
        diffuseColor.rgb *= fc;`);
  };
  mat.customProgramCacheKey = () => 'fish';
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  const slots = [];
  for (let i = 0; i < count; i++) {
    slots.push({
      o: new THREE.Vector3((rand() - 0.5) * 2 * spread[0], (rand() - 0.5) * 2 * spread[1], (rand() - 0.5) * 2 * spread[2]),
      lag: rand() * 0.02, s: size * (0.8 + rand() * 0.4), w: rand() * 6.28,
    });
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  const p = new THREE.Vector3(), ahead = new THREE.Vector3(), dir = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0), look = new THREE.Matrix4(), side = new THREE.Vector3(), zero = new THREE.Vector3(), back = new THREE.Vector3();
  mesh.update = (t) => {
    uniforms.uTime.value = t;
    for (let i = 0; i < count; i++) {
      const sl = slots[i];
      const u = t * speed - sl.lag;
      path(u, p); path(u + 0.004, ahead);
      dir.subVectors(ahead, p).normalize();
      side.crossVectors(up, dir).normalize();
      p.addScaledVector(side, sl.o.x + Math.sin(t * 0.5 + sl.w) * 0.5)
        .addScaledVector(up, sl.o.y + Math.sin(t * 0.7 + sl.w * 1.3) * 0.3)
        .addScaledVector(dir, sl.o.z);
      look.lookAt(zero, back.copy(dir).negate(), up);
      q.setFromRotationMatrix(look);
      m.compose(p, q, sc.setScalar(sl.s));
      mesh.setMatrixAt(i, m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  return mesh;
}
