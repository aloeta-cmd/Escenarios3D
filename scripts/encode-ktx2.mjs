// Codifica los juegos de texturas PBR (public/assets/textures/<n>/{diff,nor,arm}.webp) a KTX2 (Basis ETC1S
// con mipmaps). En la GPU ocupan 4–6 veces menos que una imagen descomprimida y el navegador las
// transcodifica al formato que soporte (BC7, ASTC, ETC2…, o RGBA sin comprimir como último recurso).
//   node scripts/encode-ktx2.mjs [--borrar-webp]
import { readdirSync, existsSync, readFileSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { encodeToKTX2 } from 'ktx2-encoder';
import sharp from 'sharp';

const DIR = 'public/assets/textures/';
const removeWebp = process.argv.includes('--borrar-webp');
const imageDecoder = async (b) => {
  const { data, info } = await sharp(b).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
};
const OPTS = {
  // isYFlip: las texturas comprimidas no se voltean al subirlas; así coinciden con las WebP (flipY)
  diff: { isSetKTX2SRGBTransferFunc: true, perceptual: true, qualityLevel: 160 },
  nor: { isNormalMap: true, qualityLevel: 200 },
  arm: { qualityLevel: 128 },
};
// la salida del codificador (wasm) es muy verbosa: se silencia mientras trabaja
const log = console.log;
const quiet = (on) => { console.log = on ? () => {} : log; };
let total = [0, 0];
for (const set of readdirSync(DIR).sort()) {
  for (const map of Object.keys(OPTS)) {
    const src = `${DIR}${set}/${map}.webp`, out = `${DIR}${set}/${map}.ktx2`;
    if (!existsSync(src)) continue;
    if (!existsSync(out) || statSync(out).mtimeMs < statSync(src).mtimeMs) {
      quiet(true);
      const data = await encodeToKTX2(new Uint8Array(readFileSync(src)), {
        isUASTC: false, generateMipmap: true, isYFlip: true, compressionLevel: 2, imageDecoder, ...OPTS[map],
      });
      quiet(false);
      writeFileSync(out, data);
    }
    const a = statSync(src).size, b = statSync(out).size;
    total[0] += a; total[1] += b;
    log(`✓ ${set}/${map}: ${(a / 1024).toFixed(0)} → ${(b / 1024).toFixed(0)} KB`);
    if (removeWebp) rmSync(src);
  }
}
log(`Total: WebP ${(total[0] / 1048576).toFixed(1)} MB → KTX2 ${(total[1] / 1048576).toFixed(1)} MB`);
