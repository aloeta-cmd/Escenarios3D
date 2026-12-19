import * as THREE from 'three';
import { addWorldVaryings } from '../../core/materials.js';

/**
 * Cáusticas: red de líneas brillantes de dos capas de celdas de Voronoi animadas (borde F2 − F1),
 * con un ligero desfase por canal (dispersión). Uniformes compartidos por todos los materiales.
 */
export const CAUSTICS_GLSL = /* glsl */`
  uniform float uCTime, uCStrength, uSurfaceY;
  uniform vec3 uCSunCol, uCSunDir;
  vec2 cHash(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
  float cEdge(vec2 p, float t) {
    vec2 i = floor(p), f = fract(p);
    float d1 = 8.0, d2 = 8.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = cHash(i + g);
      o = 0.5 + 0.42 * sin(t + 6.2831 * o);
      float d = length(g + o - f);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    return d2 - d1;
  }
  float cLayer(vec2 p, float t) {
    float e = cEdge(p, t);
    return pow(1.0 - smoothstep(0.0, 0.22, e), 3.0);
  }
  vec3 caustics(vec3 wp, vec3 n) {
    // proyección a lo largo de la luz: la red se desplaza con la profundidad
    float depth = max(uSurfaceY - wp.y, 0.0);
    vec2 p = (wp.xz - uCSunDir.xz / max(uCSunDir.y, 0.2) * wp.y) * 0.55;
    float t = uCTime * 0.9;
    vec2 w = vec2(sin(p.y * 0.7 + t * 0.6), cos(p.x * 0.6 - t * 0.5)) * 0.35;
    vec3 c;
    c.r = cLayer(p + w, t) * cLayer(p * 0.73 + w * 1.3 + 4.1, t * 1.1 + 1.0);
    c.g = cLayer(p + w + 0.012, t) * cLayer(p * 0.73 + w * 1.3 + 4.11, t * 1.1 + 1.0);
    c.b = cLayer(p + w + 0.024, t) * cLayer(p * 0.73 + w * 1.3 + 4.12, t * 1.1 + 1.0);
    c = sqrt(c) * 1.6;
    float facing = max(dot(n, uCSunDir), 0.0);
    // con la profundidad las cáusticas se desenfocan y se apagan
    float fade = exp(-depth * 0.045) * smoothstep(0.5, 2.5, depth);
    return c * facing * fade * uCSunCol * uCStrength;
  }
`;

export const causticUniforms = {
  uCTime: { value: 0 }, uCStrength: { value: 1 }, uSurfaceY: { value: 0 },
  uCSunCol: { value: new THREE.Color(1, 1, 1) }, uCSunDir: { value: new THREE.Vector3(0, 1, 0) },
};

/**
 * Añade cáusticas (luz directa extra, solo donde llega el sol según el mapa de sombras) a un material
 * estándar ya preparado con addWorldVaryings. Se llama dentro de onBeforeCompile.
 */
