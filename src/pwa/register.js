// Instalación como app y actualización del service worker.
const $ = (s) => document.querySelector(s);
const BASE = import.meta.env.BASE_URL;

const isStandalone = () => matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone === true;
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function setupPWA({ showHint }) {
  // ── Botón «Instalar» ──────────────────────────────────────────
  const btn = $('#install');
  let deferred = null;
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    if (!isStandalone()) btn.classList.remove('hidden');
  });
  addEventListener('appinstalled', () => {
    deferred = null;
    btn.classList.add('hidden');
    showHint('App instalada. Ya puedes abrirla desde tu pantalla de inicio.');
  });
  // Safari en iPhone/iPad no emite beforeinstallprompt: se explica cómo hacerlo a mano.
  if (isIOS() && !isStandalone()) btn.classList.remove('hidden');
  btn.addEventListener('click', async () => {
    if (deferred) {
      deferred.prompt();
      const { outcome } = await deferred.userChoice;
      if (outcome === 'accepted') btn.classList.add('hidden');
      deferred = null;
    } else if (isIOS()) {
      showHint('En Safari toca <b>Compartir</b> y luego <b>Añadir a pantalla de inicio</b>.', 7000);
    }
  });

  // ── Service worker y aviso de nueva versión ───────────────────
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  let wantReload = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (wantReload) location.reload();
  });
  const banner = $('#update');
  const offer = (worker) => {
    banner.classList.remove('hidden');
    $('#update-btn').onclick = () => { wantReload = true; worker.postMessage('SKIP_WAITING'); banner.classList.add('hidden'); };
    $('#update-close').onclick = () => banner.classList.add('hidden');
  };
  navigator.serviceWorker.register(`${BASE}sw.js`, { scope: BASE }).then((reg) => {
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w);
      });
    });
    // buscar versiones nuevas al volver a la app y cada 30 min
    const check = () => reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    setInterval(check, 30 * 60 * 1000);
  }).catch((err) => console.warn('Service worker no registrado:', err));
}
