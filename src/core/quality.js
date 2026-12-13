// Ajustes de calidad y detección automática.
export const LEVELS = ['bajo', 'medio', 'alto', 'ultra'];

export const PRESETS = {
  bajo: {
    pixelRatio: 0.8, shadowSize: 1024, shadowRadius: 2, ao: false, aoMode: 'Performance',
    bloom: true, reflection: 0.22, vegetation: 0.22, smaa: 'LOW', volSteps: 0,
  },
  medio: {
    pixelRatio: 1, shadowSize: 2048, shadowRadius: 3, ao: true, aoMode: 'Low',
    bloom: true, reflection: 0.33, vegetation: 0.45, smaa: 'MEDIUM', volSteps: 16,
  },
  alto: {
    pixelRatio: 1.5, shadowSize: 2048, shadowRadius: 4, ao: true, aoMode: 'Medium',
    bloom: true, reflection: 0.5, vegetation: 0.75, smaa: 'HIGH', volSteps: 28,
  },
  ultra: {
    pixelRatio: 2, shadowSize: 4096, shadowRadius: 5, ao: true, aoMode: 'High',
    bloom: true, reflection: 0.6, vegetation: 1, smaa: 'ULTRA', volSteps: 40,
  },
};

export const isMobile = () =>
  /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
  (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 820);

/** Nombre de la GPU según WebGL (cadena vacía si el navegador lo oculta). */
export function gpuName(renderer) {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  } catch { return ''; }
}

/**
 * Nivel inicial según la GPU y el dispositivo (función pura, probada en tests/quality.test.js).
 * Reglas, de más a menos específicas: software → bajo; móviles → bajo, o medio con GPU de gama alta;
 * gráficas integradas modestas → medio; dedicadas recientes y Apple M Pro/Max/Ultra → ultra; resto → alto.
 */
export function classifyGpu(gpu = '', { mobile = false, cores = 8, memory = 8 } = {}) {
  const g = String(gpu);
  if (/swiftshader|llvmpipe|software|basic render|microsoft basic/i.test(g)) return 'bajo';
  if (mobile) return /Apple GPU|Adreno.*(7[3-9]\d|8\d\d)|Mali-G7[1-9]|Immortalis/i.test(g) && memory >= 6 ? 'medio' : 'bajo';
  if (cores <= 2 || memory <= 2) return 'bajo';
  if (/Intel(?!.*Arc)|Mali|Adreno|PowerVR|Radeon(\(TM\))? (Vega|Graphics)|UHD|Iris/i.test(g)) return 'medio';
  if (/RTX\s*(2080|30\d0|40\d0|50\d0)|RX\s*(6[789]\d0|7\d00|9\d\d0)|Apple M\d+ (Pro|Max|Ultra)/i.test(g)) return 'ultra';
  return 'alto';
}

const memoKey = (gpu) => 'e3d-nivel:' + gpu.slice(0, 80);

/** Nivel recordado para esta GPU tras una sesión anterior (lo que realmente aguantó a 30+ FPS). */
export function rememberedLevel(gpu, storage = globalThis.localStorage) {
  try { const v = storage?.getItem(memoKey(gpu)); return LEVELS.includes(v) ? v : null; } catch { return null; }
}
export function rememberLevel(gpu, level, storage = globalThis.localStorage) {
  try { storage?.setItem(memoKey(gpu), level); } catch { /* modo privado */ }
}

/** Estimación inicial: lo recordado para esta GPU o, si no hay, la clasificación por modelo. */
export function detectLevel(renderer) {
  const gpu = gpuName(renderer);
  return rememberedLevel(gpu) ?? classifyGpu(gpu, {
    mobile: isMobile(), cores: navigator.hardwareConcurrency ?? 8, memory: navigator.deviceMemory ?? 8,
  });
}

/**
 * Ajuste adaptativo (puro): baja un nivel si la media cae de 30 FPS; sube una sola vez si va sobrado.
 * Devuelve el nivel nuevo o null si no hay que cambiar.
 */
export function adaptLevel(level, avgFps, { ticks, raised }) {
  const idx = LEVELS.indexOf(level);
  if (ticks < 8) return null; // ~4 s de calentamiento
  if (avgFps < 30 && idx > 0) return LEVELS[idx - 1];
  if (avgFps > 58 && idx < LEVELS.length - 1 && ticks > 20 && !raised) return LEVELS[idx + 1];
  return null;
}

/** Medidor de FPS con media móvil. */
export class FpsMeter {
  constructor() { this.frames = 0; this.acc = 0; this.fps = 60; this.history = []; }
  tick(dt) {
    this.frames++; this.acc += dt;
    if (this.acc >= 0.5) {
      this.fps = this.frames / this.acc;
      this.history.push(this.fps);
      if (this.history.length > 12) this.history.shift();
      this.frames = 0; this.acc = 0;
      return true;
    }
    return false;
  }
  average(n = 6) {
    const h = this.history.slice(-n);
    return h.length ? h.reduce((a, b) => a + b, 0) / h.length : 60;
  }
  reset() { this.history = []; this.frames = 0; this.acc = 0; }
}
