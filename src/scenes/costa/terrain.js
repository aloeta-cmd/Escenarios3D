import * as THREE from 'three';
import { createNoise2D, fbm, ridged, smoothstep, clamp } from '../../core/noise.js';

/**
 * Terreno costero procedural: meseta con acantilados, una cala con playa y farallones en el mar.
 * El mar está hacia +X; la cala centrada en z = 0.
 */
export function createCoastHeight(seed = 11) {
  const n1 = createNoise2D(seed);
  const n2 = createNoise2D(seed + 1);
  const n3 = createNoise2D(seed + 2);

  const coastX = (z) => 30 * fbm(n1, 3.7, z * 0.0032, 3) + 8 * n2(9.1, z * 0.02);
  const coveMask = (z) => smoothstep(120, 45, Math.abs(z - 10));

  const STACKS = [
    // x relativo a la costa, z, radio, altura
    [95, -95, 11, 34],
    [128, -60, 7, 22],
    [150, 70, 13, 41],
    [70, 120, 6, 15],
  ];

  function height(x, z) {
    const cove = coveMask(z);
    const cx = coastX(z);
    const d = x - cx + cove * 38; // distancia a la línea de costa (+ mar)

    // perfil de la playa / fondo marino
    let beach;
    if (d < 0) beach = Math.min(-d * 0.075, 3.2) + 0.25 * n3(x * 0.05, z * 0.05);
    else beach = -(d * 0.07 + d * d * 0.00035);
    beach = Math.max(beach, -32);

    // meseta y acantilado
    const plateau = 26 + 9 * fbm(n1, x * 0.004 + 40, z * 0.004, 4) + 1.3 * fbm(n2, x * 0.018, z * 0.018, 3)
      + smoothstep(-180, -520, x) * 55 * (0.6 + 0.4 * fbm(n3, x * 0.003, z * 0.003, 3));
    const cliffLine = d + cove * 62 + 6 * n2(x * 0.03, z * 0.03);
    const width = 11 + 7 * (n3(z * 0.01, 4.2) * 0.5 + 0.5);
    const t = clamp(-cliffLine / width, 0, 1);
    const te = smoothstep(0, 1, t);
    let cliff = plateau * Math.pow(te, 0.75);
    // repisas y grietas en la pared
    const r = ridged(n2, x * 0.045, z * 0.045, 4);
    cliff += (r - 0.45) * 9 * t * (1 - t) * 4;

    let h = t > 0 ? Math.max(beach, cliff) : beach;

    // rocas bajas al pie del acantilado fuera de la cala
    const shelf = (1 - cove) * smoothstep(30, 2, d) * smoothstep(-6, 4, d);
    if (shelf > 0) {
      const rockTop = (ridged(n3, x * 0.06, z * 0.06, 4) - 0.42) * 8;
      h = Math.max(h, h + (rockTop - h) * shelf);
    }

    // farallones
    for (const [ox, oz, rad, hh] of STACKS) {
      const sx = coastX(oz) + ox;
      const dist = Math.hypot(x - sx, (z - oz) * 1.15);
      const wobble = 1 + 0.28 * n1(x * 0.08, z * 0.08) + 0.12 * n2(x * 0.3, z * 0.3);
      const k = smoothstep(rad * 1.25 * wobble, rad * 0.65 * wobble, dist);
      if (k > 0) {
        const top = hh * (0.85 + 0.15 * fbm(n3, x * 0.1, z * 0.1, 2)) + (ridged(n1, x * 0.07, z * 0.07, 3) - 0.5) * 6;
        h = Math.max(h, -8 + (top + 8) * Math.pow(k, 0.45));
      }
    }
    return h;
  }

  return { height, coastX, coveMask, STACKS };
}

/** Malla del terreno a partir de la función de altura. */
export function buildTerrainGeometry(height, bounds, segX, segZ) {
  const [minX, minZ, maxX, maxZ] = bounds;
  const g = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ, segX, segZ);
  g.rotateX(-Math.PI / 2);
  g.translate((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i)));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** Textura de alturas (half float) para que el agua conozca la profundidad. */
export function buildHeightTexture(height, bounds, res = 512) {
  const [minX, minZ, maxX, maxZ] = bounds;
  const data = new Uint16Array(res * res);
  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      const x = minX + ((i + 0.5) / res) * (maxX - minX);
      const z = minZ + ((j + 0.5) / res) * (maxZ - minZ);
      data[j * res + i] = THREE.DataUtils.toHalfFloat(height(x, z));
    }
  }
  const tex = new THREE.DataTexture(data, res, res, THREE.RedFormat, THREE.HalfFloatType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}
