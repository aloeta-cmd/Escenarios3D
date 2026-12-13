// Genera los iconos y capturas del manifiesto a partir de vistas renderizadas (shots/).
import sharp from 'sharp';
const src = 'shots/ic2.png';
const out = 'public/icons/';
// recorte centrado algo cerrado para que el farallón llene el icono
const base = sharp(src).extract({ left: 120, top: 90, width: 660, height: 660 });
const buf = await base.toBuffer();
for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['maskable-512.png', 512], ['apple-touch-icon.png', 180], ['favicon-32.png', 32]]) {
  await sharp(buf).resize(size, size).png({ compressionLevel: 9 }).toFile(out + name);
}
for (const [id, f] of [['costa', 'shots/thumb_a.png'], ['bosque', 'shots/thumb_b.png'], ['ciudad', 'shots/thumb_c.png'], ['interior', 'shots/thumb_d.png']]) {
  await sharp(f).resize(1280, 800).webp({ quality: 78 }).toFile(`public/screenshots/${id}.webp`);
}
console.log('ok');
