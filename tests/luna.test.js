import { describe, it, expect } from 'vitest';
import { createLunarTerrain } from '../src/scenes/luna/terrain.js';

describe('luna', () => {
  const { height, BIG, VIEW, CLOSE } = createLunarTerrain(5);

  it('el gran cráter tiene un cuenco profundo y un borde levantado', () => {
    const floor = height(BIG.x, BIG.z);
    let rim = -Infinity;
    for (let a = 0; a < 6.28; a += 0.4) rim = Math.max(rim, height(BIG.x + Math.cos(a) * BIG.r, BIG.z + Math.sin(a) * BIG.r));
    expect(rim - floor).toBeGreaterThan(120);
    expect(rim - floor).toBeLessThan(400);
  });

  it('el mirador queda en el borde, junto a la caída', () => {
    const h = height(VIEW.x, VIEW.z);
    expect(h - height(BIG.x, BIG.z)).toBeGreaterThan(100);
  });

  it('los cráteres pequeños desaparecen antes del borde de la malla de detalle (sin escalón)', () => {
    // fuera de la zona de detalle el relieve es suave a escala de metros
    const x = CLOSE[2] + 5;
    let maxStep = 0;
    for (let z = CLOSE[1]; z < CLOSE[3]; z += 1) maxStep = Math.max(maxStep, Math.abs(height(x, z + 1) - height(x, z)));
    expect(maxStep).toBeLessThan(1.2);
  });
});
