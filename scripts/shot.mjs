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
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log('[' + m.type() + ']', m.text().slice(0, 400)); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(url, { waitUntil: 'load' });
if (process.env.SIN_HUD) await page.addStyleTag({ content: '#hud,.version{display:none!important}' });
await new Promise((r) => setTimeout(r, +wait));
const info = await page.evaluate(() => ({ fps: document.querySelector('#fps')?.textContent, step: document.querySelector('#loading-step')?.textContent }));
console.log(JSON.stringify(info));
await page.screenshot({ path: out });
await browser.close();
