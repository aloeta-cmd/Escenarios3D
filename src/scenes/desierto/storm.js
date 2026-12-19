import * as THREE from 'three';

/**
 * Tormenta de arena lejana: un muro de polvo (sector de cilindro) en el horizonte, con bordes que
 * hierven (ruido animado), base densa y oscura y cumbres iluminadas por el sol.
 */
export function createStorm({ radius = 6200, height = 2300, azimuth = 0, span = 1.3, sunDir }) {
  const geo = new THREE.CylinderGeometry(radius, radius * 1.04, height, 96, 24, true, azimuth - span / 2, span);
  geo.translate(0, height / 2 - 60, 0);
  const uniforms = {
    uTime: { value: 0 }, uSunDir: { value: sunDir }, uH: { value: height },
    uSunCol: { value: new THREE.Color(1.6, 1.25, 0.95) }, uAmb: { value: new THREE.Color(0.62, 0.38, 0.24) },
    uA0: { value: azimuth - span / 2 }, uSpan: { value: span }, uFade: { value: 1 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      varying vec3 vP; varying vec3 vN;
      void main() { vP = position; vN = normalize(normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uH, uA0, uSpan, uFade; uniform vec3 uSunDir, uSunCol, uAmb;
      varying vec3 vP; varying vec3 vN;
      float h21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      float fb(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * vn(p); p = p * 2.02 + 1.7; a *= 0.5; } return s; }
      void main() {
        float ang = atan(vP.x, vP.z);
        float a = mod(ang - uA0 + 12.566371, 6.2831853) / uSpan; // 0–1 a lo largo del frente
        float x = a * 16.0;
        float y = vP.y / uH;
        vec2 q = vec2(x, y * 3.0);
        vec2 w = vec2(fb(q * 0.7 + vec2(0.0, -uTime * 0.02)), fb(q * 0.7 + 5.2 + vec2(uTime * 0.015, 0.0)));
        float d = fb(q * 0.8 + w * 1.2 + vec2(uTime * 0.01, -uTime * 0.02));
        float top = 0.42 + 0.4 * fb(vec2(x * 0.45, uTime * 0.01)) + 0.12 * fb(vec2(x * 2.0, 3.0));
        float body = smoothstep(top, top - 0.12, y + (d - 0.5) * 0.25);
        float ends = smoothstep(0.0, 0.18, a) * smoothstep(1.0, 0.82, a);
        float alpha = body * ends * clamp(0.82 + 0.8 * (d - 0.45) + 0.3 * (1.0 - y), 0.0, 1.0) * uFade;
        // iluminación: las cumbres reciben el sol, la base queda en penumbra
        float lit = clamp(0.25 + 0.75 * smoothstep(0.1, 0.8, y + (d - 0.5) * 0.6), 0.0, 1.0) * max(uSunDir.y + 0.15, 0.0);
        vec3 col = uAmb * (0.55 + 0.6 * d) + uSunCol * lit * smoothstep(0.3, 0.75, d) * 0.5;
        col *= mix(0.55, 1.0, smoothstep(0.0, 0.3, y));
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.97));
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 1;
  mesh.userData.uniforms = uniforms;
  return mesh;
}
