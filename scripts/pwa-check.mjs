// Comprueba la PWA: manifiesto, instalabilidad según Chrome, service worker, caché y carga sin conexión.
// Uso: node scripts/pwa-check.mjs <url-base> [escenario]
import puppeteer from 'puppeteer-core';
const [base = 'http://localhost:4173/Escenarios3D/', scene = 'costa'] = process.argv.slice(2);
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: 'new',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const fail = [];
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  const cdp = await page.createCDPSession();
  await page.goto(base + '?calidad=bajo', { waitUntil: 'load' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await new Promise((r) => setTimeout(r, 1500));

  const man = await cdp.send('Page.getAppManifest');
  console.log('manifiesto:', man.url, man.errors.length ? man.errors : 'sin errores');
  if (man.errors.length) fail.push('manifiesto');
  try {
    const inst = await cdp.send('Page.getInstallabilityErrors');
    console.log('instalabilidad:', inst.installabilityErrors.length ? inst.installabilityErrors : 'instalable');
    if (inst.installabilityErrors.length) fail.push('instalable');
  } catch (e) { console.log('instalabilidad: no disponible en esta versión de Chrome', e.message); }

  // visitar el escenario para que sus recursos queden en caché
  await page.goto(base + '?calidad=bajo#' + scene, { waitUntil: 'load' });
  await page.waitForFunction(() => /FPS/.test(document.querySelector('#fps')?.textContent || '') && !/—/.test(document.querySelector('#fps').textContent), { timeout: 60000 });
  await new Promise((r) => setTimeout(r, 3000));
  const caches = await page.evaluate(async () => {
    const out = {};
    for (const k of await caches.keys()) out[k] = (await (await caches.open(k)).keys()).length;
    const est = await navigator.storage.estimate();
    return { caches: out, usadoMB: +(est.usage / 1048576).toFixed(1), controlado: !!navigator.serviceWorker.controller };
  });
  console.log('caché:', JSON.stringify(caches));

  // sin conexión: recargar la galería y abrir el escenario
  await page.setOfflineMode(true);
  await page.goto(base + '?calidad=bajo', { waitUntil: 'load' });
  const title = await page.$eval('h1', (e) => e.textContent).catch(() => null);
  console.log('galería sin conexión:', title);
  if (!title) fail.push('galería offline');
  await page.evaluate((s) => { location.hash = s; }, scene);
  try {
    await page.waitForFunction(() => /\d+ FPS/.test(document.querySelector('#fps')?.textContent || ''), { timeout: 60000 });
    await new Promise((r) => setTimeout(r, 4000));
    console.log('escenario sin conexión:', await page.$eval('#fps', (e) => e.textContent));
    await page.screenshot({ path: 'shots/offline.png' });
  } catch { fail.push('escenario offline'); console.log('escenario sin conexión: NO cargó'); }
} finally {
  await browser.close();
}
console.log(fail.length ? 'FALLOS: ' + fail.join(', ') : 'TODO OK');
process.exit(fail.length ? 1 : 0);
