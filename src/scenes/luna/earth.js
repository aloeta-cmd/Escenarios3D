import * as THREE from 'three';

const N3 = /* glsl */`
  float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float n3(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float fb3(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * n3(p); p = p * 2.02 + 0.7; a *= 0.5; } return s; }
`;

/**
 * Un planeta azul en el cielo lunar (continentes y nubes procedurales, no una geografía concreta):
 * océanos oscuros con reflejo del sol, continentes ocres y verdes, casquetes, nubes en bandas que
 * giran despacio, terminador suave y halo atmosférico azul en el limbo.
 */
export function createEarth({ dir, distance = 30000, angularDeg = 2.6, sunDir }) {
  const r = distance * Math.tan(THREE.MathUtils.degToRad(angularDeg / 2));
  const uniforms = { uSun: { value: sunDir }, uTime: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    uniforms, depthWrite: false,
    vertexShader: /* glsl */`
      varying vec3 vN, vP, vW;
      void main() { vN = normalize(mat3(modelMatrix) * normal); vP = position; vW = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
    fragmentShader: N3 + /* glsl */`
      uniform vec3 uSun; uniform float uTime; varying vec3 vN, vP, vW;
      void main() {
        vec3 N = normalize(vN), V = normalize(cameraPosition - vW);
        vec3 p = normalize(vP);
        // rotación lenta del planeta
        float a = uTime * 0.004; mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a));
        vec3 q = p; q.xz = R * q.xz;
        float lat = abs(q.y);
        float land = smoothstep(0.52, 0.56, fb3(q * 2.2 + 3.0) + 0.06 * fb3(q * 9.0));
        float ice = smoothstep(0.78, 0.86, lat + 0.06 * fb3(q * 6.0));
        vec3 ocean = vec3(0.012, 0.04, 0.11);
        vec3 ground = mix(vec3(0.24, 0.2, 0.12), vec3(0.09, 0.15, 0.06), smoothstep(0.4, 0.65, fb3(q * 5.0)) * (1.0 - smoothstep(0.1, 0.35, lat - 0.2)));
        ground = mix(ground, vec3(0.32, 0.24, 0.14), smoothstep(0.1, 0.3, 0.3 - abs(lat - 0.3)) * 0.5); // franjas desérticas
        vec3 col = mix(ocean, ground, land);
        col = mix(col, vec3(0.85, 0.88, 0.92), ice);
        // nubes: bandas por latitud y remolinos
        vec3 cq = p; float ca = uTime * 0.007; cq.xz = mat2(cos(ca), -sin(ca), sin(ca), cos(ca)) * cq.xz;
        float swirl = fb3(cq * 4.0 + vec3(0.0, sin(cq.y * 9.0) * 0.4, 0.0));
        float band = 0.5 + 0.5 * cos(cq.y * 10.0);
        float cloud = smoothstep(0.5, 0.75, swirl * 0.75 + band * 0.3 + 0.1 * fb3(cq * 14.0));
        col = mix(col, vec3(0.92), cloud * 0.85);
        // iluminación: terminador suave, reflejo del sol en el océano
        float ndl = dot(N, uSun);
        float day = smoothstep(-0.08, 0.2, ndl);
        vec3 H = normalize(uSun + V);
        float spec = pow(max(dot(N, H), 0.0), 90.0) * (1.0 - land) * (1.0 - cloud) * 2.5;
        vec3 lit = col * max(ndl, 0.0) * 3.2 + vec3(1.0, 0.95, 0.85) * spec * day;
        // atmósfera: halo azul en el limbo y rojizo en el terminador
        float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        lit += vec3(0.25, 0.5, 1.0) * rim * smoothstep(-0.25, 0.4, ndl) * 1.6;
        lit += vec3(0.9, 0.35, 0.15) * rim * exp(-abs(ndl) * 12.0) * 0.6;
        // luces nocturnas tenues en tierra
        lit += vec3(1.0, 0.7, 0.35) * smoothstep(0.62, 0.7, fb3(q * 30.0)) * land * (1.0 - day) * (1.0 - cloud) * 0.08;
        gl_FragColor = vec4(lit, 1.0);
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 96, 48), mat);
  m.userData.uniforms = uniforms;
  m.userData.dir = dir.clone().normalize();
  m.userData.distance = distance;
  m.frustumCulled = false;
  m.renderOrder = -4;
  // sigue a la cámara (está "en el infinito")
  m.onBeforeRender = (_r, _s, cam) => { m.position.copy(cam.position).addScaledVector(m.userData.dir, distance); m.updateMatrixWorld(); };
  // halo de dispersión alrededor del planeta
  const halo = new THREE.Mesh(new THREE.SphereGeometry(r * 1.06, 64, 32), new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide,
    vertexShader: 'varying vec3 vN, vW; void main(){ vN = normalize(mat3(modelMatrix) * normal); vW = (modelMatrix * vec4(position,1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW,1.0); }',
    fragmentShader: /* glsl */`
      uniform vec3 uSun; varying vec3 vN, vW;
      void main() {
        vec3 V = normalize(cameraPosition - vW);
        float f = pow(1.0 - abs(dot(normalize(vN), V)), 1.0);
        float edge = smoothstep(0.0, 0.25, 1.0 - f) * smoothstep(0.55, 0.0, 1.0 - f);
        gl_FragColor = vec4(vec3(0.25, 0.5, 1.0) * edge * smoothstep(-0.3, 0.5, dot(-normalize(vN), uSun)) * 0.5, 1.0);
      }`,
  }));
  halo.renderOrder = -5;
  m.add(halo);
  return m;
}

/** Disco solar sin atmósfera: núcleo blanco y corona tenue (el bloom hace el resto). */
export function createSunDisc(sunDir, distance = 32000, angularDeg = 0.53) {
  const r = distance * Math.tan(THREE.MathUtils.degToRad(angularDeg / 2));
  const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 16, r * 16), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      void main() {
        float d = length(vUv) * 8.0; // radio del disco = 1
        float core = smoothstep(1.02, 0.98, d) * 60.0;
        float corona = exp(-max(d - 1.0, 0.0) * 1.4) * 0.6 * smoothstep(8.0, 4.0, d);
        gl_FragColor = vec4(vec3(1.0, 0.97, 0.92) * (core + corona), 1.0);
      }`,
  }));
  m.frustumCulled = false;
  m.renderOrder = -6;
  m.onBeforeRender = (_r, _s, cam) => { m.position.copy(cam.position).addScaledVector(sunDir, distance); m.lookAt(cam.position); m.updateMatrixWorld(); };
  return m;
}
