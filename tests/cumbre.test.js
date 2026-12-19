import { describe, it, expect } from 'vitest';
import { createMountains } from '../src/scenes/cumbre/terrain.js';

describe('cumbre', () => {
  const { height, LAKE, RIDGE, lakeDist } = createMountains(8);

  it('el lago es una hondonada plana bajo el nivel 0', () => {
    for (let a = 0; a < 6.28; a += 0.4) for (const r of [0, 0.3, 0.6]) {
      const x = LAKE.x + Math.cos(a) * LAKE.r * r / 0.7, z = LAKE.z + Math.sin(a) * LAKE.r * r;
      if (lakeDist(x, z) < 0.8) expect(height(x, z)).toBeLessThan(0);
    }
  });

  it('el mirador está a 400–700 m y se puede pisar (cima sin paredes)', () => {
    let top = { x: 0, z: RIDGE.z, y: -1 };
    for (let x = -500; x <= 500; x += 10) for (let z = RIDGE.z - 300; z <= RIDGE.z + 300; z += 10) {
      const y = height(x, z); if (y > top.y) top = { x, z, y };
    }
    expect(top.y).toBeGreaterThan(400);
    expect(top.y).toBeLessThan(700);
    for (const [dx, dz] of [[5, 0], [-5, 0], [0, 5], [0, -5]]) expect(Math.abs(height(top.x + dx, top.z + dz) - top.y)).toBeLessThan(5);
  });

  it('desde la orilla las montañas no tapan el cielo donde sale la aurora', () => {
    let maxA = -90;
    for (let d = 50; d < 12000; d += 25) maxA = Math.max(maxA, Math.atan2(height(-150, 110 - d) - 3, d) * 180 / Math.PI);
    expect(maxA).toBeGreaterThan(5);  // hay cordillera
    expect(maxA).toBeLessThan(18);
  });
});
