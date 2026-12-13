import * as THREE from 'three';
import { Effect, EffectAttribute } from 'postprocessing';

/**
 * Perspectiva aérea + niebla de altura como postproceso (reconstruye la posición desde la profundidad).
 * Afecta a todo lo opaco por igual; el cielo (profundidad = 1) queda intacto.
 */
export class AtmosphereEffect extends Effect {
  constructor() {
    super('AtmosphereEffect', /* glsl */`
      uniform mat4 uProjInv;
      uniform mat4 uViewInv;
      uniform vec3 uCamPos;
      uniform vec3 uFogColor;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uDensity;
      uniform float uFalloff;
      uniform float uBase;
      uniform float uSunPower;
      uniform float uEnabled;
      uniform samplerCube uSkyCube;
      uniform float uUseCube;

      void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
        if (depth >= 0.99999 || uEnabled < 0.5) { outputColor = inputColor; return; }
        vec4 ndc = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
        vec4 vp = uProjInv * ndc; vp /= vp.w;
        vec3 wp = (uViewInv * vec4(vp.xyz, 1.0)).xyz;
        vec3 rd = wp - uCamPos;
        float dist = length(rd);
        rd /= dist;
        // niebla exponencial con altura (Quilez)
        float h0 = max(uCamPos.y - uBase, -50.0);
        float k = uFalloff;
        float ry = rd.y * dist * k;
        float integ = abs(ry) > 1e-4 ? (1.0 - exp(-ry)) / ry : 1.0;
        float amount = uDensity * exp(-h0 * k) * dist * integ;
        float f = 1.0 - exp(-max(amount, 0.0));
        float sunAmt = pow(max(dot(rd, uSunDir), 0.0), uSunPower);
        vec3 fogCol = mix(uFogColor, uSunColor, sunAmt);
        if (uUseCube > 0.5) {
          // color del cielo en el horizonte en esa dirección: la niebla se funde con el cielo
          vec3 hd = normalize(vec3(rd.x, max(rd.y, 0.0) * 0.5 + 0.015, rd.z));
          vec3 sc = textureCube(uSkyCube, hd).rgb;
          float m = max(sc.r, max(sc.g, sc.b));
          sc *= min(1.0, 0.9 / max(m, 1e-4)); // el halo del sol no debe lavar la niebla
          fogCol = sc + uSunColor * sunAmt * 0.25;
        }
        outputColor = vec4(mix(inputColor.rgb, fogCol, f), inputColor.a);
      }`, {
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map([
        ['uProjInv', new THREE.Uniform(new THREE.Matrix4())],
        ['uViewInv', new THREE.Uniform(new THREE.Matrix4())],
        ['uCamPos', new THREE.Uniform(new THREE.Vector3())],
        ['uFogColor', new THREE.Uniform(new THREE.Color(0.6, 0.6, 0.65))],
        ['uSunColor', new THREE.Uniform(new THREE.Color(1, 0.7, 0.4))],
        ['uSunDir', new THREE.Uniform(new THREE.Vector3(0, 1, 0))],
        ['uDensity', new THREE.Uniform(0.0015)],
        ['uFalloff', new THREE.Uniform(0.02)],
        ['uBase', new THREE.Uniform(0)],
        ['uSunPower', new THREE.Uniform(8)],
        ['uEnabled', new THREE.Uniform(0)],
        ['uSkyCube', new THREE.Uniform(null)],
        ['uUseCube', new THREE.Uniform(0)],
      ]),
    });
  }

  configure(o = {}) {
    const u = this.uniforms;
    u.get('uEnabled').value = o.enabled === false ? 0 : 1;
    if (o.color) u.get('uFogColor').value.copy(o.color);
    if (o.sunColor) u.get('uSunColor').value.copy(o.sunColor);
    if (o.sunDir) u.get('uSunDir').value.copy(o.sunDir).normalize();
    if (o.density != null) u.get('uDensity').value = o.density;
    if (o.falloff != null) u.get('uFalloff').value = o.falloff;
    if (o.base != null) u.get('uBase').value = o.base;
    if (o.sunPower != null) u.get('uSunPower').value = o.sunPower;
    u.get('uSkyCube').value = o.skyCube ?? null;
    u.get('uUseCube').value = o.skyCube ? 1 : 0;
  }

  updateCamera(camera) {
    const u = this.uniforms;
    u.get('uProjInv').value.copy(camera.projectionMatrixInverse);
    u.get('uViewInv').value.copy(camera.matrixWorld);
    u.get('uCamPos').value.setFromMatrixPosition(camera.matrixWorld);
  }
}
