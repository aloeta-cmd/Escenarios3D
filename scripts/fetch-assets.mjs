// Descarga texturas CC0 de Poly Haven y las convierte a WebP (repo ligero).
// Uso: npm run assets
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const OUT = path.resolve('public/assets/textures');
// [asset, resolución origen, tamaño final]
const TEXTURES = [
  ['rock_face_04', '2k', 2048],
  ['coast_sand_05', '1k', 1024],
  ['grass_path_2', '1k', 1024],
  ['rock_boulder_dry', '1k', 1024],
];
const MAPS = { diff: 'Diffuse', nor: 'nor_gl', arm: 'arm' };

for (const [asset, res, size] of TEXTURES) {
  const files = await (await fetch(`https://api.polyhaven.com/files/${asset}`)).json();
  const dir = path.join(OUT, asset);
  await fs.mkdir(dir, { recursive: true });
  for (const [short, key] of Object.entries(MAPS)) {
    const dest = path.join(dir, `${short}.webp`);
    try { await fs.access(dest); continue; } catch {}
    const url = files[key][res].jpg.url;
    const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
    await sharp(buf).resize(size, size).webp({ quality: short === 'nor' ? 90 : 82 }).toFile(dest);
    console.log('✓', asset, short);
  }
}
