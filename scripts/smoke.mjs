// Prueba de humo: compila (si hace falta), sirve dist/ y abre cada escenario en Chrome sin ventana.
// Comprueba que carga sin errores, que la imagen no sale negra y los presupuestos de rendimiento.
//   node scripts/smoke.mjs [--sin-build] [--escena=costa]
// Variables: CHROME_PATH (ruta de Chrome), PUERTO (4310 por defecto).
import { spawn, execSync } from 'node:child_process';
import { readdirSync, statSync, existsSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const PORT = +(process.env.PUERTO || 4310);
const BASE = `http://localhost:${PORT}/Escenarios3D/`;
const only = args.find((a) => a.startsWith('--escena='))?.split('=')[1];
const CHROME = process.env.CHROME_PATH || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium',
].find(existsSync);

// Presupuestos (ver docs/ARQUITECTURA.md). Holgados para el runner de CI sin GPU.
const BUDGET = {
  entryGzipKB: 40,  // JS de arranque (galería + motor), comprimido
  sceneGzipKB: 60, // código propio de cada escenario, comprimido
  engineGzipKB: 360, // motor: three.js, postprocesado, N8AO (se carga al abrir el primer escenario)
  loadSeconds: process.env.CI ? 90 : 30, // hasta que la escena se muestra
};

if (!args.includes('--sin-build')) execSync('npx vite build', { stdio: 'inherit' });

// ── presupuestos de tamaño ────────────────────────────────────────────
const fails = [];
const js = readdirSync('dist/assets').filter((f) => f.endsWith('.js'));
const gz = (f) => gzipSync(readFileSync('dist/assets/' + f)).length / 1024;
const html = readFileSync('dist/index.html', 'utf8');
const entry = js.filter((f) => html.includes(f));
const entryKB = entry.reduce((a, f) => a + gz(f), 0);
console.log(`JS de arranque: ${entryKB.toFixed(0)} KB gzip (presupuesto ${BUDGET.entryGzipKB})`);
if (entryKB > BUDGET.entryGzipKB) fails.push(`JS de arranque ${entryKB.toFixed(0)} KB > ${BUDGET.entryGzipKB} KB`);
const engineFiles = js.filter((f) => /^(engine|controls|three\.core|three\.module)-/.test(f));
if (!engineFiles.some((f) => f.startsWith('engine-'))) fails.push('sin chunk propio para el motor (¿se importa de forma estática?)');
const engineKB = engineFiles.reduce((a, f) => a + gz(f), 0);
console.log(`Motor (three.js + postprocesado + controles): ${engineKB.toFixed(0)} KB gzip (presupuesto ${BUDGET.engineGzipKB})`);
if (engineKB > BUDGET.engineGzipKB) fails.push(`motor ${engineKB.toFixed(0)} KB > ${BUDGET.engineGzipKB} KB`);
const sceneIds = ['costa', 'bosque', 'interior', 'ciudad', 'desierto', 'arrecife', 'cumbre', 'cueva', 'volcan', 'luna', 'neon'];
for (const id of sceneIds) {
  const f = js.find((x) => x.startsWith(id + '-'));
  if (!f) { fails.push(`sin chunk propio para «${id}» (¿se perdió la carga diferida?)`); continue; }
  const kb = gz(f);
  console.log(`  chunk ${id}: ${kb.toFixed(1)} KB gzip`);
  if (kb > BUDGET.sceneGzipKB) fails.push(`chunk ${id} ${kb.toFixed(0)} KB > ${BUDGET.sceneGzipKB} KB`);
}
const big = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = `${d}/${f}`; const s = statSync(p); if (s.isDirectory()) walk(p); else if (s.size > 8 * 1024 * 1024) big.push(p); } };
walk('dist');
if (big.length) fails.push('archivos de más de 8 MB: ' + big.join(', '));

