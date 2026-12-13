import * as THREE from 'three';

// Rótulos horizontales (512×128 en el atlas) y verticales (128×512).
export const H_WORDS = ['BAR', 'CAFÉ', 'RAMEN', 'KARAOKE', 'ABIERTO', 'PIZZA', 'TATUAJES', 'LAVANDERÍA', 'FARMACIA', 'LIBROS', '24 H', 'CINE', 'BILLAR', 'DISCOS', 'FRUTERÍA', 'SUSHI', 'CERVEZA', 'TACOS'];
export const V_WORDS = ['HOTEL', 'BAR', 'CINE', 'HOSTAL', 'CLUB', 'DANCE', 'TAXI', 'SALÓN'];
export const NEON_COLORS = [
  [1.0, 0.12, 0.45], [0.1, 0.75, 1.0], [1.0, 0.1, 0.06], [0.15, 1.0, 0.35],
  [1.0, 0.45, 0.06], [0.6, 0.2, 1.0], [0.9, 0.9, 1.0], [1.0, 0.85, 0.2],
];

const AW = 2048, AH = 1024;

/** Atlas de letreros: canal R = halo difuso, canal G = tubo de neón. */
export function createNeonAtlas() {
  const cv = document.createElement('canvas');
  cv.width = AW; cv.height = AH;
  const g = cv.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, AW, AH);
  const slots = { h: [], v: [] };

  const draw = (fn, glowColor, coreColor) => {
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.strokeStyle = glowColor; g.fillStyle = glowColor;
    g.shadowColor = glowColor; g.shadowBlur = 26; g.lineWidth = 16;
    fn(true);
    g.shadowBlur = 0; g.strokeStyle = coreColor; g.lineWidth = 6;
    fn(false);
    g.restore();
  };
  const font = (px) => `600 ${px}px "Avenir Next", "Helvetica Neue", Arial, sans-serif`;

  H_WORDS.forEach((w, i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const x = col * 512, y = row * 128;
    slots.h.push([x / AW, 1 - (y + 128) / AH, 512 / AW, 128 / AH]);
    g.save();
    g.beginPath(); g.rect(x, y, 512, 128); g.clip();
    let px = 84;
    g.font = font(px);
    while (g.measureText(w).width > 440 && px > 30) { px -= 4; g.font = font(px); }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const tw = g.measureText(w).width;
    draw(() => {
      g.strokeText(w, x + 256, y + 66);
      // marco redondeado alrededor del texto
      const r = 22, bx = x + 256 - tw / 2 - 30, by = y + 14, bw = tw + 60, bh = 100;
      g.beginPath();
      g.roundRect(bx, by, bw, bh, r);
      g.stroke();
    }, 'rgb(255,0,0)', 'rgb(0,255,0)');
    g.restore();
  });

  V_WORDS.forEach((w, i) => {
    const col = i % 4, row = Math.floor(i / 4);
    const x = 1536 + col * 128, y = row * 512;
    slots.v.push([x / AW, 1 - (y + 512) / AH, 128 / AW, 512 / AH]);
    g.save();
    g.beginPath(); g.rect(x, y, 128, 512); g.clip();
    const letters = [...w];
    const step = Math.min(92, 440 / letters.length);
    g.font = font(Math.min(84, step * 0.95));
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const y0 = y + 256 - (step * (letters.length - 1)) / 2;
    draw(() => {
      letters.forEach((ch, k) => g.strokeText(ch, x + 64, y0 + k * step));
      g.beginPath(); g.roundRect(x + 10, y + 14, 108, 484, 26); g.stroke();
    }, 'rgb(255,0,0)', 'rgb(0,255,0)');
    g.restore();
  });

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 8;
  return { tex, slots };
}

/**
 * Letreros de neón fusionados en una sola malla (mezcla aditiva, parpadeo por letrero).
 * signs: [{ center: Vector3, right: Vector3 (ancho), up: Vector3 (alto), slot: [u,v,w,h], color: [r,g,b], power, flicker }]
 */
export function createNeonMesh(signs, atlas, uniforms) {
  const pos = [], uv = [], col = [], flk = [], idx = [];
  for (const s of signs) {
    const b = pos.length / 3;
    const [u0, v0, uw, vh] = s.slot;
    const corners = [[-0.5, -0.5, 0, 0], [0.5, -0.5, 1, 0], [0.5, 0.5, 1, 1], [-0.5, 0.5, 0, 1]];
    for (const [a, c, su, sv] of corners) {
      const p = s.center.clone().addScaledVector(s.right, a).addScaledVector(s.up, c);
      pos.push(p.x, p.y, p.z);
      uv.push(u0 + su * uw, v0 + sv * vh);
      col.push(s.color[0] * s.power, s.color[1] * s.power, s.color[2] * s.power);
      flk.push(s.flicker);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aFlick', new THREE.Float32BufferAttribute(flk, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const mat = new THREE.MeshBasicMaterial({
    map: atlas, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aFlick; varying float vFlick;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvFlick = aFlick;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uTime; varying float vFlick;
        float neonFlicker(float seed, float t) {
          if (seed <= 0.0) return 1.0;
          float k = floor(t * 14.0 + seed * 97.0);
          float r = fract(sin(k * 12.9898 + seed * 78.233) * 43758.5453);
          float burst = step(0.6, fract(sin(floor(t * 0.7 + seed * 13.0) * 4.1) * 9137.1));
          return mix(1.0, step(0.45, r) * 0.9 + 0.1, burst);
        }`)
      .replace('#include <map_fragment>', '')
      .replace('#include <color_fragment>', `
        vec4 tx = texture2D(map, vMapUv);
        float fl = neonFlicker(vFlick, uTime);
        diffuseColor.rgb = (vColor.rgb * (tx.g * 2.2 + tx.r * 0.45) + tx.g * tx.g * 0.6 * (vColor.rgb + 0.15)) * fl;
        diffuseColor.a = 1.0;`);
  };
  const mesh = new THREE.Mesh(g, mat);
  mesh.renderOrder = 3;
  return mesh;
}

/** Halo difuso alrededor de fuentes de luz (billboards aditivos, también se reflejan en los charcos). */
export function createHalos(items) {
  const geo = new THREE.PlaneGeometry(1, 1);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */`
      varying vec2 vUv; varying vec3 vCol; varying float vFade;
      void main() {
        vUv = uv;
        vec3 c = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float s = length(instanceMatrix[0].xyz);
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 toCam = normalize(cameraPosition - c);
        float d = distance(cameraPosition, c);
        c += toCam * min(1.2, d * 0.3);
        vec3 wp = c + (right * position.x + up * position.y) * s;
        vCol = instanceColor;
        vFade = smoothstep(0.5, 3.0, d) * (1.0 - smoothstep(60.0, 140.0, d));
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vUv; varying vec3 vCol; varying float vFade;
      void main() {
        float r = length(vUv - 0.5) * 2.0;
        float a = exp(-r * r * 5.0) * 0.8 + exp(-r * r * 40.0) * 0.6;
        a *= 1.0 - smoothstep(0.85, 1.0, r);
        gl_FragColor = vec4(vCol * a * vFade, 1.0);
      }`,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), c = new THREE.Color();
  items.forEach((it, i) => {
    mesh.setMatrixAt(i, m.compose(it.pos, q, s.setScalar(it.size)));
    mesh.setColorAt(i, c.setRGB(it.color[0] * it.power, it.color[1] * it.power, it.color[2] * it.power));
  });
  mesh.count = items.length;
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return mesh;
}
