import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../../core/noise.js';

// Rectángulos de las ramitas dentro del atlas (x0, y0, x1, y1 en coordenadas de imagen, y hacia abajo).
const SPRITES = [
  [0.149, 0.047, 0.43, 0.31],
  [0.619, 0.040, 0.937, 0.368],
  [0.306, 0.380, 0.66, 0.774],
  [0.62, 0.452, 0.979, 0.850],
];

/** Tarjeta de rama: sale del tronco (base) hacia la punta, con caída. */
function branchCard(out, origin, dir, side, length, width, droop, sprite, segs = 3) {
  const [x0, y0, x1, y1] = sprite;
  const base = out.pos.length / 3;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const c = origin.clone().addScaledVector(dir, t * length);
    c.y -= droop * t * t * length;
    const w = width * (0.35 + 0.65 * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.5));
    for (const s of [-0.5, 0.5]) {
      const p = c.clone().addScaledVector(side, s * w);
      out.pos.push(p.x, p.y, p.z);
      // normal de copa: hacia fuera del eje del árbol y algo hacia arriba
      const n = new THREE.Vector3(p.x, 0, p.z);
      if (n.lengthSq() < 1e-6) n.set(dir.x, 0, dir.z);
      n.normalize().multiplyScalar(0.75).add(new THREE.Vector3(0, 0.65, 0)).normalize();
      out.nrm.push(n.x, n.y, n.z);
      out.uv.push(x0 + (s + 0.5) * (x1 - x0), 1 - (y1 + t * (y0 - y1)));
      out.h.push(t);
    }
  }
  for (let i = 0; i < segs; i++) {
    const a = base + i * 2;
    out.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
}

