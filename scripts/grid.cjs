// Hoja de contactos: node scripts/grid.cjs salida.png a.png b.png ...
const sharp = require('sharp');
const [out, ...imgs] = process.argv.slice(2);
(async () => {
  const tiles = await Promise.all(imgs.map((n) => sharp(n).resize(800, 450).toBuffer()));
  const rows = Math.ceil(imgs.length / 2);
  await sharp({ create: { width: 1600, height: rows * 450, channels: 3, background: '#000' } })
    .composite(tiles.map((b, i) => ({ input: b, left: (i % 2) * 800, top: Math.floor(i / 2) * 450 }))).png().toFile(out);
})();
