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

/** Estimación inicial a partir del dispositivo y de la GPU. */
export function detectLevel(renderer) {
  if (isMobile()) return 'bajo';
  let gpu = '';
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  } catch { /* sin info */ }
  gpu = String(gpu);
  if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) return 'bajo';
  if (/Intel(?!.*Arc)|Mali|Adreno|PowerVR/i.test(gpu)) return 'medio';
  if (/RTX\s*(30|40|50)|RX\s*(6[789]|7\d|9\d)|Apple M\d (Pro|Max|Ultra)/i.test(gpu)) return 'ultra';
  return 'alto';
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