function makeFoliage(rand, H, lod) {
  const out = { pos: [], nrm: [], uv: [], h: [], idx: [] };
  const crownBase = H * (0.22 + rand() * 0.1);
  const maxR = H * (0.17 + rand() * 0.05);
  const step = lod ? 0.95 : 0.42;
  const up = new THREE.Vector3(0, 1, 0);
  let y = crownBase;
  while (y < H - 0.4) {
    const rel = (y - crownBase) / (H - crownBase);
    const R = maxR * Math.pow(1 - rel, 0.9) * (0.85 + rand() * 0.3) + 0.35;
    const n = lod ? 5 : Math.max(3, Math.round(7 - rel * 3 + rand()));
    const a0 = rand() * Math.PI * 2;
    for (let b = 0; b < n; b++) {
      const a = a0 + (b / n) * Math.PI * 2 + (rand() - 0.5) * 0.5;
      const pitch = THREE.MathUtils.lerp(-0.32, 0.28, rel) + (rand() - 0.5) * 0.15;
      const dir = new THREE.Vector3(Math.cos(a) * Math.cos(pitch), Math.sin(pitch), Math.sin(a) * Math.cos(pitch));
      const side = new THREE.Vector3().crossVectors(dir, up).normalize();
      const origin = new THREE.Vector3(dir.x * 0.08, y, dir.z * 0.08);
      const sprite = SPRITES[Math.floor(rand() * SPRITES.length)];
      const width = R * (lod ? 1.3 : 0.8);
      const droop = THREE.MathUtils.lerp(0.32, 0.08, rel);
      if (lod) {
        branchCard(out, origin, dir, side, R * 1.1, width, droop, sprite, 2);
        const side2 = side.clone().applyAxisAngle(dir, 1.2);
        branchCard(out, origin, dir, side2, R, width * 0.9, droop, SPRITES[Math.floor(rand() * 4)], 1);
      } else {
        // varias ramitas a lo largo de la rama: más densidad y volumen que una sola tarjeta
        const k = Math.max(1, Math.round(R / 0.8));
        for (let j = 0; j < k; j++) {
          const t0 = (j / k) * 0.8;
          const start = origin.clone().addScaledVector(dir, R * t0);
          start.y -= droop * t0 * t0 * R;
          const yaw = (rand() - 0.5) * 1.1;
          const ldir = dir.clone().applyAxisAngle(up, yaw);
          ldir.y -= 0.15 + t0 * 0.35 + rand() * 0.15;
          ldir.normalize();
          const L = Math.min(1.6, R * (1 - t0) + 0.45) * (0.8 + rand() * 0.35);
          const lside = new THREE.Vector3().crossVectors(ldir, up).normalize().applyAxisAngle(ldir, (rand() - 0.5) * 1.2);
          branchCard(out, start, ldir, lside, L, L * 0.85, 0.12, SPRITES[Math.floor(rand() * SPRITES.length)], 2);
        }
      }
    }
    y += step * (0.8 + rand() * 0.45);
  }
  // guía terminal
  for (let k = 0; k < 2; k++) {
    const a = k * Math.PI * 0.5 + rand();
    const side = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    branchCard(out, new THREE.Vector3(0, H - 1.6, 0), up, side, 1.9, 1.1, 0, SPRITES[1], 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(out.nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(out.uv, 2));
  g.setAttribute('aTip', new THREE.Float32BufferAttribute(out.h, 1));
  g.setIndex(out.idx);
  return g;
}

function makeTrunk(rand, H, lod) {
  const r0 = 0.016 * H + 0.1;
  const radial = lod ? 6 : 10, hs = lod ? 4 : 12;
  const g = new THREE.CylinderGeometry(0.03, r0, H, radial, hs, true);
  g.translate(0, H / 2, 0);
  const p = g.attributes.position, uv = g.attributes.uv;
  const bendA = rand() * Math.PI * 2, bend = 0.05 + rand() * 0.15;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const flare = 1 + 0.7 * Math.exp(-y * 2.2);
    p.setX(i, p.getX(i) * flare + Math.cos(bendA) * bend * Math.pow(y / H, 2));
    p.setZ(i, p.getZ(i) * flare + Math.sin(bendA) * bend * Math.pow(y / H, 2));
    uv.setXY(i, uv.getX(i) * 2, (y / 2.2));
  }
  g.computeVertexNormals();
  // muñones de ramas secas en la parte baja
  const parts = [g];
  if (!lod) {
    for (let k = 0; k < 14; k++) {
      const y = 1.5 + rand() * H * 0.25;
      const a = rand() * Math.PI * 2;
      const len = 0.4 + rand() * 0.9;
      const s = new THREE.CylinderGeometry(0.008, 0.025, len, 4, 1, true);
      s.translate(0, len / 2, 0);
      s.rotateZ(-Math.PI / 2 + 0.25 - rand() * 0.5);
      s.rotateY(a);
      s.translate(0, y, 0);
      s.computeVertexNormals();
      parts.push(s);
    }
  }
  return mergeGeometries(parts.map((x) => x.toNonIndexed()));
}

/** Genera variantes de abeto (alta y baja resolución) a partir de semillas. */
export function createFirVariants(count = 3, seed = 21) {
  const variants = [];
  for (let v = 0; v < count; v++) {
    const H = 22 + v * 3.5;
    const mk = (lod) => {
      const r = mulberry32(seed + v * 101);
      return { trunk: makeTrunk(r, H, lod), foliage: makeFoliage(r, H, lod) };
    };
    variants.push({ height: H, high: mk(false), low: mk(true) });
  }
  return variants;
}

export function createFoliageMaterial(tex, uniforms) {
  const mat = new THREE.MeshStandardMaterial({
    map: tex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.9, color: new THREE.Color(0.5, 0.62, 0.4), envMapIntensity: 0.55,
  });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime; attribute float aTip; varying float vTip; varying vec3 vFWPos;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 ip = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float hh = position.y / 28.0;
        float sway = sin(uTime * 0.9 + ip.x * 0.05 + ip.z * 0.04) * 0.5 + sin(uTime * 1.7 + ip.z * 0.2) * 0.2;
        transformed.x += sway * hh * hh * 0.35;
        transformed.z += sway * hh * hh * 0.2;
        transformed.y += sin(uTime * 3.1 + position.x * 2.0 + position.z * 1.7) * 0.03 * aTip;
        vTip = aTip;`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
        vFWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uSunDirW; uniform vec3 uSunCol; varying float vTip; varying vec3 vFWPos;`)
      .replace('#include <alphatest_fragment>', `
        // conserva la cobertura del follaje en mips lejanos (si no, las ramitas desaparecen)
        vec2 _ts = vec2(textureSize(map, 0));
        vec2 _dx = dFdx(vMapUv * _ts), _dy = dFdy(vMapUv * _ts);
        float _mip = max(0.0, 0.5 * log2(max(dot(_dx, _dx), dot(_dy, _dy))));
        diffuseColor.a *= 1.0 + _mip * 0.38;
        if (diffuseColor.a < alphaTest) discard;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= mix(0.55, 1.0, vTip);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 vdW = normalize(vFWPos - cameraPosition);
        float back = pow(max(dot(vdW, uSunDirW), 0.0), 4.0);
        totalEmissiveRadiance += diffuseColor.rgb * uSunCol * back * 0.55;`);
  };
  mat.customProgramCacheKey = () => 'fir-foliage';
  return mat;
}

