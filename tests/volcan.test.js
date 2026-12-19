import { describe, it, expect } from 'vitest';
import { createVolcano } from '../src/scenes/volcan/volcano.js';

describe('volcán', () => {
  const vol = createVolcano(12);
  const { V, VIEW, height, flows, lavaQ } = vol;

  it('el cono tiene ~1,7–2 km con cráter hundido y el mirador queda en la llanura', () => {
    let rim = 0;
    for (let a = 0; a < 6.28; a += 0.3) rim = Math.max(rim, height(V.x + Math.cos(a) * V.craterR, V.z + Math.sin(a) * V.craterR));
    expect(rim).toBeGreaterThan(1600);
    expect(rim).toBeLessThan(2100);
    expect(height(V.x, V.z)).toBeLessThan(rim - 100);
    expect(Math.abs(height(VIEW.x, VIEW.z))).toBeLessThan(40);
  });

  it('las coladas bajan siempre y la principal pasa cerca del mirador', () => {
    for (const f of flows) {
      const step = Math.max(1, Math.floor(f.pts.length / 40));
      let prev = Infinity;
      for (let i = 0; i < f.pts.length; i += step) {
        const h = vol.base(...f.pts[i]);
        expect(h).toBeLessThan(prev + 15); // margen: barrancos del flanco y bloques de lava aa
        prev = Math.min(prev, h);
      }
    }
    const dMin = Math.min(...flows[0].pts.map(([x, z]) => Math.hypot(x - VIEW.x, z - VIEW.z)));
    expect(dMin).toBeLessThan(120);
    expect(lavaQ(VIEW.x, VIEW.z)).toBeGreaterThan(1.3); // el mirador no está sobre la lava
  });
});
