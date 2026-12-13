// El motor (three.js + postprocesado) se carga a demanda: la galería arranca sin él.
const loadEngine = () => Promise.all([import('./core/engine.js'), import('./core/controls.js')]);
import { SCENARIOS } from './scenes/index.js';
import { setupPWA } from './pwa/register.js';

const $ = (s) => document.querySelector(s);
const BASE = import.meta.env.BASE_URL;
const AVAILABLE = SCENARIOS.filter((s) => s.load);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const idleCall = window.requestIdleCallback ?? ((f) => setTimeout(f, 1500));

$('#version').textContent = __APP_VERSION__;

let engine = null;
let rig = null;
let current = null;
let viewing = false; // hay un escenario en pantalla
let tour = false; // recorrido por todos los escenarios
let hintTimer = 0;

function showHint(text, ms = 3500) {
  const h = $('#hint');
  h.innerHTML = text;
  h.classList.add('show');
  clearTimeout(hintTimer);
  if (ms) hintTimer = setTimeout(() => h.classList.remove('show'), ms);
}

// ── Galería ──────────────────────────────────────────────────────
function buildGallery() {
  const wrap = $('#cards');
  wrap.innerHTML = '';
  for (const s of SCENARIOS) {
    const el = document.createElement(s.load ? 'button' : 'div');
    el.className = 'card' + (s.load ? '' : ' soon');
    el.innerHTML = `
      <div class="thumb" style="background-image:${s.tint}">
        ${s.load ? `<img src="${BASE}assets/thumbs/${s.id}.webp" alt="" loading="lazy" onerror="this.remove()">` : '<span class="badge">Próximamente</span>'}
      </div>
      <div class="body"><div class="place">${s.lugar}</div><h2>${s.nombre}</h2><p>${s.descripcion}</p></div>`;
    if (s.load) {
      el.addEventListener('click', () => { tour = false; location.hash = s.id; });
      el.addEventListener('pointerenter', () => s.load().catch(() => {}), { once: true });
    }
    wrap.appendChild(el);
  }
}

// ── Transiciones ─────────────────────────────────────────────────
/** Fundido a negro (on=true) o desde negro; resuelve al terminar. */
async function veil(on, slow = false) {
  const v = $('#veil');
  v.classList.toggle('slow', slow);
  if (v.classList.contains('on') === on) return;
  v.classList.toggle('on', on);
  await wait(slow ? 1100 : 450);
}

