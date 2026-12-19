import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createNoise2D, mulberry32, smoothstep } from '../../core/noise.js';
import { addWorldVaryings } from '../../core/materials.js';

/**
 * Aguja de arenisca: columna erosionada con repisas por estratos, cintura estrecha y remate plano.
 * h: altura; r: radio en la base. Geometría generada por código.
 */
export function spireGeometry(seed, h, r, { radial = 40, rings = 70 } = {}) {
  const n = createNoise2D(seed), n2 = createNoise2D(seed + 5);
  const g = new THREE.CylinderGeometry(1, 1, 1, radial, rings, false);
  g.translate(0, 0.5, 0);
  const p = g.attributes.position;
  const bandH = 9 + (seed % 5) * 2;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(z, x);
    const yy = y * h;
    // perfil: base ancha, cintura, capitel
    let prof = 1 - 0.3 * smoothstep(0.0, 0.7, y) + 0.06 * smoothstep(0.85, 0.98, y);
    // estratos: cada banda sobresale un poco en su parte alta (repisas)
    const f = (yy / bandH) % 1;
    prof *= 1 - 0.07 * smoothstep(0.75, 1, f) + 0.04 * (n2(yy * 0.05, 3) * 0.5 + 0.5);
    const noise = 0.3 * n(Math.cos(a) * 1.1 + yy * 0.004, Math.sin(a) * 1.1 + yy * 0.003) + 0.12 * Math.abs(n2(Math.cos(a) * 4, Math.sin(a) * 4 + yy * 0.008)) + 0.05 * n(a * 9, yy * 0.06);
    const rad = r * prof * (1 + noise);
    const top = y > 0.999 || (y > 0.99 && Math.hypot(x, z) < 0.99);
    if (top) { p.setXYZ(i, x * rad, h * (1 + 0.01 * n(x * 3, z * 3)), z * rad); continue; }
    p.setXYZ(i, Math.cos(a) * rad * Math.hypot(x, z), yy, Math.sin(a) * rad * Math.hypot(x, z));
  }
  g.computeVertexNormals();
  return g;
}

