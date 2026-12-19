import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, createNoise2D } from '../../core/noise.js';
import { addWorldVaryings } from '../../core/materials.js';
import { injectCaustics, causticUniforms } from './water.js';

/** Tubo que se afina a lo largo de una curva (r0 → r1). */
function tube(curve, r0, r1, segs, radial) {
  const frames = curve.computeFrenetFrames(segs, false);
  const pos = [], nrm = [], idx = [];
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, p);
    const r = THREE.MathUtils.lerp(r0, r1, t);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      n.copy(frames.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[i], Math.sin(a)).normalize();
      pos.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
      nrm.push(n.x, n.y, n.z);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b = a + radial + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

/** Coral ramificado (tipo cuerno de ciervo): ramas que se bifurcan hacia arriba y hacia fuera. */
export function branchingCoral(seed) {
  const rand = mulberry32(seed);
  const parts = [];
  const grow = (start, dir, len, r, depth) => {
    const d = dir.clone(), p = start.clone(), pts = [p.clone()];
    for (let i = 0; i < 2; i++) {
      d.x += (rand() - 0.5) * 0.35; d.z += (rand() - 0.5) * 0.35; d.y += 0.12; d.normalize();
      p.addScaledVector(d, len / 2); pts.push(p.clone());
    }
    const c = new THREE.CatmullRomCurve3(pts);
    parts.push(tube(c, r, r * 0.75, 3, 4));
    if (depth >= 2) return;
    const k = 2 + (rand() < 0.4 ? 1 : 0);
    for (let i = 0; i < k; i++) {
      const o = c.getPointAt(0.5 + rand() * 0.5);
      const a = rand() * Math.PI * 2;
      grow(o, d.clone().add(new THREE.Vector3(Math.cos(a), 0.2, Math.sin(a)).multiplyScalar(0.8)).normalize(), len * (0.7 + rand() * 0.2), r * 0.8, depth + 1);
    }
  };
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rand();
    grow(new THREE.Vector3(Math.cos(a) * 0.05, 0, Math.sin(a) * 0.05), new THREE.Vector3(Math.cos(a) * 0.6, 1, Math.sin(a) * 0.6).normalize(), 0.36, 0.026, 0);
  }
  return mergeGeometries(parts);
}

/** Coral de mesa: pie corto y una placa ancha, ondulada, de bordes irregulares. */
export function tableCoral(seed) {
  const n = createNoise2D(seed);
  const plate = new THREE.CylinderGeometry(1, 0.85, 0.08, 40, 1, false);
  const p = plate.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), y = p.getY(i);
    const a = Math.atan2(z, x), r = Math.hypot(x, z);
    const k = 1 + 0.18 * n(Math.cos(a) * 2, Math.sin(a) * 2) + 0.06 * n(Math.cos(a) * 7, Math.sin(a) * 7);
    p.setXYZ(i, x * k, y + 0.06 * n(x * 2, z * 2) + r * r * 0.08, z * k);
  }
  plate.translate(0, 0.45, 0);
  const stem = new THREE.CylinderGeometry(0.1, 0.18, 0.45, 10);
  stem.translate(0, 0.22, 0);
  const g = mergeGeometries([plate.toNonIndexed(), stem.toNonIndexed()]);
  g.computeVertexNormals();
  return g;
}

/** Coral cerebro: semiesfera achatada y abollada (el meandro se dibuja en el shader). */
export function brainCoral(seed) {
  const n = createNoise2D(seed);
  const g = new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI * 0.58);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + 0.12 * n(x * 1.5 + y, z * 1.5);
    p.setXYZ(i, x * k, (y - 0.25) * 0.75 * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** Abanico de mar (gorgonia): un plano vertical; la red de ramitas se recorta en el shader. */
export function fanGeometry() {
  const g = new THREE.PlaneGeometry(1.4, 1.2, 12, 10);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setXYZ(i, x, y + 0.6, 0.12 * Math.sin(x * 2.2) + 0.05 * y * y);
  }
  g.computeVertexNormals();
  return g;
}

/** Coral blando / anémona: penacho de tentáculos finos que se mecen con la corriente. */
export function softCoral(seed) {
  const rand = mulberry32(seed);
  const parts = [];
  for (let i = 0; i < 18; i++) {
    const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * 0.18;
    const h = 0.25 + rand() * 0.35;
    const c = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r),
      new THREE.Vector3(Math.cos(a) * (r + 0.06), h * 0.5, Math.sin(a) * (r + 0.06)),
      new THREE.Vector3(Math.cos(a) * (r + 0.15), h, Math.sin(a) * (r + 0.15)),
    ]);
    parts.push(tube(c, 0.024, 0.008, 4, 4));
  }
  return mergeGeometries(parts);
}

