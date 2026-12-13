import * as THREE from 'three';

/**
 * Reflejo planar horizontal (y = level) para suelos mojados. Se engancha al onBeforeRender
 * de una malla; el render target tiene mipmaps para desenfocar según la rugosidad.
 * El cámara virtual sólo ve la capa 0 (la lluvia y el propio suelo quedan fuera).
 */
export class PlanarReflection {
  constructor({ level = 0, scale = 0.5, layers = [0] } = {}) {
    this.level = level;
    this.scale = scale;
    this.enabled = true;
    this.rt = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.uniforms = {
      uMirror: { value: this.rt.texture },
      uMirrorMatrix: { value: new THREE.Matrix4() },
      uMirrorOn: { value: 1 },
    };
    this.cam = new THREE.PerspectiveCamera();
    this.cam.layers.disableAll();
    for (const l of layers) this.cam.layers.enable(l);
    this._t = {
      normal: new THREE.Vector3(0, 1, 0), mp: new THREE.Vector3(), cp: new THREE.Vector3(), rot: new THREE.Matrix4(),
      look: new THREE.Vector3(), view: new THREE.Vector3(), target: new THREE.Vector3(), plane: new THREE.Plane(),
      clip: new THREE.Vector4(), q: new THREE.Vector4(),
    };
    this.hidden = [];
  }

  setSize(w, h) {
    this.rt.setSize(Math.max(64, Math.round(w * this.scale)), Math.max(64, Math.round(h * this.scale)));
  }

  /**
   * Engancha el render del reflejo a una malla. Sólo se ejecuta una vez por cuadro:
   * hay que llamar a request() en cada actualización (otros pases que vuelvan a dibujar
   * la escena no repiten el reflejo).
   */
  attach(mesh, hide = []) {
    this.hidden = hide;
    this.pending = false;
    mesh.onBeforeRender = (renderer, scene, camera) => {
      if (!this.pending || camera === this.cam) return;
      this.pending = false;
      this.render(renderer, scene, camera);
    };
  }

  request() { this.pending = true; }

  render(renderer, scene, camera) {
    this.uniforms.uMirrorOn.value = this.enabled ? 1 : 0;
    if (!this.enabled) return;
    const t = this._t;
    t.mp.set(camera.position.x, this.level, camera.position.z);
    t.cp.setFromMatrixPosition(camera.matrixWorld);
    t.view.subVectors(t.mp, t.cp);
    if (t.view.dot(t.normal) > 0) return;
    t.view.reflect(t.normal).negate().add(t.mp);
    t.rot.extractRotation(camera.matrixWorld);
    t.look.set(0, 0, -1).applyMatrix4(t.rot).add(t.cp);
    t.target.subVectors(t.mp, t.look).reflect(t.normal).negate().add(t.mp);
    const vc = this.cam;
    vc.position.copy(t.view);
    vc.up.set(0, 1, 0).applyMatrix4(t.rot).reflect(t.normal);
    vc.lookAt(t.target);
    vc.near = camera.near; vc.far = camera.far;
    vc.updateMatrixWorld();
    vc.projectionMatrix.copy(camera.projectionMatrix);
    const tm = this.uniforms.uMirrorMatrix.value;
    tm.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    tm.multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);
    t.plane.setFromNormalAndCoplanarPoint(t.normal, t.mp);
    t.plane.applyMatrix4(vc.matrixWorldInverse);
    t.clip.set(t.plane.normal.x, t.plane.normal.y, t.plane.normal.z, t.plane.constant);
    const pm = vc.projectionMatrix.elements;
    t.q.set((Math.sign(t.clip.x) + pm[8]) / pm[0], (Math.sign(t.clip.y) + pm[9]) / pm[5], -1, (1 + pm[10]) / pm[14]);
    t.clip.multiplyScalar(2 / t.clip.dot(t.q));
    pm[2] = t.clip.x; pm[6] = t.clip.y; pm[10] = t.clip.z + 1; pm[14] = t.clip.w;
    vc.projectionMatrixInverse.copy(vc.projectionMatrix).invert();

    const prev = renderer.getRenderTarget();
    const vis = this.hidden.map((o) => o.visible);
    this.hidden.forEach((o) => { o.visible = false; });
    renderer.setRenderTarget(this.rt);
    renderer.state.buffers.depth.setMask(true);
    renderer.clear();
    renderer.render(scene, vc);
    renderer.setRenderTarget(prev);
    this.hidden.forEach((o, i) => { o.visible = vis[i]; });
  }

  dispose() { this.rt.dispose(); }
}
