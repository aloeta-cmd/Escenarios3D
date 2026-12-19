import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { createCave } from '../src/scenes/cueva/cave.js';
import { placeCrystals } from '../src/scenes/cueva/crystals.js';

describe('cueva', () => {
  const cave = createCave(6);
  const { POOL, OCULUS, floorH } = cave;
  const SPOT = new THREE.Vector3(6, floorH(6, 3), 3);
  const dir = new THREE.Vector3().subVectors(SPOT, OCULUS).normalize();
  const beam = { origin: OCULUS.clone(), dir, radius: 4.2 };

  it('el lago queda bajo su nivel de agua y el óculo muy por encima del suelo', () => {
    expect(floorH(POOL.x, POOL.z)).toBeLessThan(POOL.level - 1);
    expect(OCULUS.y - floorH(OCULUS.x, OCULUS.z)).toBeGreaterThan(25);
    expect(floorH(SPOT.x, SPOT.z)).toBeGreaterThan(POOL.level); // el haz cae en seco
  });

  it('algunas vigas atraviesan el haz y ningún cristal invade los recorridos de cámara', () => {
    const a = new THREE.Vector3(-12, 2, 22), b = new THREE.Vector3(-6, 2, 17);
    const lane = { p: a, d: b.clone().sub(a).normalize(), r: 4 };
    const out = placeCrystals(cave, beam, { beams: 12, clusters: 120, keepClear: [lane] });
    expect(out.beams.filter((c) => c.glow[0] > 0.5).length).toBeGreaterThanOrEqual(3);
    for (const c of [...out.beams, ...out.small]) {
      for (let t = 0; t <= 1; t += 0.1) {
        const p = c.pos.clone().addScaledVector(c.dir, c.length * t).sub(lane.p);
        const d = p.sub(lane.d.clone().multiplyScalar(p.dot(lane.d))).length();
        expect(d).toBeGreaterThan(lane.r);
      }
    }
  });
});
