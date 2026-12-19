import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, Effect, BloomEffect, ToneMappingEffect, ToneMappingMode,
  SMAAEffect, SMAAPreset, VignetteEffect, DepthOfFieldEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { PRESETS, detectLevel, FpsMeter, LEVELS, adaptLevel, gpuName, rememberLevel } from './quality.js';
import { AtmosphereEffect } from './atmosphere.js';
import { VolumetricLightEffect } from './volumetric.js';

/** Exposición lineal antes del tone mapping. */
class ExposureEffect extends Effect {
  constructor(exposure = 1) {
    super('ExposureEffect', /* glsl */`
      uniform float exposure;
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        outputColor = vec4(inputColor.rgb * exposure, inputColor.a);
      }`, { uniforms: new Map([['exposure', new THREE.Uniform(exposure)]]) });
  }
  set exposure(v) { this.uniforms.get('exposure').value = v; }
  get exposure() { return this.uniforms.get('exposure').value; }
}

export class Engine {
  constructor(canvas) {
    this.canvas = canvas;
    const renderer = new THREE.WebGLRenderer({
      canvas, antialias: false, stencil: false, depth: true, powerPreference: 'high-performance',
    });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false; // se actualiza una vez por cuadro (evita repetir en reflejos)
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.info.autoReset = false;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = renderer;

    this.camera = new THREE.PerspectiveCamera(55, 1, 0.2, 6000);
    this.camera.layers.enable(1); // capa 1: vegetación (no se refleja en el agua)

    this.clock = new THREE.Clock();
    this.fps = new FpsMeter();
    this.autoQuality = true;
    this.level = detectLevel(renderer);
    this.q = PRESETS[this.level];
    this.dofEnabled = false;
    this.listeners = new Set();
    this.scenario = null;
    this.controls = null;
    this.elapsed = 0;
    this.autoTimer = 0;

    this._buildComposer();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    renderer.setAnimationLoop(() => this._frame());
  }

