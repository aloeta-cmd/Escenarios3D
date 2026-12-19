import { describe, it, expect } from 'vitest';
import { duneProfile, createDesert, CREST } from '../src/scenes/desierto/dunes.js';

describe('dunas', () => {
  it('perfil continuo y con la cresta en lo más alto', () => {
    expect(duneProfile(0)).toBeCloseTo(0, 5);
    expect(duneProfile(0.999999)).toBeCloseTo(0, 3);
    expect(duneProfile(CREST)).toBeCloseTo(1, 5);
    for (let u = 0; u < 1; u += 0.01) expect(duneProfile(u)).toBeLessThanOrEqual(1 + 1e-9);
  });

  it('las pendientes no superan el ángulo de reposo de la arena (~34°) salvo junto a la roca', () => {
    const { height } = createDesert(21);
    const e = 2;
    let steep = 0, n = 0;
    for (let x = -1400; x <= 1400; x += 37) for (let z = -1400; z <= 1400; z += 41) {
      const gx = (height(x + e, z) - height(x - e, z)) / (2 * e), gz = (height(x, z + e) - height(x, z - e)) / (2 * e);
      const deg = Math.atan(Math.hypot(gx, gz)) * 180 / Math.PI;
      if (deg > 38) steep++;
      n++;
    }
    expect(steep / n).toBeLessThan(0.01);
  });

  it('la salina es plana y las dunas que la rodean son monumentales', () => {
    const { height, panMask } = createDesert(21);
    expect(panMask(0, 0)).toBe(1);
    expect(Math.abs(height(0, 0))).toBeLessThan(0.5);
    expect(Math.abs(height(60, -80) - height(-50, 40))).toBeLessThan(0.5);
    let max = 0;
    for (let a = 0; a < Math.PI * 2; a += 0.1) for (let r = 420; r < 900; r += 20) max = Math.max(max, height(Math.cos(a) * r, Math.sin(a) * r));
    expect(max).toBeGreaterThan(80);
  });
});
