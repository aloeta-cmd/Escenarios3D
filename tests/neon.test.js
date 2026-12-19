import { describe, it, expect } from 'vitest';
import { CANYON, planCity, buildTowers } from '../src/scenes/neon/towers.js';
import { createPanels } from '../src/scenes/neon/signs.js';

describe('megaciudad de neón', () => {
  const towers = planCity(21);

  it('el cañón queda libre de torres', () => {
    for (const t of towers) expect(Math.abs(t.z) - t.d / 2).toBeGreaterThan(CANYON.halfWidth);
  });

  it('hay megatorres y la torre del mirador supera la pasarela', () => {
    expect(towers.filter((t) => t.h > 500).length).toBeGreaterThan(20);
    const home = towers.find((t) => t.home);
    expect(home.h).toBeGreaterThan(CANYON.walkY + 100);
  });

  it('la geometría fusionada es compacta', () => {
    const g = buildTowers(towers);
    expect(g.attributes.position.count / 3).toBeLessThan(400000);
    expect(g.attributes.aSeed).toBeTruthy();
  });

  it('los paneles cuelgan de fachadas que dan al cañón', () => {
    const p = createPanels(towers, { count: 60 });
    const items = p.userData.items;
    expect(items.length).toBe(60);
    for (const it of items) {
      expect(Math.abs(it.z)).toBeGreaterThan(CANYON.halfWidth - 1);
      expect(Math.abs(it.z)).toBeLessThan(CANYON.halfWidth + 40);
      expect(it.y - it.h / 2).toBeGreaterThan(0);
    }
  });
});
