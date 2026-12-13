import * as THREE from 'three';

const BASE = import.meta.env.BASE_URL + 'assets/textures/';

/** Carga diff/nor/arm (WebP) de una textura PBR. */
export function loadPBR(name, manager, renderer) {
  const loader = new THREE.TextureLoader(manager);
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const load = (map, srgb) => {
    const t = loader.load(`${BASE}${name}/${map}.webp`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(8, aniso);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { diff: load('diff', true), nor: load('nor', false), arm: load('arm', false) };
}

/** Mapa de normales tileable generado por código: suma de ondas con frecuencias enteras. */
export function createWaterNormalTexture(size = 256, seed = 3) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const waves = [];
  for (let i = 0; i < 48; i++) {
    const kmag = 1 + Math.floor(Math.pow(rnd(), 1.8) * 22);
    const ang = rnd() * Math.PI * 2;
    const kx = Math.round(Math.cos(ang) * kmag), ky = Math.round(Math.sin(ang) * kmag);
    if (kx === 0 && ky === 0) continue;
    waves.push([kx, ky, 1 / Math.pow(Math.hypot(kx, ky), 1.15), rnd() * Math.PI * 2]);
  }
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let v = 0;
    for (const [kx, ky, a, p] of waves) v += a * Math.sin((2 * Math.PI * (kx * x + ky * y)) / size + p);
    h[y * size + x] = v;
  }
  let min = Infinity, max = -Infinity;
  for (const v of h) { min = Math.min(min, v); max = Math.max(max, v); }
  const data = new Uint8Array(size * size * 4);
  const strength = 2.2;
  const n = new THREE.Vector3();
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x;
    const dx = h[y * size + ((x + 1) % size)] - h[y * size + ((x - 1 + size) % size)];
    const dy = h[((y + 1) % size) * size + x] - h[((y - 1 + size) % size) * size + x];
    n.set(-dx * strength, -dy * strength, 1).normalize();
    data[i * 4] = (n.x * 0.5 + 0.5) * 255;
    data[i * 4 + 1] = (n.y * 0.5 + 0.5) * 255;
    data[i * 4 + 2] = (n.z * 0.5 + 0.5) * 255;
    data[i * 4 + 3] = ((h[i] - min) / (max - min)) * 255; // altura → ruido para espuma
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
