import { describe, it, expect } from 'vitest';
import { SCENARIOS } from '../src/scenes/index.js';

describe('catálogo de escenarios', () => {
  it('ids únicos y campos obligatorios', () => {
    const ids = SCENARIOS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of SCENARIOS) {
      expect(s.nombre).toBeTruthy();
      expect(typeof s.load).toBe('function');
      expect(s.id).toMatch(/^[a-z0-9-]+$/);
    }
  });
});
