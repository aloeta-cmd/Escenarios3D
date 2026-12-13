import * as THREE from 'three';
import { createWaterNormalTexture } from '../../core/textures.js';

/**
 * Océano: malla polar que sigue a la cámara (LOD implícito), olas de Gerstner,
 * reflejo planar, fresnel, brillo del sol, transparencia según profundidad y espuma en la orilla.
 */
export class Ocean extends THREE.Mesh {
  constructor({ heightTexture, heightBounds, sunDir, sunColor, ambient, level = 0, reflectionScale = 0.5 }) {
    const geo = Ocean.polarGrid(180, 150, 0.6, 7000);
    const normalMap = createWaterNormalTexture(256);
    const uniforms = {
      uTime: { value: 0 },
      uMirror: { value: null },
      uTexMatrix: { value: new THREE.Matrix4() },
      uNormalMap: { value: normalMap },
      uHeight: { value: heightTexture },
      uHB: { value: new THREE.Vector4(heightBounds[0], heightBounds[1], heightBounds[2], heightBounds[3]) },
      uLevel: { value: level },
      uSunDir: { value: sunDir.clone().normalize() },
      uSunColor: { value: sunColor.clone() },
      uAmbient: { value: ambient.clone() },
      uDeep: { value: new THREE.Color(0.004, 0.028, 0.045) },
      uShallow: { value: new THREE.Color(0.03, 0.2, 0.2) },
      uUseMirror: { value: 1 },
      uSkyRefl: { value: new THREE.Color(0.5, 0.45, 0.5) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: true,
    });
    super(geo, mat);
    this.frustumCulled = false;
    this.renderOrder = 1;
    this.level = level;
    this.uniforms = uniforms;
    this.reflectionScale = reflectionScale;
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 0 });
    this.rt.texture.generateMipmaps = false;
    uniforms.uMirror.value = this.rt.texture;
    this.virtualCamera = new THREE.PerspectiveCamera();
    this.virtualCamera.layers.set(0);
    this._tmp = {
      plane: new THREE.Plane(), normal: new THREE.Vector3(0, 1, 0), mirrorPos: new THREE.Vector3(),
      camPos: new THREE.Vector3(), rot: new THREE.Matrix4(), lookAt: new THREE.Vector3(), clip: new THREE.Vector4(),
      view: new THREE.Vector3(), target: new THREE.Vector3(), q: new THREE.Vector4(),
    };
  }

  static polarGrid(radial, rings, r0, r1) {
    const pos = [];
    pos.push(0, 0, 0);
    for (let j = 1; j <= rings; j++) {
      const t = j / rings;
      const r = r0 * Math.pow(r1 / r0, t) - r0 * (1 - t);
      for (let i = 0; i < radial; i++) {
        const a = (i / radial) * Math.PI * 2;
        pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
      }
    }
    const idx = [];
    for (let i = 0; i < radial; i++) idx.push(0, 1 + ((i + 1) % radial), 1 + i);
    for (let j = 0; j < rings - 1; j++) {
      const a0 = 1 + j * radial, b0 = 1 + (j + 1) * radial;
      for (let i = 0; i < radial; i++) {
        const i1 = (i + 1) % radial;
        idx.push(a0 + i, a0 + i1, b0 + i, a0 + i1, b0 + i1, b0 + i);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    return g;
  }

  setSize(w, h) {
    const s = this.reflectionScale;
    this.rt.setSize(Math.max(64, Math.round(w * s)), Math.max(64, Math.round(h * s)));
  }

  update(time, camera) {
    this.uniforms.uTime.value = time;
    const snap = 4;
    this.position.set(Math.round(camera.position.x / snap) * snap, this.level, Math.round(camera.position.z / snap) * snap);
  }

  onBeforeRender(renderer, scene, camera) {
    if (!this.uniforms.uUseMirror.value) return;
    const t = this._tmp;
    t.mirrorPos.set(camera.position.x, this.level, camera.position.z);
    t.camPos.setFromMatrixPosition(camera.matrixWorld);
    t.view.subVectors(t.mirrorPos, t.camPos);
    if (t.view.dot(t.normal) > 0) return;
    t.view.reflect(t.normal).negate().add(t.mirrorPos);
    t.rot.extractRotation(camera.matrixWorld);
    t.lookAt.set(0, 0, -1).applyMatrix4(t.rot).add(t.camPos);
    t.target.subVectors(t.mirrorPos, t.lookAt).reflect(t.normal).negate().add(t.mirrorPos);
    const vc = this.virtualCamera;
    vc.position.copy(t.view);
    vc.up.set(0, 1, 0).applyMatrix4(t.rot).reflect(t.normal);
    vc.lookAt(t.target);
    vc.far = camera.far; vc.near = camera.near;
    vc.updateMatrixWorld();
    vc.projectionMatrix.copy(camera.projectionMatrix);

    const tm = this.uniforms.uTexMatrix.value;
    tm.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    tm.multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);

    // plano de recorte oblicuo
    t.plane.setFromNormalAndCoplanarPoint(t.normal, t.mirrorPos.clone().setY(this.level - 0.6));
    t.plane.applyMatrix4(vc.matrixWorldInverse);
    t.clip.set(t.plane.normal.x, t.plane.normal.y, t.plane.normal.z, t.plane.constant);
    const pm = vc.projectionMatrix.elements;
    t.q.x = (Math.sign(t.clip.x) + pm[8]) / pm[0];
    t.q.y = (Math.sign(t.clip.y) + pm[9]) / pm[5];
    t.q.z = -1;
    t.q.w = (1 + pm[10]) / pm[14];
    t.clip.multiplyScalar(2 / t.clip.dot(t.q));
    pm[2] = t.clip.x; pm[6] = t.clip.y; pm[10] = t.clip.z + 1; pm[14] = t.clip.w;
    vc.projectionMatrixInverse.copy(vc.projectionMatrix).invert();

    const prevRT = renderer.getRenderTarget();
    const prevXr = renderer.xr.enabled;
    renderer.xr.enabled = false;
    this.visible = false;
    renderer.setRenderTarget(this.rt);
    renderer.state.buffers.depth.setMask(true);
    if (renderer.autoClear === false) renderer.clear();
    renderer.render(scene, vc);
    this.visible = true;
    renderer.xr.enabled = prevXr;
    renderer.setRenderTarget(prevRT);
  }

  dispose() {
    this.rt.dispose();
    this.uniforms.uNormalMap.value.dispose();
  }
}

