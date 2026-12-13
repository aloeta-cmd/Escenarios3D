import * as THREE from 'three';
import { STREET } from './buildings.js';

const WET_GLSL = /* glsl */`
  varying vec3 vWP;
  uniform float uTime;
  uniform sampler2D uMirror;
  uniform mat4 uMirrorMatrix;
  uniform float uMirrorOn;
  uniform float uPuddles;
  uniform float uRain;
  float wh(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  float vn(vec2 p) {
    vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(wh(i), wh(i + vec2(1, 0)), u.x), mix(wh(i + vec2(0, 1)), wh(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm2(vec2 p) { return vn(p) * 0.55 + vn(p * 2.03 + 7.1) * 0.3 + vn(p * 4.1 + 3.7) * 0.15; }
  // ondas de gotas: anillos que se expanden en celdas aleatorias
  vec2 ripples(vec2 p, float t) {
    vec2 g = vec2(0.0);
    for (int k = 0; k < 2; k++) {
      vec2 q = p * (k == 0 ? 2.6 : 3.7) + float(k) * 17.3;
      vec2 id = floor(q);
      vec2 c = id + 0.2 + 0.6 * vec2(wh(id), wh(id + 3.1));
      float ph = fract(t * (0.9 + 0.4 * wh(id + 9.7)) + wh(id + 1.3));
      vec2 d = q - c; float r = length(d);
      float ring = sin((r - ph * 0.55) * 55.0) * smoothstep(0.08, 0.0, abs(r - ph * 0.55)) * (1.0 - ph);
      g += normalize(d + 1e-4) * ring;
    }
    return g;
  }
`;

/**
 * Convierte un MeshStandardMaterial en superficie mojada: oscurece, baja la rugosidad, forma charcos
 * (con reflejo planar y ondas de lluvia) y pinta marcas viales si se pide.
 */
export function makeWet(mat, { uniforms, puddles = 1, markings = false, joints = 0 }) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uPuddles: { value: puddles } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${WET_GLSL}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 wp = vWP.xz;
        float cavity = texture2D(roughnessMap, vRoughnessMapUv).r; // AO del arm
        float n = fbm2(wp * 0.22) + 0.25 * vn(wp * 1.7);
        float gutter = ${markings ? 'smoothstep(3.2, 4.55, abs(wp.x))' : '0.0'};
        float puddle = smoothstep(0.6, 0.66, n * 0.85 + gutter * 0.45 + (0.6 - cavity) * 0.35) * uPuddles;
        float wet = 0.75;
        ${joints > 0 ? `
        // juntas de las baldosas de la acera
        vec2 jg = abs(fract(wp / ${joints.toFixed(2)}) - 0.5) * ${joints.toFixed(2)};
        float joint = 1.0 - smoothstep(0.004, 0.018, min(${(joints / 2).toFixed(2)} - jg.x, ${(joints / 2).toFixed(2)} - jg.y));
        diffuseColor.rgb *= 1.0 - joint * 0.55;` : ''}
        ${markings ? `
        // marcas viales: línea central discontinua, bordes continuos y paso de cebra junto al callejón
        float paint = 0.0;
        paint += step(abs(wp.x), 0.07) * step(0.5, fract(wp.y / 6.0));
        paint += step(abs(abs(wp.x) - 4.1), 0.06);
        float zebra = step(abs(wp.y - 20.0), 2.0) * step(abs(wp.x), 3.9) * step(0.5, fract(wp.x / 1.0));
        paint = max(paint, zebra);
        paint *= smoothstep(0.25, 0.6, vn(wp * 3.0) * 0.6 + cavity * 0.6);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.62, 0.58), paint);` : 'float paint = 0.0;'}
        diffuseColor.rgb *= mix(1.0, 0.38, wet) * mix(1.0, 0.5, puddle);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.2 + 0.22 * (1.0 - cavity), wet);
        roughnessFactor = mix(roughnessFactor, 0.45, paint * 0.5);
        roughnessFactor = mix(roughnessFactor, 0.015, puddle);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 rip = ripples(wp, uTime) * uRain;
        vec3 flatN = normalize((viewMatrix * vec4(rip.x * 0.18, 1.0, rip.y * 0.18, 0.0)).xyz);
        normal = normalize(mix(normal, flatN, puddle));`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        #ifdef RE_IndirectSpecular
        if (uMirrorOn > 0.5) {
          vec4 mc = uMirrorMatrix * vec4(vWP, 1.0);
          vec3 nw = inverseTransformDirection(normal, viewMatrix);
          vec2 muv = mc.xy / mc.w + nw.xz * 0.06;
          float lod = clamp(material.roughness * 9.0, 0.0, 6.0);
          vec3 mcol = textureLod(uMirror, muv, lod).rgb;
          float mw = 1.0 - smoothstep(0.2, 0.5, material.roughness);
          radiance = mix(radiance, mcol, mw);
        }
        #endif`);
  };
  return mat;
}

