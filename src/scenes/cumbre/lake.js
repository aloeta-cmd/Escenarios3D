import * as THREE from 'three';
import { addWorldVaryings } from '../../core/materials.js';

/**
 * Hielo del lago: negro y transparente, con grietas blancas (bordes de celdas de Voronoi), burbujas
 * atrapadas y placas de nieve arrastradas por el viento. Refleja el cielo y la aurora con el reflejo
 * planar (algo desenfocado), más nítido en el hielo desnudo.
 */
export function createIceMaterial(reflection, { snow, lakeDist }) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25, metalness: 0 });
  // máscara de la orilla en textura (0 = centro del lago, 1 = orilla)
  const RES = 128, EXT = 420;
  const data = new Uint8Array(RES * RES);
  for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) {
    const x = -EXT + ((i + 0.5) / RES) * 2 * EXT, z = -EXT + ((j + 0.5) / RES) * 2 * EXT;
    data[j * RES + i] = Math.round(Math.min(1, lakeDist(x, z)) * 255);
  }
  const shore = new THREE.DataTexture(data, RES, RES, THREE.RedFormat);
  shore.minFilter = shore.magFilter = THREE.LinearFilter;
  shore.needsUpdate = true;
  const uniforms = { ...reflection.uniforms, uShore: { value: shore }, uExt: { value: EXT }, sDiff: { value: snow.diff } };
  mat.userData.shore = shore;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    addWorldVaryings(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uMirror, uShore, sDiff; uniform mat4 uMirrorMatrix; uniform float uMirrorOn, uExt;
        vec2 vh(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
        float crack(vec2 p) {
          vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
            vec2 g = vec2(float(x), float(y)); float d = length(g + vh(i + g) - f);
            if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
          }
          return d2 - d1;
        }`)
      .replace('#include <map_fragment>', /* glsl */`
        vec2 pxz = vWPos.xz;
        float shoreD = texture2D(uShore, pxz / (2.0 * uExt) + 0.5).r;
        float cr = (1.0 - smoothstep(0.0, 0.018, crack(pxz * 0.08 + vfbm(pxz * 0.05) * 0.8))) * (0.4 + 0.6 * vfbm(pxz * 0.3));
        float cr2 = (1.0 - smoothstep(0.0, 0.03, crack(pxz * 0.45 + 3.0))) * step(0.5, vfbm(pxz * 0.07));
        float snowW = smoothstep(0.62, 0.85, vfbm(pxz * 0.025) * 0.8 + shoreD * 0.38);
        snowW = max(snowW, smoothstep(0.82, 0.98, shoreD));
        vec3 ice = vec3(0.02, 0.035, 0.05) + vec3(0.5, 0.6, 0.65) * (cr * 0.5 + cr2 * 0.2);
        ice += vec3(0.25) * step(0.985, vh(floor(pxz * 6.0)).x) * 0.4; // burbujas
        vec3 snowC = vec3(dot(texture2D(sDiff, pxz * 0.25).rgb, vec3(0.33))) * 1.1;
        diffuseColor.rgb *= mix(ice, snowC, snowW);
        float iceRough = mix(0.08 + 0.2 * cr, 0.85, snowW);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = iceRough;')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n reflectedLight.directSpecular *= 0.04;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (uMirrorOn > 0.5) {
          vec4 mc = uMirrorMatrix * vec4(vWPos, 1.0);
          vec2 muv = mc.xy / mc.w;
          vec3 Vw = normalize(cameraPosition - vWPos);
          float fres = 0.04 + 0.96 * pow(1.0 - max(Vw.y, 0.0), 5.0);
          vec3 mcol = textureLod(uMirror, muv, 1.0 + 3.0 * cr).rgb;
          totalEmissiveRadiance += mcol * fres * (1.0 - snowW) * 0.9;
        }`);
  };
  mat.customProgramCacheKey = () => 'hielo-cumbre';
  return mat;
}

/**
 * Refugio de montaña (diseño propio): cabaña de tablones con tejado a dos aguas cargado de nieve,
 * chimenea de piedra y dos ventanas con luz cálida.
 */
export function createCabin({ wood, snowMat }) {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ map: wood.diff, normalMap: wood.nor, roughnessMap: wood.arm, color: new THREE.Color(0.55, 0.42, 0.32) });
  const W = 7, D = 5, H = 3;
  const walls = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), woodMat);
  walls.position.y = H / 2;
  // tejado: dos faldones
  const roofGeo = new THREE.BoxGeometry(W + 1.2, 0.35, D * 0.62);
  const r1 = new THREE.Mesh(roofGeo, snowMat), r2 = new THREE.Mesh(roofGeo, snowMat);
  r1.position.set(0, H + 1.05, -D * 0.26); r1.rotation.x = 0.62;
  r2.position.set(0, H + 1.05, D * 0.26); r2.rotation.x = -0.62;
  const gable = new THREE.Shape([new THREE.Vector2(-D / 2, 0), new THREE.Vector2(D / 2, 0), new THREE.Vector2(0, 1.7)]);
  const gGeo = new THREE.ShapeGeometry(gable);
  for (const sx of [-1, 1]) {
    const m = new THREE.Mesh(gGeo, woodMat);
    m.rotation.y = sx * Math.PI / 2; m.position.set(sx * W / 2, H, 0);
    g.add(m);
  }
  const chim = new THREE.Mesh(new THREE.BoxGeometry(0.7, 2.4, 0.7), new THREE.MeshStandardMaterial({ color: 0x4a4744, roughness: 0.9 }));
  chim.position.set(W * 0.3, H + 1.3, 0.6);
  const winMat = new THREE.MeshStandardMaterial({ color: 0x110a05, emissive: new THREE.Color(1.0, 0.55, 0.22), emissiveIntensity: 8 });
  for (const x of [-1.8, 1.6]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.9), winMat);
    w.position.set(x, 1.6, D / 2 + 0.02);
    g.add(w);
  }
  const door = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 2.0), new THREE.MeshStandardMaterial({ color: 0x2a1d14, roughness: 0.8 }));
  door.position.set(-0.1, 1.0, D / 2 + 0.02);
  const lamp = new THREE.PointLight(new THREE.Color(1.0, 0.6, 0.3), 120, 35, 2);
  lamp.position.set(0, 1.8, D / 2 + 2.2);
  g.add(walls, r1, r2, chim, door, lamp);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  g.userData.lamp = lamp;
  return g;
}