const COMMON = /* glsl */`
  uniform float uTime;
  uniform sampler2D uHeight;
  uniform vec4 uHB; // minX, minZ, sizeX, sizeZ
  uniform float uLevel;
  float terrainH(vec2 p) {
    vec2 uv = (p - uHB.xy) / uHB.zw;
    if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return -40.0;
    return texture2D(uHeight, uv).r;
  }
`;

const VERT = /* glsl */`
  ${COMMON}
  uniform mat4 uTexMatrix;
  varying vec4 vMirror;
  varying vec3 vWPos;
  varying vec3 vWaveN;
  varying float vDepth;
  varying float vCrest;
  varying float vDist;

  vec3 gerstner(vec4 w, vec2 p, inout vec3 T, inout vec3 B) {
    float k = 6.2831853 / w.w;
    float c = sqrt(9.8 / k);
    vec2 d = normalize(w.xy);
    float f = k * (dot(d, p) - c * uTime);
    float a = w.z / k;
    float sf = sin(f), cf = cos(f);
    T += vec3(-d.x * d.x * w.z * sf, d.x * w.z * cf, -d.x * d.y * w.z * sf);
    B += vec3(-d.x * d.y * w.z * sf, d.y * w.z * cf, -d.y * d.y * w.z * sf);
    return vec3(d.x * a * cf, a * sf, d.y * a * cf);
  }

  void main() {
    vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
    float depth = uLevel - terrainH(wp.xz);
    float dist = distance(wp.xz, cameraPosition.xz);
    // atenuar olas en aguas someras y a lo lejos (anti-aliasing geométrico)
    float shallow = mix(0.25, 1.0, smoothstep(0.5, 9.0, depth));
    float far = 1.0 - smoothstep(600.0, 2500.0, dist);
    vec3 T = vec3(1.0, 0.0, 0.0), B = vec3(0.0, 0.0, 1.0);
    vec3 disp = vec3(0.0);
    float s = shallow * far;
    disp += gerstner(vec4(-1.0, 0.25, 0.07 * s, 64.0), wp.xz, T, B);
    disp += gerstner(vec4(-0.9, -0.35, 0.08 * s, 37.0), wp.xz, T, B);
    disp += gerstner(vec4(-1.0, 0.6, 0.09 * s, 21.0), wp.xz, T, B);
    float nearW = s * (1.0 - smoothstep(150.0, 500.0, dist));
    disp += gerstner(vec4(-0.7, -0.8, 0.1 * nearW, 11.0), wp.xz, T, B);
    disp += gerstner(vec4(-1.0, 0.1, 0.08 * nearW, 6.3), wp.xz, T, B);
    disp += gerstner(vec4(-0.4, 1.0, 0.07 * nearW, 3.7), wp.xz, T, B);
    vec3 dp = wp + disp;
    vWaveN = normalize(cross(B, T));
    vCrest = disp.y;
    vDepth = depth;
    vDist = dist;
    vWPos = dp;
    vMirror = uTexMatrix * vec4(wp.x, uLevel, wp.z, 1.0);
    gl_Position = projectionMatrix * viewMatrix * vec4(dp, 1.0);
  }
`;