/** Arco natural: tubo grueso a lo largo de una semielipse, con sección irregular. */
export function archGeometry(seed, span, h, thick) {
  const n = createNoise2D(seed);
  const segs = 90, radial = 24;
  const pos = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, ang = Math.PI * t;
    const c = new THREE.Vector3(-Math.cos(ang) * span / 2, Math.sin(ang) * h, 0);
    const tan = new THREE.Vector3(Math.sin(ang) * span / 2, Math.cos(ang) * h, 0).normalize();
    const nrm = new THREE.Vector3(-tan.y, tan.x, 0);
    const b = new THREE.Vector3(0, 0, 1);
    const k = 1 + 1.4 * Math.pow(Math.abs(t - 0.5) * 2, 3); // más grueso en los pies
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const rr = thick * k * (1 + 0.3 * n(t * 6, Math.cos(a) * 1.5) + 0.12 * n(t * 25, Math.sin(a) * 2));
      const v = c.clone().addScaledVector(nrm, Math.cos(a) * rr * 0.7).addScaledVector(b, Math.sin(a) * rr * 1.2);
      pos.push(v.x, v.y, v.z);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, bb = a + radial + 1;
    idx.push(a, bb, a + 1, bb, bb + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Ruinas de diseño propio, de escala colosal y medio enterradas: una puerta de dos pilares con el dintel
 * partido, una cúpula rota, una columnata con columnas caídas y un basamento que engulle una duna.
 * Devuelve la geometría en coordenadas del mundo.
 */
export function ruinsGeometry(height, { x = 0, z = 0, dir = 0 }) {
  const rand = mulberry32(17);
  const parts = [];
  const place = (g, px, pz, { y = 0, rx = 0, ry = 0, rz = 0, sink = 0 } = {}) => {
    const wx = x + Math.cos(dir) * px - Math.sin(dir) * pz, wz = z + Math.sin(dir) * px + Math.cos(dir) * pz;
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry + dir, rz, 'YXZ')));
    g.translate(wx, height(wx, wz) + y - sink, wz);
    parts.push(g);
  };
  const block = (w, h, d, chamfer = 0.04) => {
    const g = new THREE.BoxGeometry(w, h, d, Math.max(1, Math.round(w / 6)), Math.max(1, Math.round(h / 6)), Math.max(1, Math.round(d / 6)));
    // aristas gastadas: se redondean un poco desplazando los vértices de las esquinas hacia dentro
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
      const ex = Math.abs(vx) / (w / 2), ey = Math.abs(vy) / (h / 2), ez = Math.abs(vz) / (d / 2);
      const corner = (ex > 0.99) + (ey > 0.99) + (ez > 0.99);
      if (corner >= 2) { const k = 1 - chamfer * (0.6 + rand() * 0.8); p.setXYZ(i, vx * (ex > 0.99 ? k : 1), vy, vz * (ez > 0.99 ? k : 1)); }
    }
    return g.toNonIndexed();
  };

  const S = 1.8; // escala colosal
  // puerta: dos pilares inclinados y un dintel partido, todo hundido en la arena
  place(block(12 * S, 78 * S, 12 * S), -26 * S, 0, { y: 39 * S, rz: 0.04, sink: 14 * S });
  place(block(12 * S, 70 * S, 12 * S), 26 * S, 0, { y: 35 * S, rz: -0.05, sink: 16 * S });
  place(block(44 * S, 11 * S, 14 * S), -12 * S, 0, { y: 62 * S, rz: 0.05 });
  place(block(30 * S, 11 * S, 14 * S), 30 * S, 6, { y: 7 * S, rz: 0.5, ry: 0.3, sink: 5 * S });
  place(block(16 * S, 5 * S, 16 * S), -26 * S, 0, { y: 56 * S });

  // cúpula rota medio enterrada, al fondo
  const dome = new THREE.SphereGeometry(70 * S, 48, 24, 0.4, Math.PI * 1.35, 0, Math.PI * 0.42);
  const dp = dome.attributes.position;
  for (let i = 0; i < dp.count; i++) { // borde roto
    const vx = dp.getX(i), vy = dp.getY(i), vz = dp.getZ(i);
    if (vy < 70 * S * 0.3) dp.setY(i, vy - rand() * 6);
    dp.setXYZ(i, vx, dp.getY(i), vz);
  }
  const inner = dome.clone(); inner.scale(0.93, 0.93, 0.93);
  const idx = inner.index.array; for (let i = 0; i < idx.length; i += 3) { const t = idx[i]; idx[i] = idx[i + 2]; idx[i + 2] = t; }
  const in2 = inner.toNonIndexed(); const na = in2.attributes.normal; for (let i = 0; i < na.count; i++) na.setXYZ(i, -na.getX(i), -na.getY(i), -na.getZ(i));
  place(mergeGeometries([dome.toNonIndexed(), in2]), -40 * S, -170 * S, { y: -8 * S, rz: 0.18, ry: 0.6 });

  // columnata: dos hileras de columnas colosales, algunas caídas o partidas
  for (let i = 0; i < 6; i++) for (const side of [-1, 1]) {
    const pz = -45 * S - i * 26 * S, px = side * 30 * S;
    const h = (34 + rand() * 14) * S;
    const col = new THREE.CylinderGeometry(4.2 * S, 4.8 * S, h, 20, 8).toNonIndexed();
    const cap = new THREE.BoxGeometry(11 * S, 3 * S, 11 * S).toNonIndexed(); cap.translate(0, h / 2 + 1.5 * S, 0);
    const g = mergeGeometries([col, cap]);
    const r = rand();
    if (r < 0.3) place(g, px + side * 14 * S, pz, { y: 4 * S, rz: side * 1.5, ry: rand() - 0.5, sink: 2 * S });
    else if (r < 0.5) { const st = new THREE.CylinderGeometry(4.2 * S, 4.8 * S, h * 0.4, 20, 3).toNonIndexed(); place(st, px, pz, { y: h * 0.2, sink: 4 * S }); }
    else place(g, px, pz, { y: h / 2, rx: (rand() - 0.5) * 0.08, rz: (rand() - 0.5) * 0.08, sink: (4 + rand() * 6) * S });
  }

  // basamento que una duna está engullendo
  for (let s = 0; s < 3; s++) place(block((110 - s * 26) * S, 6 * S, (70 - s * 16) * S), 150 * S, -120 * S, { y: (3 + s * 6) * S, ry: 0.3, rz: 0.04, sink: 9 * S });
  // bloques sueltos
  for (let i = 0; i < 34; i++) {
    const a = rand() * Math.PI * 2, r = (40 + rand() * 170) * S;
    const s = (3 + rand() * 6) * S;
    place(block(s * (1 + rand()), s, s * (1 + rand() * 0.6)), Math.cos(a) * r, -110 * S + Math.sin(a) * r * 0.9, { y: s * 0.3, rx: rand() * 0.6, ry: rand() * 6, rz: rand() * 0.6 });
  }

  // las normales originales ya vienen transformadas: no se recalculan (evita facetas en el anillo)
  const geometry = mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); return g; }));
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Piedra triplanar con estratos de color, arena acumulada en las caras que miran arriba y, si carved,
 * relieves geométricos tallados (hiladas y paneles gastados, sin texto) para las ruinas.
 */
