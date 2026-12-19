import * as THREE from 'three';

/**
 * Cielo de otro mundo: degradado polvoriento (horizonte salmón, cenit verde azulado), dos soles
 * (uno blanco dorado y una compañera anaranjada), dos lunas con fase según el sol, cirros y estrellas.
 * Misma interfaz que createSky (core/sky.js): { sky, envMap, skyCube, update, setSun, dispose }.
 */
const SKY_GLSL = /* glsl */`
  uniform vec3 uSun, uSun2, uMoon1, uMoon2;
  uniform float uMoon1R, uMoon2R, uNight, uTime, uSunDisc;
  varying vec3 vDir;

  float h21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  float vn(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
  }
  float fb(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vn(p); p *= 2.03; a *= 0.5; } return s; }

  // luna: disco con fase (iluminada por el sol principal) y mares/cráteres de ruido
  vec4 moon(vec3 d, vec3 md, float r, vec3 albedo, float seed) {
    float c = dot(d, md);
    float cr = cos(r);
    if (c < cr) return vec4(0.0);
    vec3 T = normalize(cross(md, vec3(0.0, 1.0, 0.0)));
    vec3 B = cross(T, md);
    vec2 q = vec2(dot(d, T), dot(d, B)) / sin(r);
    float rr = dot(q, q);
    if (rr > 1.0) return vec4(0.0);
    vec3 n = normalize(T * q.x + B * q.y - md * sqrt(1.0 - rr));
    float lit = smoothstep(-0.05, 0.25, dot(n, uSun));
    float maria = fb(q * 2.2 + seed) ;
    float crater = smoothstep(0.55, 0.75, vn(q * 9.0 + seed * 3.0));
    vec3 col = albedo * (0.65 + 0.5 * maria) * (1.0 - 0.18 * crater) * (0.97 + 0.03 * vn(q * 40.0));
    float edge = smoothstep(1.0, 0.96, rr);
    return vec4(col * lit, edge);
  }

  vec3 skyColor(vec3 d) {
    float day = smoothstep(-0.12, 0.2, uSun.y);
    float mu = d.y;
    float hz = pow(1.0 - clamp(mu, 0.0, 1.0), 3.5);
    vec3 zenith = vec3(0.1, 0.26, 0.33), horizon = vec3(1.35, 0.72, 0.42);
    vec3 mid = vec3(0.8, 0.55, 0.45);
    // al atardecer el horizonte se enciende en rojo y el cenit se oscurece
    float low = smoothstep(0.35, 0.02, uSun.y);
    horizon = mix(horizon, vec3(1.4, 0.55, 0.3), low * 0.8);
    zenith = mix(zenith, vec3(0.1, 0.13, 0.22), low * 0.6);
    vec3 col = mix(zenith, mid, smoothstep(0.0, 0.6, hz));
    col = mix(col, horizon, smoothstep(0.45, 1.0, hz));
    if (mu < 0.0) col = mix(horizon, vec3(0.75, 0.5, 0.34), smoothstep(0.0, -0.2, mu));
    // halos (dispersión de Mie del polvo)
    float s1 = max(dot(d, uSun), 0.0), s2 = max(dot(d, uSun2), 0.0);
    col += vec3(1.0, 0.75, 0.48) * (pow(s1, 6.0) * 0.35 + pow(s1, 60.0) * 0.8);
    col += vec3(1.0, 0.5, 0.25) * (pow(s2, 10.0) * 0.25 + pow(s2, 120.0) * 0.6) * smoothstep(-0.05, 0.1, uSun2.y);
    // cirros
    if (mu > 0.0) {
      vec2 cp = d.xz / (mu + 0.12) * 1.4;
      float cl = fb(cp * vec2(1.0, 3.5) + vec2(uTime * 0.004, 0.0));
      cl = smoothstep(0.52, 0.85, cl) * smoothstep(0.0, 0.15, mu) * (1.0 - smoothstep(0.5, 0.9, mu));
      col = mix(col, vec3(1.25, 1.05, 0.9) + pow(s1, 4.0) * 0.6, cl * 0.45);
    }
    col *= mix(0.02, 1.0, day);
    // noche: violeta profundo y estrellas
    vec3 nightCol = mix(vec3(0.012, 0.012, 0.03), vec3(0.04, 0.03, 0.05), hz);
    col = mix(col, nightCol, uNight);
    if (uNight > 0.01 && mu > 0.0) {
      vec3 sd = d * 300.0;
      vec2 cell = floor(sd.xz / (abs(sd.y) * 0.002 + 0.4));
      float st = step(0.996, h21(cell + floor(sd.y))) * h21(cell * 1.7);
      col += vec3(0.85, 0.9, 1.0) * st * 1.6 * uNight * smoothstep(0.0, 0.2, mu);
    }
    // lunas: su cara oscura tapa las estrellas
    vec4 m1 = moon(d, uMoon1, uMoon1R, vec3(0.85, 0.88, 0.95), 1.7);
    vec4 m2 = moon(d, uMoon2, uMoon2R, vec3(1.0, 0.72, 0.5), 7.3);
    vec3 dark = col * mix(1.0, 0.15, uNight);
    col = mix(col, dark + m1.rgb * 1.6, m1.a);
    col = mix(col, dark + m2.rgb * 1.6, m2.a);
    // discos solares
    col += vec3(1.0, 0.92, 0.8) * smoothstep(0.99975, 0.9999, s1) * 60.0 * uSunDisc;
    col += vec3(1.0, 0.45, 0.2) * smoothstep(0.99993, 0.99998, s2) * 30.0 * uSunDisc * step(0.0, uSun2.y);
    return col;
  }
`;

