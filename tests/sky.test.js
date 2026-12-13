import { describe, it, expect } from 'vitest';
import { sunDirection, sunLook, sunRelative, celestial } from '../src/core/sky.js';

describe('sol', () => {
  it('la dirección es unitaria y su altura coincide', () => {
    const d = sunDirection(30, 45);
    expect(d.length()).toBeCloseTo(1, 5);
    expect(Math.asin(d.y) * 180 / Math.PI).toBeCloseTo(30, 3);
  });
  it('más alto, más intenso', () => {
    expect(sunLook(40).intensity).toBeGreaterThan(sunLook(5).intensity);
  });
  it('a la altura original no cambia nada', () => {
    const r = sunRelative(12, 12);
    expect(r.intensity).toBeCloseTo(1, 6);
    expect(r.color.r).toBeCloseTo(1, 6);
  });
});

describe('ciclo día/noche', () => {
  it('de día es el sol y sin corrección de exposición', () => {
    const c = celestial(30, 30, 0);
    expect(c.moon).toBe(false);
    expect(c.night).toBe(0);
    expect(c.ev).toBeCloseTo(0, 6);
  });
  it('de noche hay luna, cielo nocturno y se abre la exposición', () => {
    const c = celestial(30, -12, 0);
    expect(c.moon).toBe(true);
    expect(c.night).toBeCloseTo(1, 3);
    expect(c.ev).toBeGreaterThan(2);
    expect(c.dir.y).toBeGreaterThan(0.5); // la luna está alta
  });
  it('la transición es continua alrededor del ocaso', () => {
    let prev = celestial(10, 2, 0).ev;
    for (let d = 1.5; d > -12; d -= 0.5) {
      const ev = celestial(10, d, 0).ev;
      expect(ev - prev).toBeLessThan(0.4);
      prev = ev;
    }
  });
});