export function injectCaustics(shader) {
  Object.assign(shader.uniforms, causticUniforms);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${CAUSTICS_GLSL}`)
    .replace('#include <lights_fragment_end>', /* glsl */`#include <lights_fragment_end>
      {
        float cSh = 1.0;
        #if NUM_DIR_LIGHT_SHADOWS > 0 && defined( USE_SHADOWMAP )
          DirectionalLightShadow dls = directionalLightShadows[0];
          cSh = getShadow(directionalShadowMap[0], dls.shadowMapSize, dls.shadowIntensity, dls.shadowBias, dls.shadowRadius, vDirectionalShadowCoord[0]);
        #endif
        reflectedLight.directDiffuse += diffuseColor.rgb * caustics(vWPos, normalize(vWNrm)) * cSh;
      }`);
}

/** Envuelve un material estándar cualquiera (p. ej. de un glTF) para que reciba cáusticas. */
export function withCaustics(mat, key) {
  mat.onBeforeCompile = (shader) => { addWorldVaryings(shader, { instanced: true }); injectCaustics(shader); };
  mat.customProgramCacheKey = () => 'caustics-' + key;
  return mat;
}

/**
 * Superficie vista desde abajo: dentro de la ventana de Snell (≈ 48,6° del cénit) se ve el cielo
 * refractado y el sol; fuera, la reflexión total interna devuelve el azul del fondo.
 */
export function createSurface({ size = 1200, y = 0, sunDir, deepColor }) {
  const geo = new THREE.PlaneGeometry(size, size, 1, 1);
  geo.rotateX(Math.PI / 2); // normal hacia abajo
  const uniforms = {
    uTime: { value: 0 }, uSunDir: { value: sunDir }, uDeep: { value: deepColor.clone() },
    uSky: { value: new THREE.Color(0.75, 0.95, 1.1) }, uSunCol: { value: new THREE.Color(1, 0.97, 0.9) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, side: THREE.DoubleSide, depthWrite: true,
    vertexShader: /* glsl */`
      varying vec3 vW;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform vec3 uSunDir, uDeep, uSky, uSunCol;
      varying vec3 vW;
      vec2 wv(vec2 p, float t) {
        // pendiente de la superficie: suma de ondas
        vec2 g = vec2(0.0);
        g += vec2(0.8, 0.6) * cos(dot(p, vec2(0.8, 0.6)) * 0.9 + t * 1.3) * 0.045;
        g += vec2(-0.5, 0.86) * cos(dot(p, vec2(-0.5, 0.86)) * 1.7 + t * 1.9) * 0.03;
        g += vec2(0.95, -0.3) * cos(dot(p, vec2(0.95, -0.3)) * 3.1 + t * 2.6) * 0.02;
        g += vec2(-0.2, -0.98) * cos(dot(p, vec2(-0.2, -0.98)) * 5.3 + t * 3.4) * 0.014;
        return g;
      }
      void main() {
        vec3 V = normalize(vW - cameraPosition);           // del ojo a la superficie (hacia arriba)
        vec2 g = wv(vW.xz, uTime);
        vec3 N = normalize(vec3(-g.x, -1.0, -g.y));        // normal hacia el agua
        vec3 T = refract(V, N, 1.333);                    // agua → aire
        float dist = length(vW - cameraPosition);
        vec3 col;
        if (dot(T, T) < 1e-4) {
          // reflexión total interna: azul del fondo
          col = uDeep * (0.55 + 0.2 * g.x);
        } else {
          float f = pow(1.0 - max(dot(-V, N), 0.0), 5.0);
          vec3 sky = mix(uSky * 0.35, uSky * 0.7, T.y);
          float s = max(dot(T, uSunDir), 0.0);
          sky += uSunCol * (pow(s, 600.0) * 60.0 + pow(s, 24.0) * 1.2);
          col = mix(sky, uDeep * 0.6, clamp(f * 0.6 + smoothstep(0.85, 1.0, 1.0 - T.y) * 0.8, 0.0, 1.0));
          col *= 0.8 + 0.5 * smoothstep(0.02, 0.06, length(g)); // las crestas de las olas brillan más
        }
        // la propia agua entre la cámara y la superficie
        col = mix(col, uDeep, 1.0 - exp(-dist * 0.03));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = y;
  mesh.userData.uniforms = uniforms;
  mesh.onBeforeRender = (_r, _s, cam) => { mesh.position.x = cam.position.x; mesh.position.z = cam.position.z; mesh.updateMatrixWorld(); };
  return mesh;
}

/**
 * Lámina invisible bajo la superficie que solo proyecta sombra: su patrón animado (manchas de las olas
 * que enfocan y desenfocan la luz) produce los haces de luz en la niebla volumétrica y el moteado del fondo.
 */
export function createLightCaster({ size = 400, y = -0.6 }) {
  const geo = new THREE.PlaneGeometry(size, size);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  mat.shadowSide = THREE.DoubleSide; // si no, el pase de sombras dibujaría solo la cara trasera
  const uniforms = { uTime: { value: 0 } };
  const depthMat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      varying vec2 vP;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform float uTime; varying vec2 vP;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        vec2 p = vP * 0.32;
        float t = uTime * 0.25;
        float v = n(p + vec2(t, t * 0.6)) * 0.6 + n(p * 2.3 - vec2(t * 0.8, -t)) * 0.4;
        // franjas alargadas: los haces se alinean un poco con las olas
        v += 0.18 * sin(vP.x * 0.7 + vP.y * 0.25 + uTime * 0.6);
        if (v > 0.58) discard;   // por los huecos pasa la luz
        gl_FragColor = vec4(1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = y;
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.customDepthMaterial = depthMat;
  mesh.frustumCulled = false;
  mesh.renderOrder = -5;
  mesh.userData.uniforms = uniforms;
  mesh.follow = (cam) => { mesh.position.x = Math.round(cam.position.x / 4) * 4; mesh.position.z = Math.round(cam.position.z / 4) * 4; };
  return mesh;
}

/** Entorno submarino para la IBL: claro y cian arriba, azul profundo en el horizonte y casi negro abajo. */
export function createWaterEnv(renderer, { top, horizon, bottom }) {
  const scene = new THREE.Scene();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { uTop: { value: top }, uHor: { value: horizon }, uBot: { value: bottom } },
    vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */`
      uniform vec3 uTop, uHor, uBot; varying vec3 vD;
      void main() {
        float y = normalize(vD).y;
        vec3 c = y > 0.0 ? mix(uHor, uTop, pow(y, 0.7)) : mix(uHor, uBot, pow(-y, 0.5));
        c += uTop * 2.5 * smoothstep(0.66, 0.9, y); // ventana de Snell
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const geo = new THREE.SphereGeometry(10, 32, 16);
  scene.add(new THREE.Mesh(geo, mat));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0, 0.1, 100);
  pmrem.dispose(); geo.dispose(); mat.dispose();
  return rt;
}

/** Nieve marina: partículas en suspensión alrededor de la cámara (envolventes, sin coste de CPU). */
export function createMarineSnow(count = 3000, box = 40) {
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count * 3; i++) pos[i] = Math.random() * box;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const uniforms = { uTime: { value: 0 }, uBox: { value: box }, uCam: { value: new THREE.Vector3() }, uCol: { value: new THREE.Color(0.6, 0.75, 0.8) } };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      uniform float uTime, uBox; uniform vec3 uCam; varying float vA;
      void main() {
        vec3 p = position + vec3(sin(uTime * 0.2 + position.y) * 0.4, -uTime * 0.08, cos(uTime * 0.17 + position.x) * 0.4);
        p = mod(p - uCam + uBox * 0.5, uBox) + uCam - uBox * 0.5;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float d = -mv.z;
        vA = smoothstep(0.5, 2.0, d) * (1.0 - smoothstep(uBox * 0.3, uBox * 0.5, d));
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(60.0 / d, 1.0, 6.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uCol; varying float vA;
      void main() { float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(uCol * smoothstep(0.5, 0.0, d) * vA * 0.35, 1.0); }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.userData.uniforms = uniforms;
  return pts;
}
