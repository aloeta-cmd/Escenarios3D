// Descarga recursos CC0 de Poly Haven y los convierte a WebP (repo ligero).
// Uso: npm run assets   (omite lo que ya existe)
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const TEX_OUT = path.resolve('public/assets/textures');
const MODEL_OUT = path.resolve('public/assets/models');

// [asset, resolución origen, tamaño final]
const TEXTURES = [
  // costa
  ['rock_face_04', '2k', 2048],
  ['coast_sand_05', '1k', 1024],
  ['grass_path_2', '1k', 1024],
  ['rock_boulder_dry', '1k', 1024],
  // bosque
  ['brown_mud_leaves_01', '2k', 2048],
  ['rocky_trail', '1k', 1024],
  ['mossy_rock', '1k', 1024],
  // ciudad
  ['asphalt_02', '2k', 2048],
  ['concrete_floor_worn_001', '1k', 1024],
  ['red_brick_03', '1k', 1024],
  ['painted_plaster_wall', '1k', 1024],
  ['concrete_wall_008', '1k', 1024],
  // interior
  ['wood_floor', '2k', 2048],
  ['concrete_wall_007', '1k', 1024],
  ['oak_veneer_01', '1k', 1024],
  // desierto
  ['red_sand', '2k', 2048],
  ['mud_cracked_dry_03', '1k', 1024],
  ['rock_face', '1k', 1024],
  ['worn_rock_natural_01', '1k', 1024],
  // arrecife
  ['sand_01', '1k', 1024],
  ['coral_ground_02', '1k', 1024],
  // cumbre nevada
  ['snow_02', '2k', 2048],
  ['dark_rock_02', '1k', 1024],
  // volcán
  ['gravel_floor_02', '1k', 1024],
  // luna
  ['moon_01', '2k', 2048],
  ['moon_dusted_02', '1k', 1024],
];
const MAPS = { diff: 'Diffuse', nor: 'nor_gl', arm: 'arm' };

// Modelos glTF: se reescriben las texturas a WebP.
const MODELS = [
  'fern_02', 'rock_moss_set_01', 'dead_tree_trunk', 'tree_stump_01',
  'street_lamp_02', 'covered_car', 'metal_trash_can', 'modular_fire_escape', 'rollershutter_door',
  'utility_box_01', 'water_manhole_cover', 'exterior_aircon_unit',
  'sofa_02', 'modern_arm_chair_01', 'coffee_table_round_01', 'potted_plant_02', 'potted_plant_04',
  'steel_frame_shelves_01', 'modern_ceiling_lamp_01', 'wooden_table_02', 'Ottoman_01',
  'lambis_shell',
  'moon_rock_01', 'moon_rock_03', 'moon_rock_05',
];

const exists = async (p) => fs.access(p).then(() => true, () => false);
const get = async (url) => Buffer.from(await (await fetch(url)).arrayBuffer());
const files = async (asset) => (await fetch(`https://api.polyhaven.com/files/${asset}`)).json();

for (const [asset, res, size] of TEXTURES) {
  const dir = path.join(TEX_OUT, asset);
  await fs.mkdir(dir, { recursive: true });
  let f = null;
  for (const [short, key] of Object.entries(MAPS)) {
    const dest = path.join(dir, `${short}.webp`);
    if (await exists(dest) || await exists(dest.replace(/\.webp$/, ".ktx2"))) continue;
    f ??= await files(asset);
    await sharp(await get(f[key][res].jpg.url)).resize(size, size)
      .webp({ quality: short === 'nor' ? 90 : 82 }).toFile(dest);
    console.log('✓', asset, short);
  }
}

