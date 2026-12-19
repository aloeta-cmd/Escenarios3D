import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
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

  it('cada escenario tiene miniatura, captura en el manifiesto y créditos de sus texturas', () => {
    const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'));
    const creditos = readFileSync('CREDITOS.md', 'utf8');
    for (const s of SCENARIOS) {
      expect(existsSync(`public/assets/thumbs/${s.id}.webp`), s.id).toBe(true);
      expect(manifest.screenshots.some((x) => x.src === `screenshots/${s.id}.webp`), s.id).toBe(true);
    }
    // todo juego de texturas del repo aparece acreditado
    const texturas = readFileSync('scripts/fetch-assets.mjs', 'utf8').matchAll(/\['([a-z0-9_]+)', '\dk'/g);
    for (const [, t] of texturas) expect(creditos, t).toContain(`polyhaven.com/a/${t}`);
  });
});
