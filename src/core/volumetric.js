import * as THREE from 'three';
import { Effect, EffectAttribute } from 'postprocessing';

/**
 * Niebla volumétrica con rayos de luz: marcha a lo largo de cada rayo de cámara
 * y consulta el mapa de sombras del sol en cada paso (dispersión simple, fase Henyey-Greenstein).
 */
export class VolumetricLightEffect extends Effect {
  constructor() {
    super('VolumetricLightEffect', /* glsl */`
      uniform sampler2DShadow uShadowMap;
      uniform mat4 uShadowMatrix;
      uniform mat4 uProjInv;
      uniform mat4 uViewInv;
      uniform vec3 uCamPos;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uAmbient;
      uniform float uDensity;
      uniform float uFalloff;
      uniform float uBase;
      uniform float uMaxDist;
      uniform float uG;
      uniform float uTailLit;
      uniform float uFrame;
      uniform float uNoise;
      uniform float uTime;

      float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      float hgPhase(float c, float g) {
        float g2 = g * g;
        return (1.0 - g2) / (12.5663706 * pow(max(1.0 + g2 - 2.0 * g * c, 1e-4), 1.5));
      }
      float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float n3(vec3 x) {
        vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      float densityAt(vec3 p) {
        float d = uDensity * exp(-max(p.y - uBase, 0.0) * uFalloff);
        if (uNoise > 0.0) {
          vec3 q = p * 0.045 + vec3(uTime * 0.03, 0.0, uTime * 0.015);
          d *= mix(1.0, 0.35 + 1.3 * n3(q) * n3(q * 2.3 + 7.0), uNoise);
        }
        return d;
      }

      void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
        bool sky = depth >= 0.99999;
        vec4 ndc = vec4(uv * 2.0 - 1.0, sky ? 0.9999 : depth * 2.0 - 1.0, 1.0);
        vec4 vp = uProjInv * ndc; vp /= vp.w;
        vec3 wp = (uViewInv * vec4(vp.xyz, 1.0)).xyz;
        vec3 rd = normalize(wp - uCamPos);
        float dist = sky ? 1e6 : length(wp - uCamPos);
        float marchD = min(dist, uMaxDist);
        float stepL = marchD / float(VOL_STEPS);
        float t = stepL * ign(gl_FragCoord.xy + mod(uFrame, 64.0) * 5.588238);
        float ph = hgPhase(dot(rd, uSunDir), uG);
        vec3 sunTerm = uSunColor * ph;
        float trans = 1.0;
        vec3 scat = vec3(0.0);
        for (int i = 0; i < VOL_STEPS; i++) {
          vec3 p = uCamPos + rd * t;
          float d = densityAt(p);
          vec4 sc = uShadowMatrix * vec4(p, 1.0);
          float lit = 1.0;
          if (sc.x > 0.0 && sc.x < 1.0 && sc.y > 0.0 && sc.y < 1.0 && sc.z < 1.0) lit = texture(uShadowMap, vec3(sc.xy, sc.z - 0.0005));
          vec3 S = (sunTerm * lit + uAmbient) * d;
          float e = exp(-d * stepL);
          scat += trans * S * (1.0 - e) / max(d, 1e-6);
          trans *= e;
          t += stepL;
        }
        // tramo final (sin sombras) hasta la superficie
        if (!sky && dist > marchD) {
          float rem = min(dist, 3000.0) - marchD;
          float d = densityAt(uCamPos + rd * (marchD + rem * 0.35));
          float e = exp(-d * rem);
          vec3 S = (sunTerm * uTailLit + uAmbient) * d;
          scat += trans * S * (1.0 - e) / max(d, 1e-6);
          trans *= e;
        }
        outputColor = vec4(inputColor.rgb * trans + scat, inputColor.a);
      }`, {
      attributes: EffectAttribute.DEPTH,
      defines: new Map([['VOL_STEPS', '24']]),
      uniforms: new Map([
        ['uShadowMap', new THREE.Uniform(null)],
        ['uShadowMatrix', new THREE.Uniform(new THREE.Matrix4())],
        ['uProjInv', new THREE.Uniform(new THREE.Matrix4())],
        ['uViewInv', new THREE.Uniform(new THREE.Matrix4())],
        ['uCamPos', new THREE.Uniform(new THREE.Vector3())],
        ['uSunDir', new THREE.Uniform(new THREE.Vector3(0, 1, 0))],
        ['uSunColor', new THREE.Uniform(new THREE.Color(1, 0.8, 0.6))],
        ['uAmbient', new THREE.Uniform(new THREE.Color(0.02, 0.025, 0.03))],
        ['uDensity', new THREE.Uniform(0.02)],
        ['uFalloff', new THREE.Uniform(0.05)],
        ['uBase', new THREE.Uniform(0)],
        ['uMaxDist', new THREE.Uniform(120)],
        ['uG', new THREE.Uniform(0.6)],
        ['uTailLit', new THREE.Uniform(0.4)],
        ['uFrame', new THREE.Uniform(0)],
        ['uNoise', new THREE.Uniform(0.6)],
        ['uTime', new THREE.Uniform(0)],
      ]),
    });
    this.steps = 24;
  }

  setSteps(n) {
    if (n === this.steps) return;
    this.steps = n;
    this.defines.set('VOL_STEPS', String(n));
    this.setChanged();
  }

  configure(o) {
    const u = this.uniforms;
    if (o.sunDir) u.get('uSunDir').value.copy(o.sunDir).normalize();
    if (o.sunColor) u.get('uSunColor').value.copy(o.sunColor);
    if (o.ambient) u.get('uAmbient').value.copy(o.ambient);
    for (const [k, name] of [['density', 'uDensity'], ['falloff', 'uFalloff'], ['base', 'uBase'], ['maxDist', 'uMaxDist'], ['g', 'uG'], ['tailLit', 'uTailLit'], ['noise', 'uNoise']]) {
      if (o[k] != null) u.get(name).value = o[k];
    }
  }

  updateFrame(camera, light, time) {
    const u = this.uniforms;
    u.get('uProjInv').value.copy(camera.projectionMatrixInverse);
    u.get('uViewInv').value.copy(camera.matrixWorld);
    u.get('uCamPos').value.setFromMatrixPosition(camera.matrixWorld);
    u.get('uFrame').value++;
    u.get('uTime').value = time;
    if (light?.shadow?.map?.depthTexture) {
      u.get('uShadowMap').value = light.shadow.map.depthTexture;
      u.get('uShadowMatrix').value = light.shadow.matrix; // misma instancia: se actualiza al renderizar sombras
      return true;
    }
    return false;
  }
}