/**
 * Material de coral: color por instancia, textura de pólipos generada en el shader, translucidez
 * suave, cáusticas y vaivén con la corriente (sway: amplitud en metros a 1 m de altura).
 * pattern: 'polyps' | 'table' | 'brain' | 'fan'.
 */
export function createCoralMaterial({ pattern = 'polyps', sway = 0, roughness = 0.75, side = THREE.FrontSide } = {}) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness, metalness: 0, side });
  const uniforms = { uTime: causticUniforms.uCTime, uSway: { value: sway } };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    addWorldVaryings(shader, { instanced: true });
    injectCaustics(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime, uSway;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        if (uSway > 0.0) {
          vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          float k = max(position.y, 0.0);
          float w = sin(uTime * 0.9 + ip.x * 0.3 + ip.z * 0.2) + 0.4 * sin(uTime * 2.1 + ip.z);
          transformed.x += w * uSway * k * k;
          transformed.z += cos(uTime * 0.7 + ip.x * 0.2) * uSway * 0.5 * k * k;
        }`);
    const pat = {
      polyps: `float pp = vnoise(vLPos.xy * 140.0 + vLPos.z * 90.0); diffuseColor.rgb *= 0.78 + 0.35 * pp;
               // puntas más claras (crecimiento) y base más oscura
               float tipL = clamp(vLPos.y * 1.6, 0.0, 1.0);
               diffuseColor.rgb = mix(diffuseColor.rgb * 0.6, mix(diffuseColor.rgb, vec3(0.95, 0.9, 0.85), 0.35), tipL * tipL);`,
      table: `float ta = atan(vLPos.z, vLPos.x), tr = length(vLPos.xz);
              float rad = vnoise(vec2(ta * 40.0, tr * 4.0)) * 0.6 + vnoise(vec2(ta * 90.0, tr * 9.0)) * 0.4;
              diffuseColor.rgb *= (0.55 + 0.55 * rad) * mix(1.0, 0.7, smoothstep(0.7, 1.0, tr));`,
      brain: `vec2 bq = vLPos.xz * 16.0 + vLPos.y * 6.0;
              float mz = sin(bq.x + 2.5 * vnoise(bq * 0.6)) * sin(bq.y + 2.5 * vnoise(bq * 0.6 + 3.0));
              float ridge = smoothstep(0.0, 0.5, abs(mz));
              diffuseColor.rgb *= mix(0.35, 1.05, ridge) * (0.85 + 0.3 * vnoise(vLPos.xz * 60.0));`,
      fan: `vec2 fq = vLPos.xy * 9.0;
            // red orgánica: crestas de dos ruidos deformados (ramitas que se anastomosan)
            float r1 = 1.0 - abs(vnoise(fq + vnoise(fq * 0.5) * 1.5) * 2.0 - 1.0);
            float r2 = 1.0 - abs(vnoise(fq * 2.1 + 7.0) * 2.0 - 1.0);
            float veins = max(smoothstep(0.86, 0.95, r1), smoothstep(0.9, 0.97, r2) * 0.9);
            float edge = 1.0 - smoothstep(0.5, 0.6, length((vLPos.xy - vec2(0.0, 0.62)) * vec2(0.75, 0.95)));
            float stem = (1.0 - smoothstep(0.02, 0.04, abs(vLPos.x))) * step(vLPos.y, 0.25);
            if (max(veins * edge, stem) < 0.5) discard;`,
    }[pattern];
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>\n${pat}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // dispersión bajo la superficie: el coral deja pasar algo de luz
        totalEmissiveRadiance += diffuseColor.rgb * uCSunCol * 0.04;`);
  };
  mat.customProgramCacheKey = () => 'coral-' + pattern + (sway > 0 ? '-sway' : '');
  return mat;
}

/** Paletas de color de coral (lineales). */
export const CORAL_COLORS = {
  branching: [[0.55, 0.32, 0.5], [0.75, 0.55, 0.3], [0.35, 0.5, 0.6], [0.85, 0.45, 0.32], [0.55, 0.6, 0.38], [0.7, 0.62, 0.5]],
  table: [[0.36, 0.38, 0.24], [0.3, 0.33, 0.36], [0.48, 0.36, 0.24]],
  brain: [[0.55, 0.42, 0.2], [0.35, 0.45, 0.25], [0.55, 0.32, 0.3]],
  fan: [[0.85, 0.12, 0.2], [0.6, 0.15, 0.7], [0.95, 0.55, 0.1]],
  soft: [[0.85, 0.4, 0.55], [0.9, 0.7, 0.3], [0.4, 0.75, 0.7], [0.75, 0.75, 0.85]],
};
