import * as THREE from 'three';
import { mulberry32 } from '../../core/noise.js';

/**
 * Arena que el viento levanta de las crestas: penachos de partículas (billboards suaves) que nacen en la
 * cresta, avanzan con el viento y caen sobre la cara de sotavento. Todo se anima en el vertex shader.
 */
export function createDrift({ emitters, wind, perEmitter = 5 }) {
  const rand = mulberry32(5);
  const n = emitters.length * perEmitter;
  const quad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  geo.setAttribute('uv', quad.attributes.uv);
  const origin = new Float32Array(n * 3), seed = new Float32Array(n * 2);
  let k = 0;
  for (const e of emitters) for (let i = 0; i < perEmitter; i++, k++) {
    origin.set([e.x + (rand() - 0.5) * 16, e.y, e.z + (rand() - 0.5) * 16], k * 3);
    seed.set([rand(), rand()], k * 2);
  }
  geo.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(origin, 3));
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 2));
  geo.instanceCount = n;
  const uniforms = {
    uTime: { value: 0 }, uWind: { value: new THREE.Vector3(wind.x, 0, wind.y) },
    uColor: { value: new THREE.Color(1, 0.7, 0.5) }, uFar: { value: 900 }, uStrength: { value: 1 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: /* glsl */`
      attribute vec3 aOrigin; attribute vec2 aSeed;
      uniform float uTime, uFar; uniform vec3 uWind;
      varying vec2 vUv; varying float vA;
      void main() {
        float life = fract(uTime * (0.16 + 0.1 * aSeed.y) + aSeed.x);
        vec3 side = vec3(-uWind.z, 0.0, uWind.x);
        vec3 p = aOrigin + uWind * (life * (30.0 + 25.0 * aSeed.y)) + side * sin(life * 6.0 + aSeed.x * 20.0) * 3.0;
        p.y += 0.5 + life * 4.0 - life * life * 16.0;
        float size = mix(1.5, 11.0, life) * (0.7 + 0.6 * aSeed.y);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        mv.xy += position.xy * vec2(size * 2.6, size * 0.8);
        float d = -mv.z;
        vA = sin(3.14159 * life) * (1.0 - smoothstep(uFar * 0.6, uFar, d)) * smoothstep(25.0, 90.0, d);
        vUv = uv;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uStrength;
      varying vec2 vUv; varying float vA;
      void main() {
        vec2 q = vUv * 2.0 - 1.0;
        float a = exp(-dot(q, q) * 3.0) * vA * 0.05 * uStrength;
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor, a);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.userData = { uniforms, full: n };
  return mesh;
}