// Abeto: corteza y atlas de ramitas (color + alfa en un único WebP).
{
  const dir = path.join(TEX_OUT, 'fir_tree_01');
  await fs.mkdir(dir, { recursive: true });
  if (!(await exists(path.join(dir, 'twig.webp')))) {
    const f = await files('fir_tree_01');
    const diff = await sharp(await get(f.twig_diff['2k'].jpg.url)).resize(1024, 1024).removeAlpha().raw().toBuffer();
    const alpha = await sharp(await get(f.twig_alpha['2k'].jpg.url)).resize(1024, 1024).greyscale().raw().toBuffer();
    const rgba = Buffer.alloc(1024 * 1024 * 4);
    for (let i = 0; i < 1024 * 1024; i++) {
      rgba[i * 4] = diff[i * 3]; rgba[i * 4 + 1] = diff[i * 3 + 1]; rgba[i * 4 + 2] = diff[i * 3 + 2]; rgba[i * 4 + 3] = alpha[i];
    }
    await sharp(rgba, { raw: { width: 1024, height: 1024, channels: 4 } }).webp({ quality: 85, alphaQuality: 90 }).toFile(path.join(dir, 'twig.webp'));
    await sharp(await get(f.twig_nor_gl['1k'].jpg.url)).webp({ quality: 88 }).toFile(path.join(dir, 'twig_nor.webp'));
    for (const [short, key] of [['diff', 'bark_diff'], ['nor', 'bark_nor_gl'], ['arm', 'bark_arm']]) {
      await sharp(await get(f[key]['1k'].jpg.url)).webp({ quality: short === 'nor' ? 90 : 82 }).toFile(path.join(dir, `bark_${short}.webp`));
    }
    console.log('✓ fir_tree_01 (ramitas + corteza)');
  }
}

for (const asset of MODELS) {
  const dir = path.join(MODEL_OUT, asset);
  const gltfPath = path.join(dir, `${asset}.gltf`);
  if (await exists(gltfPath) || await exists(path.join(dir, `${asset}.glb`))) continue;
  await fs.mkdir(dir, { recursive: true });
  const f = await files(asset);
  const entry = f.gltf['1k'].gltf;
  const gltf = await (await fetch(entry.url)).json();
  for (const [rel, inc] of Object.entries(entry.include)) {
    const buf = await get(inc.url);
    const name = path.basename(rel);
    if (/\.(jpg|png)$/i.test(name)) {
      const webp = name.replace(/\.(jpg|png)$/i, '.webp');
      if (/_diff_/.test(name) && f.Alpha) {
        // material con recorte (MASK): incrustar el canal alfa
        const { data: rgb, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        const a = await sharp(await get(f.Alpha['1k'].jpg.url)).resize(info.width, info.height).removeAlpha().greyscale().raw().toBuffer();
        const n = info.width * info.height, step = a.length / n;
        const rgba = Buffer.alloc(n * 4);
        for (let i = 0; i < n; i++) {
          rgba[i * 4] = rgb[i * 3]; rgba[i * 4 + 1] = rgb[i * 3 + 1]; rgba[i * 4 + 2] = rgb[i * 3 + 2]; rgba[i * 4 + 3] = a[i * step];
        }
        await sharp(rgba, { raw: { width: info.width, height: info.height, channels: 4 } }).webp({ quality: 82, alphaQuality: 90 }).toFile(path.join(dir, webp));
      } else {
        await sharp(buf).webp({ quality: /nor/.test(name) ? 88 : 80 }).toFile(path.join(dir, webp));
      }
      for (const img of gltf.images ?? []) if (img.uri && img.uri.endsWith(name)) { img.uri = webp; delete img.mimeType; }
    } else {
      await fs.writeFile(path.join(dir, name), buf);
      for (const b of gltf.buffers ?? []) if (b.uri && b.uri.endsWith(name)) b.uri = name;
    }
  }
  await fs.writeFile(gltfPath, JSON.stringify(gltf));
  console.log('✓ modelo', asset);
}

// empaqueta los modelos nuevos en .glb con meshopt y borra los originales
const { execFileSync } = await import('node:child_process');
execFileSync(process.execPath, ['scripts/optimize-models.mjs', '--borrar-originales'], { stdio: 'inherit' });
// y las texturas PBR a KTX2
execFileSync(process.execPath, ['scripts/encode-ktx2.mjs', '--borrar-webp'], { stdio: 'inherit' });