function skyMaterial(uniforms, disc) {
  return new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uSunDisc: { value: disc } },
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww; // siempre en el plano lejano
      }`,
    fragmentShader: SKY_GLSL + /* glsl */`
      void main() { gl_FragColor = vec4(skyColor(normalize(vDir)), 1.0); }`,
  });
}

export function createAlienSky(renderer, { sunDir, sun2Dir, moon1, moon2 }) {
  const uniforms = {
    uSun: { value: sunDir.clone() }, uSun2: { value: sun2Dir.clone() },
    uMoon1: { value: moon1.dir.clone().normalize() }, uMoon2: { value: moon2.dir.clone().normalize() },
    uMoon1R: { value: moon1.radius }, uMoon2R: { value: moon2.radius },
    uNight: { value: 0 }, uTime: { value: 0 },
  };
  const geo = new THREE.SphereGeometry(1, 64, 32);
  const sky = new THREE.Mesh(geo, skyMaterial(uniforms, 1));
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  sky.onBeforeRender = (_r, _s, camera) => { sky.position.copy(camera.position); sky.updateMatrixWorld(); };

  // escena para el entorno (sin discos solares: el sol ya ilumina con la luz direccional)
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(geo, skyMaterial(uniforms, 0));
  envSky.scale.setScalar(100);
  envSky.material.depthTest = false;
  envScene.add(envSky);
  const cubeRT = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType });
  const cubeCam = new THREE.CubeCamera(0.1, 1000, cubeRT);
  let envRT = null;
  const out = { sky, envMap: null, skyCube: cubeRT.texture, uniforms };
  const bake = () => {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const prev = envRT;
    envRT = pmrem.fromScene(envScene, 0, 0.1, 1000);
    pmrem.dispose();
    cubeCam.update(renderer, envScene);
    out.envMap = envRT.texture;
    prev?.dispose();
  };
  bake();
  out.update = (t) => { uniforms.uTime.value = t; };
  /** Mueve los soles (dir: sol principal; dir2: compañera) y opcionalmente rehace el entorno. */
  out.setSun = (dir, regenerate = true, dir2 = null) => {
    uniforms.uSun.value.copy(dir);
    if (dir2) uniforms.uSun2.value.copy(dir2);
    uniforms.uNight.value = THREE.MathUtils.smoothstep(-dir.y, 0.0, 0.16);
    if (regenerate) bake();
    return out.envMap;
  };
  out.dispose = () => { envRT?.dispose(); cubeRT.dispose(); geo.dispose(); sky.material.dispose(); envSky.material.dispose(); };
  return out;
}