// ── servidor y navegador ──────────────────────────────────────────────
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
const stop = () => { try { server.kill(); } catch {} };
process.on('exit', stop);
for (let i = 0; i < 50; i++) {
  try { if ((await fetch(BASE)).ok) break; } catch {}
  await new Promise((r) => setTimeout(r, 200));
}

if (!CHROME) { console.error('No encuentro Chrome: define CHROME_PATH.'); process.exit(1); }
const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--use-angle=' + (process.platform === 'darwin' ? 'metal' : 'swiftshader'), '--no-sandbox'],
});
const results = [];
try {
  // accesibilidad básica de la galería: nombre accesible en cada control e idioma del documento
  {
    const page = await browser.newPage();
    await page.goto(BASE, { waitUntil: 'load' });
    const a11y = await page.evaluate(() => {
      const bad = [];
      for (const el of document.querySelectorAll('button, select, input, a[href]')) {
        const name = el.getAttribute('aria-label') || el.textContent.trim() || el.title || el.closest('label')?.textContent.trim();
        if (!name) bad.push(el.id || el.outerHTML.slice(0, 60));
      }
      if (document.documentElement.lang !== 'es') bad.push('<html lang> distinto de es');
      if (!document.querySelector('h1')) bad.push('falta un h1');
      return bad;
    });
    console.log(`Accesibilidad: ${a11y.length ? a11y.length + ' problemas' : 'OK'}`);
    if (a11y.length) fails.push('accesibilidad: ' + a11y.join(', '));
    await page.close();
  }
  for (const id of only ? [only] : sceneIds) {
    const page = await browser.newPage();
    await page.setViewport({ width: 960, height: 540 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource.*404/.test(m.text())) errors.push(m.text().slice(0, 300)); });
    const t0 = Date.now();
    await page.goto(`${BASE}?calidad=bajo&modo=cinematic&plano=0&t=0.5#${id}`, { waitUntil: 'load' });
    let shown = false;
    try {
      await page.waitForFunction(() => document.querySelector('#loading')?.classList.contains('hidden') && !document.querySelector('#hud')?.classList.contains('hidden'),
        { timeout: BUDGET.loadSeconds * 1000, polling: 250 });
      shown = true;
    } catch {}
    const loadS = (Date.now() - t0) / 1000;
    await new Promise((r) => setTimeout(r, 2500));
    // brillo medio de la imagen: descarta una pantalla negra o sin dibujar
    const lum = await page.evaluate(async () => {
      const e = window.__engine;
      if (!e) return -1;
      const blob = await e.capture(0.25);
      const bmp = await createImageBitmap(blob);
      const c = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d');
      c.drawImage(bmp, 0, 0);
      const d = c.getImageData(0, 0, bmp.width, bmp.height).data;
      let s = 0;
      for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
      return s / (d.length / 4) / 3;
    }).catch((e) => { errors.push('captura: ' + e.message); return -1; });
    const info = await page.evaluate(() => ({ fps: document.querySelector('#fps')?.textContent, calls: window.__engine?.renderer.info.render.calls }));
    const ok = shown && errors.length === 0 && lum > 4;
    results.push({ id, ok, carga_s: +loadS.toFixed(1), brillo: Math.round(lum), ...info, errores: errors.slice(0, 3) });
    if (!shown) fails.push(`${id}: no terminó de cargar en ${BUDGET.loadSeconds} s`);
    if (errors.length) fails.push(`${id}: ${errors.length} errores (${errors[0]})`);
    if (shown && lum <= 4) fails.push(`${id}: imagen negra (brillo ${lum.toFixed(1)})`);
    await page.close();
  }
} finally {
  await browser.close();
  stop();
}
console.table(results.map(({ errores, ...r }) => r));
if (fails.length) { console.error('\nFALLOS:\n- ' + fails.join('\n- ')); process.exit(1); }
console.log('\nPrueba de humo: TODO OK');
process.exit(0);
