// Captura de pantalla con Chrome (GPU) para revisar escenarios: node scripts/shot.mjs <url> <salida.png> [espera_ms] [ancho] [alto]
import puppeteer from 'puppeteer-core';
const [url, out = 'shots/shot.png', wait = '9000', w = '1600', h = '900'] = process.argv.slice(2);
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: 'new',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: +w, height: +h, deviceScaleFactor: 1 });
const seen = new Set();
const log = (k, t) => { if (seen.has(t)) return; seen.add(t); console.log('[' + k + ']', t); };
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log(m.type(), m.text().slice(0, 400)); });
page.on('pageerror', (e) => log('pageerror', (e.stack || e.message).slice(0, 900)));
await page.goto(url, { waitUntil: 'load' });
if (process.env.SIN_HUD) await page.addStyleTag({ content: '#hud,.version,#letterbox{display:none!important}' });
await new Promise((r) => setTimeout(r, +wait));
const info = await page.evaluate(() => {
  const r = window.__engine?.renderer.info.render;
  return { fps: document.querySelector('#fps')?.textContent, step: document.querySelector('#loading-step')?.textContent, tris: r?.triangles, calls: r?.calls };
});
console.log(JSON.stringify(info));
await page.screenshot({ path: out });
await browser.close();
