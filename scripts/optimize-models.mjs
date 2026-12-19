// Convierte los modelos glTF descargados (public/assets/models/<n>/<n>.gltf + .bin + texturas WebP)
// en un único <n>.glb con geometría cuantizada y comprimida con meshopt (EXT_meshopt_compression).
// Las texturas ya son WebP (EXT_texture_webp): se incrustan tal cual.
//   node scripts/optimize-models.mjs [--borrar-originales]
import { readdirSync, existsSync, rmSync, statSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, quantize, meshopt, reorder, simplify } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
await MeshoptSimplifier.ready;
// modelos que se instancian por miles: se simplifican (fracción de triángulos que se conserva)
const SIMPLIFY = { moon_rock_01: 0.12, moon_rock_03: 0.3, moon_rock_05: 0.2 };
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder,
});
const DIR = 'public/assets/models/';
const removeOriginals = process.argv.includes('--borrar-originales');
const kb = (n) => (n / 1024).toFixed(0) + ' KB';

for (const name of readdirSync(DIR).sort()) {
  const src = `${DIR}${name}/${name}.gltf`, out = `${DIR}${name}/${name}.glb`;
  if (!existsSync(src)) { if (!existsSync(out)) console.warn('· sin modelo:', name); continue; }
  const files = readdirSync(DIR + name).map((f) => `${DIR}${name}/${f}`);
  const before = files.reduce((a, f) => a + statSync(f).size, 0);
  const doc = await io.read(src);
  const simp = SIMPLIFY[name] ? [simplify({ simplifier: MeshoptSimplifier, ratio: SIMPLIFY[name], error: 0.02 })] : [];
  await doc.transform(dedup(), prune(), weld(), ...simp, reorder({ encoder: MeshoptEncoder }), quantize(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(out, doc);
  const after = statSync(out).size;
  console.log(`✓ ${name}: ${kb(before)} → ${kb(after)}`);
  if (removeOriginals) for (const f of files) if (f !== out) rmSync(f);
}
