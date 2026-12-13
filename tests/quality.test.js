import { describe, it, expect } from 'vitest';
import { classifyGpu, adaptLevel, rememberedLevel, rememberLevel, FpsMeter, PRESETS, LEVELS } from '../src/core/quality.js';

describe('classifyGpu', () => {
  it('software → bajo', () => {
    expect(classifyGpu('Google SwiftShader')).toBe('bajo');
    expect(classifyGpu('llvmpipe (LLVM 15.0.7, 256 bits)')).toBe('bajo');
  });
  it('integradas → medio', () => {
    expect(classifyGpu('ANGLE (Intel, Intel(R) UHD Graphics 620, D3D11)')).toBe('medio');
    expect(classifyGpu('AMD Radeon(TM) Graphics')).toBe('medio');
  });
  it('Intel Arc no es integrada modesta', () => expect(classifyGpu('Intel(R) Arc(TM) A770')).toBe('alto'));
  it('dedicadas recientes → ultra', () => {
    expect(classifyGpu('ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11)')).toBe('ultra');
    expect(classifyGpu('ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Max, Unspecified Version)')).toBe('ultra');
  });
  it('Apple M base → alto', () => expect(classifyGpu('ANGLE Metal Renderer: Apple M2')).toBe('alto'));
  it('móviles', () => {
    expect(classifyGpu('Adreno (TM) 610', { mobile: true })).toBe('bajo');
    expect(classifyGpu('Apple GPU', { mobile: true, memory: 8 })).toBe('medio');
    expect(classifyGpu('Apple GPU', { mobile: true, memory: 4 })).toBe('bajo');
  });
  it('equipos muy limitados → bajo', () => expect(classifyGpu('NVIDIA GeForce RTX 4090', { cores: 2 })).toBe('bajo'));
});

describe('adaptLevel', () => {
  it('espera al calentamiento', () => expect(adaptLevel('alto', 10, { ticks: 3, raised: false })).toBeNull());
  it('baja si cae de 30 FPS', () => expect(adaptLevel('alto', 22, { ticks: 9, raised: false })).toBe('medio'));
  it('no baja de bajo', () => expect(adaptLevel('bajo', 12, { ticks: 9, raised: false })).toBeNull());
  it('sube una sola vez', () => {
    expect(adaptLevel('medio', 60, { ticks: 21, raised: false })).toBe('alto');
    expect(adaptLevel('medio', 60, { ticks: 21, raised: true })).toBeNull();
  });
});

describe('memoria por GPU', () => {
  const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
  it('recuerda y valida el nivel', () => {
    const s = store();
    expect(rememberedLevel('GPU X', s)).toBeNull();
    rememberLevel('GPU X', 'medio', s);
    expect(rememberedLevel('GPU X', s)).toBe('medio');
    s.setItem('e3d-nivel:GPU Y', 'inventado');
    expect(rememberedLevel('GPU Y', s)).toBeNull();
  });
});

describe('presets', () => {
  it('existen para todos los niveles y crecen en coste', () => {
    for (const l of LEVELS) expect(PRESETS[l]).toBeDefined();
    const pr = LEVELS.map((l) => PRESETS[l].pixelRatio);
    expect([...pr].sort((a, b) => a - b)).toEqual(pr);
  });
});

describe('FpsMeter', () => {
  it('mide la media', () => {
    const f = new FpsMeter();
    for (let i = 0; i < 120; i++) f.tick(1 / 40);
    expect(f.average()).toBeCloseTo(40, 0);
  });
});