  _buildComposer() {
    const composer = new EffectComposer(this.renderer, { frameBufferType: THREE.HalfFloatType });
    this.renderPass = new RenderPass(new THREE.Scene(), this.camera);
    composer.addPass(this.renderPass);

    this.aoPass = new N8AOPostPass(new THREE.Scene(), this.camera, 1, 1);
    Object.assign(this.aoPass.configuration, {
      aoRadius: 2.5, distanceFalloff: 1.0, intensity: 2.2, halfRes: true, color: new THREE.Color(0, 0, 0),
    });
    this.aoPass.setQualityMode('Medium');
    composer.addPass(this.aoPass);

    this.volumetric = new VolumetricLightEffect();
    this.volPass = new EffectPass(this.camera, this.volumetric);
    this.volPass.enabled = false;
    composer.addPass(this.volPass);

    this.dof = new DepthOfFieldEffect(this.camera, { focusDistance: 0.02, focalLength: 0.04, bokehScale: 2.5, height: 540 });
    this.dofPass = new EffectPass(this.camera, this.dof);
    this.dofPass.enabled = false;
    composer.addPass(this.dofPass);

    this.atmosphere = new AtmosphereEffect();
    this.exposure = new ExposureEffect(1);
    this.bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.6, luminanceSmoothing: 0.3, intensity: 0.3, radius: 0.55 });
    this.toneMapping = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
    this.vignette = new VignetteEffect({ offset: 0.3, darkness: 0.45 });
    this.gradePass = new EffectPass(this.camera, this.atmosphere, this.exposure, this.bloom, this.toneMapping, this.vignette);
    composer.addPass(this.gradePass);

    this.smaa = new SMAAEffect({ preset: SMAAPreset.HIGH });
    this.smaaPass = new EffectPass(this.camera, this.smaa);
    composer.addPass(this.smaaPass);
    this.composer = composer;
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(type, data) { for (const fn of this.listeners) fn(type, data); }

  setLevel(level, { auto = false } = {}) {
    if (level === 'auto') { this.autoQuality = true; level = detectLevel(this.renderer); }
    else if (!auto) this.autoQuality = false;
    this.level = level;
    this.q = PRESETS[level];
    this.applyQuality();
    this.emit('quality', { level, auto: this.autoQuality });
  }

  applyQuality() {
    const q = this.q;
    const dpr = Math.min(window.devicePixelRatio || 1, q.pixelRatio);
    this.renderer.setPixelRatio(dpr);
    this.aoPass.enabled = q.ao;
    if (q.ao) this.aoPass.setQualityMode(q.aoMode);
    this.bloom.blendMode.opacity.value = q.bloom ? 1 : 0;
    this.smaa.applyPreset(SMAAPreset[q.smaa]);
    this.dofPass.enabled = this.dofEnabled;
    if (q.volSteps > 0) this.volumetric.setSteps(q.volSteps);
    this.scenario?.applyQuality?.(q, this.level);
    this.resize();
  }

  setDof(on) { this.dofEnabled = on; this.dofPass.enabled = on; }

  /** Compensación de exposición en pasos (EV) sobre la exposición del escenario. */
  setExposureEV(ev) { this.exposureEV = ev; this._applyExposure(); }
  _applyExposure() {
    this.exposure.exposure = (this.baseExposure ?? 1) * Math.pow(2, (this.exposureEV ?? 0) + (this.scenario?.autoEV ?? 0));
  }

  /** Enfoque manual a una distancia (m) delante de la cámara; null vuelve al enfoque automático. */
  setFocus(dist, bokeh) {
    this.focusDistance = dist;
    if (bokeh != null) this.dof.bokehScale = bokeh;
  }

  /** Mueve el sol del escenario (si lo admite) y actualiza niebla y luz volumétrica. */
  setSunElevation(deg, regenerate = true, az = undefined) {
    const s = this.scenario;
    if (!s?.setSunElevation) return;
    s.sunElevation = deg;
    s.setSunElevation(deg, regenerate, az);
    if (s.atmosphere) this.atmosphere.configure(s.atmosphere);
    if (s.volumetric) this.volumetric.configure(s.volumetric);
    this._applyExposure();
  }

  /**
   * Ciclo día/noche: el sol recorre su arco (un día en `period` segundos), con la luna de noche.
   * Empieza en la hora original del escenario, del lado de la mañana o de la tarde según tod.side.
   */
  setCycle(on, period = 180) {
    const tod = this.scenario?.timeOfDay;
    if (!tod) { this.cycle = null; return; }
    if (on) {
      const maxE = tod.maxElev ?? 55;
      const a = Math.asin(THREE.MathUtils.clamp((this.scenario.sunElevation ?? tod.value) / maxE, -1, 1));
      this.cycle = { theta: tod.side === 'pm' ? Math.PI - a : a, period, maxE, regen: 0 };
    } else if (this.cycle) {
      this.cycle = null;
      this.setSunElevation(this.scenario.sunElevation, true, this.scenario.sunAz);
    }
    this.emit('cycle', !!this.cycle);
  }

  _updateCycle(dt) {
    const c = this.cycle, s = this.scenario;
    if (!c || !s?.timeOfDay) return;
    c.theta = (c.theta + (dt * Math.PI * 2) / c.period) % (Math.PI * 2);
    const deg = c.maxE * Math.sin(c.theta);
    // de este a oeste durante el día; de noche sigue avanzando (la luna va en el lado opuesto)
    const az = (s.timeOfDay.az ?? 0) + (c.theta / Math.PI - 0.5) * 110;
    s.sunAz = az;
    c.regen -= dt;
    const regen = c.regen <= 0;
    if (regen) c.regen = 0.4;
    this.setSunElevation(deg, regen, az);
    this.emit('sun', deg);
  }

  /** Renderiza un cuadro (opcionalmente a mayor resolución) y lo devuelve como PNG. */
  async capture(scale = 1) {
    const r = this.renderer;
    const prev = r.getPixelRatio();
    if (scale > 1) {
      const maxW = 7680;
      r.setPixelRatio(Math.min(prev * scale, maxW / window.innerWidth));
      this.resize();
    }
    this.renderer.info.reset();
    this.camera.updateMatrixWorld();
    this.atmosphere.updateCamera(this.camera);
    this.renderer.shadowMap.needsUpdate = true;
    this.scenario?.update?.(0, this.elapsed, this.camera);
    this.composer.render(0);
    const blob = await new Promise((res) => this.canvas.toBlob(res, 'image/png'));
    if (scale > 1) { r.setPixelRatio(prev); this.resize(); }
    return blob;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    const pr = this.renderer.getPixelRatio();
    this.composer.setSize(w, h, false);
    this.aoPass.setSize(Math.round(w * pr), Math.round(h * pr));
    this.scenario?.resize?.(w * pr, h * pr);
  }

  async load(def, onProgress) {
    this.unload();
    const scenario = await def.create({ engine: this, renderer: this.renderer, camera: this.camera, onProgress, quality: this.q, level: this.level });
    this.scenario = scenario;
    this.renderPass.mainScene = scenario.scene;
    this.renderPass.scene = scenario.scene;
    // plano lejano por escenario (paisajes de varios kilómetros)
    this.camera.far = scenario.cameraFar ?? 6000;
    this.camera.updateProjectionMatrix();
    this.aoPass.scene = scenario.scene;
    Object.assign(this.aoPass.configuration, { aoRadius: 2.5, distanceFalloff: 1.0, intensity: 2.2 }, scenario.ao ?? {});
    this.dofPass.mainScene = scenario.scene;
    this.baseExposure = scenario.exposure ?? 1;
    this.exposureEV = 0;
    this.cycle = null;
    this.exposure.exposure = this.baseExposure;
    this.focusDistance = null;
    this.bloom.intensity = scenario.bloom ?? 0.6;
    this.atmosphere.configure(scenario.atmosphere ?? { enabled: false });
    if (scenario.volumetric) this.volumetric.configure(scenario.volumetric);
    this.volPass.enabled = false; // se activa cuando exista el mapa de sombras
    this.applyQuality();
    // compilar shaders antes del primer cuadro visible
    await this.renderer.compileAsync(scenario.scene, this.camera);
    this.fps.reset();
    this.autoTimer = 0;
    return scenario;
  }

  unload() {
    if (!this.scenario) return;
    this.scenario.dispose?.();
    this.scenario.scene.traverse((o) => {
      o.geometry?.dispose?.();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
        m.dispose();
      }
    });
    this.scenario = null;
    this.renderPass.mainScene = this.renderPass.scene = new THREE.Scene();
  }

  /** Mantiene el frustum de sombras alrededor de la cámara, alineado a texel para evitar parpadeo. */
  _updateShadows() {
    const s = this.scenario;
    const light = s?.sun;
    if (!light) return;
    const cam = this.camera;
    const fwd = new THREE.Vector3();
    cam.getWorldDirection(fwd);
    fwd.y = 0; fwd.normalize();
    const range = s.shadowRange ?? 120;
    const focus = cam.position.clone().addScaledVector(fwd, range * 0.45);
    const texel = (range * 2) / light.shadow.mapSize.x;
    // Alineación en el espacio de la luz
    const lightRot = new THREE.Matrix4().lookAt(new THREE.Vector3(), s.sunDir.clone().negate(), new THREE.Vector3(0, 1, 0));
    const inv = lightRot.clone().invert();
    focus.applyMatrix4(inv);
    focus.x = Math.round(focus.x / texel) * texel;
    focus.y = Math.round(focus.y / texel) * texel;
    focus.applyMatrix4(lightRot);
    light.target.position.copy(focus);
    light.position.copy(focus).addScaledVector(s.sunDir, 400);
    light.target.updateMatrixWorld();
    light.updateMatrixWorld();
    const sc = light.shadow.camera;
    if (sc.right !== range) {
      sc.left = -range; sc.right = range; sc.top = range; sc.bottom = -range;
      sc.near = 1; sc.far = 900; sc.updateProjectionMatrix();
    }
  }

  _frame() {
    const dt = Math.min(this.clock.getDelta(), 0.1);
    this.elapsed += dt;
    if (!this.scenario) return;
    this.renderer.info.reset();
    this.controls?.update(dt);
    this._updateCycle(dt);
    this.scenario.update?.(dt, this.elapsed, this.camera);
    this._updateShadows();
    this.camera.updateMatrixWorld();
    if (this.focusDistance != null && this.dofPass.enabled) {
      this.dof.target = this.camera.getWorldDirection(this._focusTarget ??= new THREE.Vector3()).multiplyScalar(this.focusDistance).add(this.camera.position);
    }
    this.atmosphere.updateCamera(this.camera);
    const s = this.scenario;
    const volOn = !!s.volumetric && this.q.volSteps > 0;
    this.volPass.enabled = volOn && this.volumetric.updateFrame(this.camera, s.sun, this.elapsed);
    s.volumetricActive = this.volPass.enabled;
    // sin volumétrica (calidad baja) se usa la niebla analítica de respaldo
    this.atmosphere.uniforms.get('uEnabled').value = s.atmosphere && s.atmosphere.enabled !== false && !(this.volPass.enabled && s.atmosphere.fallbackOnly) ? 1 : 0;
    this.renderer.shadowMap.needsUpdate = true;
    this.composer.render(dt);

    if (this.fps.tick(dt)) {
      this.emit('fps', this.fps.fps);
      this._autoAdjust(dt);
    }
  }

  _autoAdjust() {
    if (!this.autoQuality || document.hidden) return;
    this.autoTimer++;
    const next = adaptLevel(this.level, this.fps.average(6), { ticks: this.autoTimer, raised: this._raised });
    if (next) {
      if (LEVELS.indexOf(next) > LEVELS.indexOf(this.level)) this._raised = true;
      this.setLevel(next, { auto: true });
      this.fps.reset(); this.autoTimer = 0;
      rememberLevel(this.gpu ??= gpuName(this.renderer), next);
    }
  }
}