/** Calzada, aceras y bordillos (y el suelo del callejón). */
export function buildStreet({ asphalt, pavement, uniforms }) {
  const { road, facade, z0, z1, curb, alley, alleyEnd } = STREET;
  const len = z1 - z0 + 20;
  const zc = (z0 + z1) / 2;

  const plane = (x0, x1, za, zb, y, uvScale) => {
    const g = new THREE.PlaneGeometry(x1 - x0, zb - za);
    g.rotateX(-Math.PI / 2);
    g.translate((x0 + x1) / 2, y, (za + zb) / 2);
    const uv = g.attributes.uv, p = g.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / uvScale, -p.getZ(i) / uvScale);
    return g;
  };

  for (const t of Object.values(asphalt)) t.repeat.set(1, 1);
  const roadMat = makeWet(new THREE.MeshStandardMaterial({
    map: asphalt.diff, normalMap: asphalt.nor, roughnessMap: asphalt.arm, aoMap: asphalt.arm, roughness: 1, metalness: 0,
  }), { uniforms, puddles: 1, markings: true });
  const roadMesh = new THREE.Mesh(plane(-road, road, zc - len / 2, zc + len / 2, 0, 3.2), roadMat);
  roadMesh.receiveShadow = true;

  const walkMat = makeWet(new THREE.MeshStandardMaterial({
    map: pavement.diff, normalMap: pavement.nor, roughnessMap: pavement.arm, aoMap: pavement.arm, roughness: 1, metalness: 0,
    color: new THREE.Color(0.85, 0.85, 0.88),
  }), { uniforms, puddles: 0.55, joints: 1.0 });

  // aceras (llegan bajo las fachadas) y suelo del callejón
  const geos = [
    plane(road, facade + 1, zc - len / 2, zc + len / 2, curb, 2),
    plane(-facade - 1, -road, zc - len / 2, zc + len / 2, curb, 2),
    plane(facade + 0.5, alleyEnd, alley[0], alley[1], curb, 2),
  ];
  // bordillos
  const curbGeo = (x, dir) => {
    const g = new THREE.PlaneGeometry(len, curb);
    g.rotateY(dir > 0 ? -Math.PI / 2 : Math.PI / 2);
    g.translate(x, curb / 2, zc);
    const uv = g.attributes.uv, p = g.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getZ(i) / 2, p.getY(i) / 2);
    return g;
  };
  geos.push(curbGeo(road, 1), curbGeo(-road, -1));
  const walk = new THREE.Group();
  for (const g of geos) {
    const m = new THREE.Mesh(g, walkMat);
    m.receiveShadow = true;
    walk.add(m);
  }
  return { roadMesh, walk };
}

/** Altura del suelo para el recorrido a pie. */
export function streetHeight(x) {
  return Math.abs(x) > STREET.road ? STREET.curb : 0;
}