const FRAG = /* glsl */`
  ${COMMON}
  uniform sampler2D uMirror;
  uniform sampler2D uNormalMap;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uAmbient;
  uniform vec3 uDeep;
  uniform vec3 uShallow;
  uniform float uUseMirror;
  uniform vec3 uSkyRefl;
  varying vec4 vMirror;
  varying vec3 vWPos;
  varying vec3 vWaveN;
  varying float vDepth;
  varying float vCrest;
  varying float vDist;

  void main() {
    vec3 V = normalize(cameraPosition - vWPos);
    vec2 p = vWPos.xz;
    float t = uTime;
    vec4 a = texture2D(uNormalMap, p * 0.021 + t * vec2(0.009, 0.004));
    vec4 b = texture2D(uNormalMap, p * 0.047 + t * vec2(-0.012, 0.010));
    vec4 c = texture2D(uNormalMap, p * 0.13 + t * vec2(0.021, -0.026));
    vec4 d = texture2D(uNormalMap, p * 0.33 + t * vec2(-0.043, 0.037));
    vec2 dn = (a.xy * 2.0 - 1.0) + (b.xy * 2.0 - 1.0) * 0.8 + (c.xy * 2.0 - 1.0) * 0.55 + (d.xy * 2.0 - 1.0) * 0.35;
    float detail = 0.42 / (1.0 + vDist * 0.004);
    vec3 N = normalize(vWaveN + vec3(dn.x, 0.0, dn.y) * detail);
    if (dot(N, V) < 0.02) N = normalize(N + V * (0.02 - dot(N, V)));

    float NdV = clamp(dot(N, V), 0.0, 1.0);
    float F = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);

    // reflejo
    vec3 refl;
    if (uUseMirror > 0.5) {
      vec2 ruv = vMirror.xy / vMirror.w + N.xz * 0.07 / (1.0 + vDist * 0.0015);
      refl = texture2D(uMirror, clamp(ruv, 0.001, 0.999)).rgb;
    } else {
      refl = mix(uSkyRefl, uSunColor * 0.6, pow(max(dot(reflect(-V, N), uSunDir), 0.0), 6.0));
    }

    // brillo especular del sol (dos lóbulos)
    vec3 H = normalize(V + uSunDir);
    float NdH = max(dot(N, H), 0.0);
    float spec = pow(NdH, 1400.0) * 90.0 + pow(NdH, 180.0) * 2.0;
    vec3 sunSpec = uSunColor * spec * smoothstep(-0.02, 0.05, uSunDir.y);

    // cuerpo del agua: absorción por profundidad + dispersión
    float depth = max(vDepth, 0.0);
    vec3 body = mix(uShallow, uDeep, 1.0 - exp(-depth * 0.16));
    vec3 lit = body * (uAmbient * 1.3 + uSunColor * 0.25);
    // dispersión subsuperficial en crestas a contraluz
    float sss = pow(max(dot(V, -uSunDir) * 0.5 + 0.5, 0.0), 4.0) * smoothstep(-0.2, 0.9, vCrest);
    lit += uShallow * uSunColor * sss * 1.4;

    vec3 col = mix(lit, refl, F) + sunSpec;

    // espuma de orilla: bandas que avanzan hacia la playa + ruido
    float foamN = texture2D(uNormalMap, p * 0.09 + t * vec2(-0.02, 0.01)).a;
    float foamN2 = texture2D(uNormalMap, p * 0.31 - t * vec2(0.03, 0.02)).a;
    float shore = 1.0 - smoothstep(0.0, 1.8, depth);
    float bands = sin(depth * 4.0 + t * 1.3 + foamN * 6.0) * 0.5 + 0.5;
    float foam = shore * smoothstep(0.35, 0.85, bands * 0.6 + foamN2 * 0.7) ;
    foam += (1.0 - smoothstep(0.0, 0.35, depth)) * smoothstep(0.3, 0.7, foamN2);
    // crestas
    foam = clamp(foam, 0.0, 1.0) * (1.0 - smoothstep(200.0, 900.0, vDist));
    vec3 foamCol = vec3(0.92) * (uAmbient * 1.4 + uSunColor * max(dot(N, uSunDir), 0.0) * 0.9 + uSunColor * 0.15);
    col = mix(col, foamCol, foam * 0.9);

    // transparencia en aguas someras
    float alpha = 1.0 - exp(-depth * 1.4 / max(NdV, 0.2));
    alpha = clamp(max(alpha, F * 0.9), 0.0, 1.0);
    alpha = max(alpha, foam);
    alpha *= smoothstep(-0.05, 0.12, vDepth);

    gl_FragColor = vec4(col, alpha);
  }
`;
