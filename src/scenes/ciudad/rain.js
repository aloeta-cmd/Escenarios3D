import * as THREE from 'three';

/**
 * Lluvia: trazos finos que caen dentro de una caja que sigue a la cámara.
 * Se iluminan con las luces más cercanas (uLights) para que brillen bajo farolas y neones.
 */
export function createRain(count, lightCount = 6) {
  const base = new THREE.PlaneGeometry(1, 1);
  base.translate(0, 0.5, 0);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.attributes.position);
  geo.setAttribute('uv', base.attributes.uv);
  const off = new Float32Array(count * 4);
  for (let i = 0; i < count * 4; i++) off[i] = Math.random();
  geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4));
  geo.instanceCount = count;

  const uniforms = {
    uTime: { value: 0 },
    uCam: { value: new THREE.Vector3() },
    uBox: { value: new THREE.Vector3(36, 18, 36) },
    uWind: { value: new THREE.Vector2(1.2, 0.5) },
    uSpeed: { value: 9 },
    uAmbient: { value: new THREE.Color(0.05, 0.05, 0.065) },
    uLightPos: { value: Array.from({ length: lightCount }, () => new THREE.Vector3(0, -1000, 0)) },
    uLightCol: { value: Array.from({ length: lightCount }, () => new THREE.Color(0, 0, 0)) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    defines: { NL: lightCount },
    vertexShader: /* glsl */`
      attribute vec4 aOff;
      uniform float uTime; uniform vec3 uCam; uniform vec3 uBox; uniform vec2 uWind; uniform float uSpeed;
      uniform vec3 uAmbient; uniform vec3 uLightPos[NL]; uniform vec3 uLightCol[NL];
      varying vec2 vUv; varying vec3 vCol;
      void main() {
        vUv = uv;
        float sp = uSpeed * (0.8 + 0.4 * aOff.w);
        vec3 vel = vec3(uWind.x, -sp, uWind.y);
        vec3 origin = uCam - uBox * 0.5;
        vec3 p = origin + mod(aOff.xyz * uBox + vel * uTime - origin, uBox);
        vec3 dir = normalize(vel);
        vec3 toCam = normalize(cameraPosition - p);
        vec3 side = normalize(cross(dir, toCam));
        float len = 0.35 + 0.35 * aOff.w;
        float d = distance(cameraPosition, p);
        float w = 0.006 + d * 0.0009; // nunca más fino que ~1 píxel
        vec3 wp = p + side * position.x * w + dir * position.y * len;
        vec3 light = uAmbient;
        for (int i = 0; i < NL; i++) {
          vec3 dl = uLightPos[i] - p;
          light += uLightCol[i] / (1.0 + dot(dl, dl) * 0.35);
        }
        vCol = light * smoothstep(0.6, 2.5, d) * (1.0 - smoothstep(10.0, 18.0, d)) * (0.004 / w);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vUv; varying vec3 vCol;
      void main() {
        float a = (1.0 - abs(vUv.x - 0.5) * 2.0) * sin(vUv.y * 3.14159);
        gl_FragColor = vec4(vCol * a * 1.1, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.layers.set(1); // no se refleja
  mesh.renderOrder = 5;
  mesh.userData.uniforms = uniforms;
  mesh.userData.max = count;
  return mesh;
}