/**
 * Bosque instanciado con dos niveles de detalle. Cada cierto tiempo reparte los árboles
 * entre la versión detallada (cerca) y la simple (lejos) según la distancia a la cámara.
 */
export class Forest extends THREE.Group {
  /**
   * Tres niveles: cerca (detallado, con sombra), medio (simple, con sombra) y lejos (simple, sin sombra).
   * Más allá de farDist no se dibuja (la niebla ya lo oculta).
   */
  constructor({ variants, placements, trunkMat, foliageMat, nearDist = 60, midDist = 120, farDist = 280 }) {
    super();
    Object.assign(this, { nearDist, midDist, farDist });
    this.placements = placements; // { pos: Vector3, rot, scale, stretch, variant, tint }
    this.sets = variants.map((v, vi) => {
      const n = placements.filter((p) => p.variant === vi).length || 1;
      const mk = (geo, mat, cast) => {
        const m = new THREE.InstancedMesh(geo, mat, n);
        m.frustumCulled = false; m.castShadow = cast; m.receiveShadow = true; m.count = 0;
        this.add(m);
        return m;
      };
      return [
        [mk(v.high.trunk, trunkMat, true), mk(v.high.foliage, foliageMat, true)],
        [mk(v.low.trunk, trunkMat, true), mk(v.low.foliage, foliageMat, true)],
        [mk(v.low.trunk, trunkMat, false), mk(v.low.foliage, foliageMat, false)],
      ];
    });
    this.matrices = placements.map((p) => new THREE.Matrix4().compose(
      p.pos, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.rot), new THREE.Vector3(p.scale, p.scale * p.stretch, p.scale)));
    this.lastPos = new THREE.Vector3(1e9, 0, 0);
    this.fraction = 1;
    this.color = new THREE.Color();
  }

  setFraction(f) { this.fraction = f; this.lastPos.set(1e9, 0, 0); }

  update(camPos, force = false) {
    if (!force && camPos.distanceToSquared(this.lastPos) < 16) return;
    this.lastPos.copy(camPos);
    const counts = this.sets.map(() => [0, 0, 0]);
    const n2 = this.nearDist ** 2, m2 = this.midDist ** 2, f2 = this.farDist ** 2;
    const keep = Math.floor(this.placements.length * this.fraction);
    for (let i = 0; i < keep; i++) {
      const p = this.placements[i];
      const dx = p.pos.x - camPos.x, dz = p.pos.z - camPos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > f2) continue;
      const tier = d2 < n2 ? 0 : d2 < m2 ? 1 : 2;
      const [trunk, fol] = this.sets[p.variant][tier];
      const k = counts[p.variant][tier]++;
      trunk.setMatrixAt(k, this.matrices[i]);
      fol.setMatrixAt(k, this.matrices[i]);
      fol.setColorAt(k, this.color.setRGB(p.tint[0], p.tint[1], p.tint[2]));
    }
    this.sets.forEach((tiers, vi) => tiers.forEach(([trunk, fol], t) => {
      trunk.count = fol.count = counts[vi][t];
      for (const m of [trunk, fol]) {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    }));
  }
}
