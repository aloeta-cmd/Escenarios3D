import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const ease = (t) => t * t * (3 - 2 * t);

/** Controlador de cámara con tres modos: órbita, recorrido (primera persona) y cinemático. */
export class CameraRig {
  constructor(engine, dom, ui) {
    this.engine = engine;
    this.camera = engine.camera;
    this.dom = dom;
    this.ui = ui;
    this.mode = null;
    this.scenario = null;

    this.orbit = new OrbitControls(this.camera, dom);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.06;
    this.orbit.maxPolarAngle = Math.PI * 0.495;
    this.orbit.minDistance = 3;
    this.orbit.maxDistance = 600;
    this.orbit.enabled = false;

    // Primera persona
    this.yaw = 0; this.pitch = 0;
    this.keys = new Set();
    this.velocity = new THREE.Vector3();
    this.locked = false;
    this.touchMove = null; this.touchLook = null;
    this.moveVec = new THREE.Vector2();
    this.eyeHeight = 1.7;

    // Cinemático
    this.shotIndex = 0; this.shotTime = 0;

    this._bind();
  }

  _bind() {
    const dom = this.dom;
    addEventListener('keydown', (e) => {
      if (e.target.closest?.('select,input')) return;
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    dom.addEventListener('click', () => {
      if (this.mode === 'walk' && !matchMedia('(pointer: coarse)').matches && !this.locked) {
        dom.requestPointerLock?.();
      }
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === dom;
      this.ui?.onLock?.(this.locked);
    });
    addEventListener('mousemove', (e) => {
      if (this.mode !== 'walk' || !this.locked) return;
      this._look(e.movementX, e.movementY, 0.0022);
    });

    // Táctil: mitad izquierda = mover, mitad derecha = mirar
    dom.addEventListener('touchstart', (e) => {
      if (this.mode !== 'walk') return;
      for (const t of e.changedTouches) {
        if (t.clientX < innerWidth * 0.45 && !this.touchMove) this.touchMove = { id: t.identifier, x: t.clientX, y: t.clientY };
        else if (!this.touchLook) this.touchLook = { id: t.identifier, x: t.clientX, y: t.clientY };
      }
      e.preventDefault();
    }, { passive: false });
    dom.addEventListener('touchmove', (e) => {
      if (this.mode !== 'walk') return;
      for (const t of e.changedTouches) {
        if (this.touchMove?.id === t.identifier) {
          this.moveVec.set((t.clientX - this.touchMove.x) / 60, (t.clientY - this.touchMove.y) / 60).clampLength(0, 1);
        } else if (this.touchLook?.id === t.identifier) {
          this._look(t.clientX - this.touchLook.x, t.clientY - this.touchLook.y, 0.005);
          this.touchLook.x = t.clientX; this.touchLook.y = t.clientY;
        }
      }
      e.preventDefault();
    }, { passive: false });
    const end = (e) => {
      for (const t of e.changedTouches) {
        if (this.touchMove?.id === t.identifier) { this.touchMove = null; this.moveVec.set(0, 0); }
        if (this.touchLook?.id === t.identifier) this.touchLook = null;
      }
    };
    dom.addEventListener('touchend', end);
    dom.addEventListener('touchcancel', end);
  }

  _look(dx, dy, s) {
    this.yaw -= dx * s;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * s, -1.45, 1.45);
  }

  setScenario(s) {
    this.scenario = s;
    this.shotIndex = 0; this.shotTime = 0;
  }

  setMode(mode) {
    const s = this.scenario;
    const prev = this.mode;
    this.mode = mode;
    this.orbit.enabled = mode === 'orbit';
    if (document.pointerLockElement) document.exitPointerLock();
    this.engine.setDof(!!this.engine.dofUser);

    if (mode === 'orbit') {
      if (prev !== 'orbit' && s) {
        if (prev == null) {
          this.camera.position.fromArray(s.view.orbitPosition);
        }
        this.orbit.target.fromArray(s.view.orbitTarget);
        if (prev === 'walk' || prev === 'cinematic') {
          // mirar hacia el mismo punto desde donde estaba
          const dir = new THREE.Vector3();
          this.camera.getWorldDirection(dir);
          this.orbit.target.copy(this.camera.position).addScaledVector(dir, 40);
          const h = s.heightAt(this.orbit.target.x, this.orbit.target.z);
          this.orbit.target.y = Math.max(h, this.orbit.target.y);
        }
        this.orbit.update();
      }
    } else if (mode === 'walk') {
      if (prev == null || prev === 'cinematic' || prev === 'orbit') {
        const sp = s.view.spawn;
        this.camera.position.set(sp.position[0], 0, sp.position[2]);
        this.camera.position.y = s.heightAt(sp.position[0], sp.position[2]) + this.eyeHeight;
        this.yaw = sp.yaw; this.pitch = sp.pitch ?? 0;
      }
    } else if (mode === 'cinematic') {
      // ?plano=N&t=0.5 → fija un plano (útil para capturas)
      const qs = new URLSearchParams(location.search);
      this.freeze = qs.has('plano');
      this.shotIndex = Math.min(+(qs.get('plano') ?? 0), (s.shots?.length ?? 1) - 1);
      this.shotTime = (s.shots?.[this.shotIndex]?.duration ?? 0) * +(qs.get('t') ?? 0);
    }
    this.ui?.onMode?.(mode);
  }

  update(dt) {
    const s = this.scenario;
    if (!s) return;
    if (this.mode === 'orbit') {
      this.orbit.update(dt);
      // no atravesar el terreno
      const p = this.camera.position;
      const minY = Math.max(s.heightAt(p.x, p.z), s.waterLevel ?? -Infinity) + 1.2;
      if (p.y < minY) p.y = minY;
    } else if (this.mode === 'walk') {
      this._walk(dt);
    } else if (this.mode === 'cinematic') {
      this._cinematic(dt);
    }
  }

  _walk(dt) {
    const s = this.scenario;
    const k = this.keys;
    const input = new THREE.Vector2(
      (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0),
      (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0),
    );
    if (this.moveVec.lengthSq() > 0) input.copy(this.moveVec);
    const run = k.has('ShiftLeft') || k.has('ShiftRight');
    const speed = (run ? 9 : 3.6) * (s.walkSpeed ?? 1);
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const wish = new THREE.Vector3(input.x * cos + input.y * sin, 0, -input.x * sin + input.y * cos);
    if (wish.lengthSq() > 1) wish.normalize();
    wish.multiplyScalar(speed);
    this.velocity.lerp(wish, 1 - Math.exp(-dt * 10));

    const p = this.camera.position;
    const next = p.clone().addScaledVector(this.velocity, dt);
    const b = s.bounds;
    if (b) { next.x = THREE.MathUtils.clamp(next.x, b[0], b[2]); next.z = THREE.MathUtils.clamp(next.z, b[1], b[3]); }
    const h = s.heightAt(next.x, next.z);
    // no caminar sobre agua profunda ni subir paredes verticales
    const hNow = s.heightAt(p.x, p.z);
    const blocked = (s.waterLevel != null && h < s.waterLevel - 0.6) || (h - hNow) / Math.max(1e-3, next.distanceTo(p)) > 1.6;
    if (!blocked) { p.x = next.x; p.z = next.z; }
    const targetY = s.heightAt(p.x, p.z) + this.eyeHeight;
    const bob = this.velocity.length() > 0.5 ? Math.sin(performance.now() * 0.009) * 0.025 : 0;
    p.y += (targetY + bob - p.y) * (1 - Math.exp(-dt * 12));
    this.camera.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
  }

  _cinematic(dt) {
    const shots = this.scenario.shots;
    if (!shots?.length) return;
    let shot = shots[this.shotIndex];
    if (!this.freeze) this.shotTime += dt;
    if (this.shotTime > shot.duration) {
      this.shotTime = 0;
      this.shotIndex = (this.shotIndex + 1) % shots.length;
      shot = shots[this.shotIndex];
      if (this.shotIndex === 0) this.ui?.onCycle?.(); // se vieron todos los planos
    }
    const t = this.shotTime / shot.duration;
    const e = ease(t);
    const from = new THREE.Vector3().fromArray(shot.from);
    const to = new THREE.Vector3().fromArray(shot.to);
    const pos = from.lerp(to, e);
    const la = new THREE.Vector3().fromArray(shot.lookFrom ?? shot.look);
    const lb = new THREE.Vector3().fromArray(shot.look);
    const look = la.lerp(lb, e);
    this.camera.position.copy(pos);
    this.camera.lookAt(look);
    if (shot.fov) { this.camera.fov = shot.fov; this.camera.updateProjectionMatrix(); }
    // fundido a negro entre planos
    const fade = this.freeze ? 1 : Math.min(1, this.shotTime / 0.8, (shot.duration - this.shotTime) / 0.8);
    this.ui?.setFade?.(1 - Math.max(0, fade));
    // enfoque de profundidad de campo en el punto de interés
    const dof = this.engine.dof;
    if (dof) dof.target = lb;
  }

  resetFov() { this.camera.fov = 55; this.camera.updateProjectionMatrix(); this.ui?.setFade?.(0); }
}
