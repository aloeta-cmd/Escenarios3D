import { describe, it, expect } from 'vitest';
import { createReef } from '../src/scenes/arrecife/seabed.js';

describe('arrecife', () => {
  const { height, reef, WALL_X } = createReef(4);

  it('la arena queda a unos 15 m y la cresta del arrecife sube cerca de la superficie', () => {
    let sand = 0, n = 0, crestMax = -Infinity;
    for (let z = -80; z <= 80; z += 4) {
      for (let x = -100; x < 20; x += 4) if (reef(x, z) < 0.05) { sand += height(x, z); n++; }
      for (let x = WALL_X - 30; x < WALL_X - 10; x += 2) crestMax = Math.max(crestMax, height(x, z));
    }
    expect(sand / n).toBeGreaterThan(-17);
    expect(sand / n).toBeLessThan(-13);
    expect(crestMax).toBeGreaterThan(-7);
    expect(crestMax).toBeLessThan(-1); // nunca asoma del agua
  });

  it('pasado el cantil el fondo cae al azul', () => {
    for (let z = -80; z <= 80; z += 20) expect(height(WALL_X + 50, z)).toBeLessThan(-50);
  });

  it('todo el fondo queda bajo la superficie', () => {
    for (let x = -150; x <= 150; x += 7) for (let z = -150; z <= 150; z += 7) expect(height(x, z)).toBeLessThan(-0.5);
  });
});