// ── Motor y cámara ───────────────────────────────────────────────
async function ensureEngine() {
  if (engine) return;
  const [{ Engine }, { CameraRig }] = await loadEngine();
  if (engine) return;
  engine = new Engine($('#c'));
  rig = new CameraRig(engine, $('#c'), {
    onMode(mode) {
      document.querySelectorAll('.seg button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === mode)));
      if (mode !== 'cinematic') { rig.resetFov(); tour = false; }
      idle.reset();
      if (photo.on) return;
      if (mode === 'walk') {
        const touch = matchMedia('(pointer: coarse)').matches;
        showHint(touch
          ? 'Arrastra a la izquierda para caminar y a la derecha para mirar'
          : 'Haz clic para mirar con el ratón · <b>WASD</b> para caminar · <b>Mayús</b> para correr · <b>Esc</b> suelta el ratón', 5000);
      } else if (mode === 'orbit') {
        showHint('Arrastra para girar · rueda o pellizco para acercar · clic derecho para desplazar', 3500);
      } else if (!tour) {
        showHint('Recorrido cinematográfico automático · <b>P</b> modo foto', 2500);
      }
    },
    onLock() {},
    onCycle() { if (tour && !photo.on) step(1); },
    setFade(v) { $('#fade').style.opacity = v.toFixed(3); },
  });
  engine.controls = rig;
  const forced = new URLSearchParams(location.search).get('calidad');
  if (forced) engine.setLevel(forced);
  window.__engine = engine; // depuración
  engine.on((type, data) => {
    if (type === 'fps') $('#fps').textContent = `${Math.round(data)} FPS · ${labelQ(engine.level)}`;
    if (type === 'quality') syncQualitySelect();
    if (type === 'cycle') { $('#cycle-btn').setAttribute('aria-pressed', String(data)); $('#cycle-btn').classList.toggle('on', data); }
    if (type === 'sun' && photo.on) photo.syncSun(data);
  });
  syncQualitySelect();
}

const labelQ = (l) => ({ bajo: 'baja', medio: 'media', alto: 'alta', ultra: 'ultra' }[l] || l);
function syncQualitySelect() {
  $('#quality').value = engine.autoQuality ? 'auto' : engine.level;
}

// ── Abrir y cerrar escenarios ────────────────────────────────────
async function open(id) {
  const def = AVAILABLE.find((s) => s.id === id);
  if (!def) return closeViewer();
  if (current === id) return;
  current = id;
  await ensureEngine();
  if (current !== id) return;
  photo.exit();
  if (viewing || !$('#gallery').classList.contains('hidden')) await veil(true);
  if (current !== id) return;
  viewing = false;
  if (document.pointerLockElement) document.exitPointerLock();
  engine.unload();
  rig.mode = null;
  document.body.classList.remove('viewing', 'cine-idle');
  $('#gallery').classList.add('hidden');
  $('#hud').classList.add('hidden');
  $('#loading').classList.remove('hidden');
  $('#loading-title').textContent = def.nombre;
  const bg = $('#loading-bg');
  bg.classList.remove('show');
  bg.style.backgroundImage = `url(${BASE}assets/thumbs/${def.id}.webp)`;
  requestAnimationFrame(() => bg.classList.add('show'));
  const setP = (p, stepName) => {
    $('#loading-bar').style.width = `${Math.round(p * 100)}%`;
    if (stepName) $('#loading-step').textContent = stepName + '…';
  };
  setP(0.02, 'Descargando');
  veil(false);
  try {
    const mod = (await def.load()).default;
    const scenario = await engine.load(mod, setP);
    if (current !== id) return;
    rig.setScenario(scenario);
    rig.mode = null;
    $('#cycle-btn').classList.toggle('hidden', !scenario.timeOfDay);
    $('#cycle-btn').classList.remove('on');
    $('#scene-name').textContent = def.nombre;
    $('#scene-place').textContent = def.lugar;
    document.title = `${def.nombre} · Escenarios 3D`;
    setP(1, 'Listo');
    await veil(true);
    if (current !== id) return;
    $('#loading').classList.add('hidden');
    $('#hud').classList.remove('hidden');
    document.body.classList.add('viewing');
    viewing = true;
    rig.setMode(tour ? 'cinematic' : new URLSearchParams(location.search).get('modo') || 'cinematic');
    if (tour) showHint(`Recorrido por todos los escenarios · <b>${def.nombre}</b><br><small>Mueve el ratón o toca para ver los controles · <b>Esc</b> para salir</small>`, 4000);
    await wait(120); // primeros cuadros bajo el velo
    veil(false, true);
    // precarga el código del siguiente escenario (recorrido y botón ▶)
    const i = AVAILABLE.indexOf(def);
    idleCall(() => AVAILABLE[(i + 1) % AVAILABLE.length].load().catch(() => {}));
  } catch (err) {
    console.error(err);
    $('#loading-step').textContent = 'No se pudo cargar el escenario: ' + err.message;
  }
}

async function closeViewer() {
  tour = false;
  photo.exit();
  if (viewing) await veil(true);
  current = null;
  viewing = false;
  if (engine) { engine.unload(); rig.mode = null; }
  if (document.pointerLockElement) document.exitPointerLock();
  $('#fade').style.opacity = 0;
  $('#hud').classList.add('hidden');
  $('#loading').classList.add('hidden');
  $('#gallery').classList.remove('hidden');
  document.body.classList.remove('viewing', 'cine-idle');
  document.title = 'Escenarios 3D';
  veil(false);
}

/** Pasa al escenario anterior (-1) o siguiente (+1). */
function step(dir) {
  const i = AVAILABLE.findIndex((s) => s.id === current);
  const next = AVAILABLE[(i + dir + AVAILABLE.length) % AVAILABLE.length];
  location.hash = next.id;
}

function route() {
  const id = location.hash.replace('#', '');
  if (id) open(id); else closeViewer();
}

// ── Interfaz que se oculta sola en el modo cinemático ────────────
const idle = (() => {
  let timer = 0;
  const arm = () => {
    clearTimeout(timer);
    document.body.classList.remove('cine-idle');
    if (viewing && rig?.mode === 'cinematic' && !photo.on) {
      timer = setTimeout(() => { if (viewing && rig.mode === 'cinematic' && !photo.on) document.body.classList.add('cine-idle'); }, 3000);
    }
  };
  for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(ev, arm, { passive: true });
  return { reset: arm };
})();

// ── Modo foto ────────────────────────────────────────────────────
const photo = (() => {
  const panel = $('#photo');
  const st = { on: false, prevFreeze: false, prevDof: false, defaultSun: null };
  const focusDist = (x) => 0.5 * Math.pow(600, x);
  const fmtDist = (d) => (d < 10 ? d.toFixed(1) : Math.round(d)) + ' m';

  function syncOutputs() {
    const ev = +$('#ph-exp').value;
    $('#ph-exp-v').textContent = `${ev > 0 ? '+' : ''}${ev.toFixed(1)} EV`;
    $('#ph-focus-v').textContent = fmtDist(focusDist(+$('#ph-focus').value));
    $('#ph-bokeh-v').textContent = (+$('#ph-bokeh').value).toFixed(1);
    $('#ph-tod-v').textContent = `${(+$('#ph-tod').value).toFixed(1)}°`;
  }
  function applyDof() {
    const on = $('#ph-dof').checked;
    panel.classList.toggle('dof', on);
    engine.setDof(on);
    engine.setFocus(on ? focusDist(+$('#ph-focus').value) : null, +$('#ph-bokeh').value);
  }

  function enter() {
    if (!viewing || st.on) return;
    st.on = true;
    st.prevFreeze = rig.freeze;
    st.prevDof = engine.dofEnabled;
    if (rig.mode === 'cinematic') rig.freeze = true;
    if (document.pointerLockElement) document.exitPointerLock();
    document.body.classList.add('photo');
    document.body.classList.remove('cine-idle', 'photo-clean');
    panel.classList.remove('hidden');
    const s = engine.scenario;
    const tod = s?.timeOfDay;
    $('#ph-tod-row').classList.toggle('hidden', !tod);
    if (tod) {
      if (st.defaultSun == null) st.defaultSun = tod.value;
      const el = $('#ph-tod');
      el.min = tod.min; el.max = tod.max;
      if (st.sun == null) el.value = tod.value;
    }
    $('#ph-exp').value = engine.exposureEV ?? 0;
    $('#ph-dof').checked = engine.dofEnabled;
    applyDof();
    syncOutputs();
    showHint('Modo foto · <b>H</b> oculta el panel · <b>P</b> sale', 2500);
  }

  function exit() {
    if (!st.on) return;
    st.on = false;
    document.body.classList.remove('photo', 'photo-clean');
    panel.classList.add('hidden');
    if (rig) rig.freeze = st.prevFreeze;
    if (engine) { engine.setFocus(null); engine.setDof(st.prevDof); }
    idle.reset();
  }

  function resetScene() {
    st.defaultSun = null; st.sun = null;
  }

  $('#ph-exp').addEventListener('input', (e) => { engine.setExposureEV(+e.target.value); syncOutputs(); });
  $('#ph-dof').addEventListener('change', applyDof);
  $('#ph-focus').addEventListener('input', () => { applyDof(); syncOutputs(); });
  $('#ph-bokeh').addEventListener('input', () => { applyDof(); syncOutputs(); });
  $('#ph-tod').addEventListener('pointerdown', () => engine.cycle && engine.setCycle(false));
  $('#ph-tod').addEventListener('input', (e) => { st.sun = +e.target.value; engine.setSunElevation(st.sun, false); syncOutputs(); });
  $('#ph-tod').addEventListener('change', (e) => { st.sun = +e.target.value; engine.setSunElevation(st.sun, true); });
  $('#ph-reset').addEventListener('click', () => {
    $('#ph-exp').value = 0; engine.setExposureEV(0);
    $('#ph-dof').checked = false; $('#ph-focus').value = 0.62; $('#ph-bokeh').value = 2.5; applyDof();
    if (st.defaultSun != null) { $('#ph-tod').value = st.defaultSun; st.sun = null; engine.setSunElevation(st.defaultSun, true); }
    syncOutputs();
  });
  $('#ph-shot').addEventListener('click', async () => {
    const btn = $('#ph-shot');
    btn.disabled = true; btn.textContent = 'Generando…';
    try {
      const blob = await engine.capture(+$('#ph-scale').value);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      a.href = URL.createObjectURL(blob);
      a.download = `escenarios3d-${current}-${stamp}.png`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      showHint('Imagen descargada', 1800);
    } catch (err) {
      console.error(err);
      showHint('No se pudo generar la imagen', 2500);
    } finally {
      btn.disabled = false; btn.textContent = 'Descargar PNG';
    }
  });
  $('#photo-close').addEventListener('click', exit);
  $('#ph-hide').addEventListener('click', () => document.body.classList.add('photo-clean'));
  $('#photo-show').addEventListener('click', () => document.body.classList.remove('photo-clean'));
  $('#photo-btn').addEventListener('click', enter);

  return {
    get on() { return st.on; }, enter, exit, resetScene,
    syncSun(deg) { $('#ph-tod').value = deg; st.sun = deg; syncOutputs(); },
    toggle() { st.on ? exit() : enter(); },
    toggleClean() { if (st.on) document.body.classList.toggle('photo-clean'); },
  };
})();

// ── Controles de la interfaz ─────────────────────────────────────
document.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => rig?.setMode(b.dataset.mode)));
$('#back').addEventListener('click', () => { location.hash = ''; });
$('#prev').addEventListener('click', () => { tour = false; step(-1); });
$('#next').addEventListener('click', () => { tour = false; step(1); });
$('#tour').addEventListener('click', () => {
  tour = true;
  if (current) step(1); else location.hash = AVAILABLE[0].id;
});
$('#cycle-btn').addEventListener('click', () => {
  const on = !engine?.cycle;
  engine?.setCycle(on);
  if (on) showHint('Ciclo día/noche: un día completo en 3 minutos', 2500);
});
$('#quality').addEventListener('change', (e) => engine?.setLevel(e.target.value));
$('#dof').addEventListener('change', (e) => { if (engine) { engine.dofUser = e.target.checked; engine.setDof(e.target.checked); } });
$('#fullscreen').addEventListener('click', toggleFullscreen);
function toggleFullscreen() {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
  else document.exitFullscreen?.();
}
addEventListener('keydown', (e) => {
  if (!viewing) return;
  // P, H y Esc funcionan aunque el foco esté en un control del panel de foto
  const typing = e.target.closest?.('select,input[type=text],input[type=search],textarea');
  if (!typing && e.code === 'KeyP') { photo.toggle(); e.target.blur?.(); return; }
  if (!typing && e.code === 'KeyH') { photo.toggleClean(); return; }
  if (e.code === 'Escape' && photo.on) { photo.exit(); return; }
  if (e.target.closest?.('select,input')) return;
  if (e.code === 'Digit1') rig.setMode('orbit');
  if (e.code === 'Digit2') rig.setMode('walk');
  if (e.code === 'Digit3') rig.setMode('cinematic');
  if (e.code === 'KeyF') toggleFullscreen();
  if (e.code === 'KeyC' && engine?.scenario?.timeOfDay) $('#cycle-btn').click();
  if (rig.mode !== 'walk' && e.code === 'ArrowLeft') { tour = false; step(-1); }
  if (rig.mode !== 'walk' && e.code === 'ArrowRight') { tour = false; step(1); }
  if (e.code === 'Escape' && !document.pointerLockElement && rig.mode !== 'walk') location.hash = '';
});

buildGallery();
setupPWA({ showHint });
// precarga en segundo plano: el motor cuando la galería está quieta y el escenario al pasar por su tarjeta
idleCall(() => loadEngine().catch(() => {}), { timeout: 4000 });

addEventListener('hashchange', () => { photo.resetScene(); route(); });
route();