export function createStoneMaterial(tex, { scale = 0.05, tint = new THREE.Color(1, 1, 1), carved = false, sandColor = new THREE.Color(0.62, 0.32, 0.16) } = {}) {
  const mat = new THREE.MeshStandardMaterial({ color: tint, roughness: 1, metalness: 0 });
  const uniforms = { rDiff: { value: tex.diff }, rNor: { value: tex.nor }, rArm: { value: tex.arm }, rScale: { value: scale }, uSand: { value: sandColor } };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    addWorldVaryings(shader, { instanced: true });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D rDiff, rNor, rArm; uniform float rScale; uniform vec3 uSand;')
      .replace('#include <map_fragment>', /* glsl */`
        vec3 gN = normalize(vWNrm);
        vec3 tw = triWeights(gN);
        vec3 albedo = mix(triSample(rDiff, vWPos, tw, rScale).rgb, triSample(rDiff, vWPos, tw, rScale * 0.23).rgb, 0.4);
        vec3 arm = triSample(rArm, vWPos, tw, rScale).rgb;
        vec3 tN = triNormal(rNor, vWPos, gN, tw, rScale, 1.3);
        // estratos
        float band = vnoise(vec2(vWPos.y * 0.11, 3.0)) * 0.6 + vnoise(vec2(vWPos.y * 0.45, 9.0)) * 0.4;
        albedo *= mix(vec3(0.8, 0.72, 0.68), vec3(1.15, 1.0, 0.9), band);
        ${carved ? /* glsl */`
        // relieves: paneles y ranuras en una retícula de 6 m alineada con el mundo
        vec3 cp = vWPos / vec3(9.0, 4.5, 9.0);
        vec3 fr = abs(fract(cp) - 0.5);
        float gx = tw.x * min(fr.y, fr.z) + tw.y * min(fr.x, fr.z) + tw.z * min(fr.x, fr.y);
        float groove = 1.0 - smoothstep(0.012, 0.035, gx);
        float panel = step(0.5, hash12(floor(cp.xz) + floor(cp.y) * 7.0));
        float inner = smoothstep(0.2, 0.22, 0.5 - max(tw.x * max(fr.y, fr.z), max(tw.y * max(fr.x, fr.z), tw.z * max(fr.x, fr.y))));
        float wear = smoothstep(0.35, 0.7, vfbm(vWPos.xz * 0.07 + vWPos.y * 0.05));
        albedo *= 1.0 - (0.2 * groove + 0.08 * panel * inner) * (1.0 - wear);
        albedo *= mix(1.0, 0.82, wear * vfbm(vWPos.xy * 0.5));
        arm.r *= 1.0 - 0.5 * groove;` : ''}
        // arena en repisas y caras superiores
        float sandW = smoothstep(0.72, 0.92, gN.y + (vfbm(vWPos.xz * 0.3) - 0.5) * 0.4);
        albedo = mix(albedo, uSand * (0.85 + 0.3 * vfbm(vWPos.xz * 2.0)), sandW);
        tN = normalize(mix(tN, gN, sandW));
        diffuseColor.rgb *= albedo;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(arm.g, 0.4, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(tN, 0.0)).xyz);')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= arm.r; reflectedLight.indirectSpecular *= arm.r * 0.4; reflectedLight.directSpecular *= 0.4;');
  };
  mat.customProgramCacheKey = () => 'stone-desierto-' + carved;
  return mat;
}
