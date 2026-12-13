import { Engine } from './core/engine.js';
import { CameraRig } from './core/controls.js';
import { SCENARIOS } from './scenes/index.js';
import { setupPWA } from './pwa/register.js';

const $ = (s) => document.querySelector(s);
const BASE = import.meta.env.BASE_URL;

$('#version').textContent = __APP_VERSION__;

let engine = null;
let rig = null;
let current = null;
let hintTimer = 0;

function showHint(text, ms = 3500) {
  const h = $('#hint');
  h.innerHTML = text;
  h.classList.add('show');
  clearTimeout(hintTimer);
  if (ms) hintTimer = setTimeout(() => h.classList.remove('show'), ms);
}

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
    if (s.load) el.addEventListener('click', () => { location.hash = s.id; });
    wrap.appendChild(el);
  }
}

function ensureEngine() {
  if (engine) return;
  engine = new Engine($('#c'));
  rig = new CameraRig(engine, $('#c'), {
    onMode(mode) {
      document.querySelectorAll('.seg button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === mode)));
      if (mode !== 'cinematic') rig.resetFov();
      if (mode === 'walk') {
        const touch = matchMedia('(pointer: coarse)').matches;
        showHint(touch
          ? 'Arrastra a la izquierda para caminar y a la derecha para mirar'
          : 'Haz clic para mirar con el ratón · <b>WASD</b> para caminar · <b>Mayús</b> para correr · <b>Esc</b> suelta el ratón', 5000);
      } else if (mode === 'orbit') {
        showHint('Arrastra para girar · rueda o pellizco para acercar · clic derecho para desplazar', 3500);
      } else {
        showHint('Recorrido cinematográfico automático', 2500);
      }
    },
    onLock() {},
    setFade(v) { $('#fade').style.opacity = v.toFixed(3); },
  });
  engine.controls = rig;
  const forced = new URLSearchParams(location.search).get('calidad');
  if (forced) engine.setLevel(forced);
  window.__engine = engine; // depuración
  engine.on((type, data) => {
    if (type === 'fps') $('#fps').textContent = `${Math.round(data)} FPS · ${labelQ(engine.level)}`;
    if (type === 'quality') syncQualitySelect();
  });
  syncQualitySelect();
}

const labelQ = (l) => ({ bajo: 'baja', medio: 'media', alto: 'alta', ultra: 'ultra' }[l] || l);
function syncQualitySelect() {
  $('#quality').value = engine.autoQuality ? 'auto' : engine.level;
}

async function open(id) {
  const def = SCENARIOS.find((s) => s.id === id && s.load);
  if (!def) return closeViewer();
  if (current === id) return;
  ensureEngine();
  current = id;
  $('#gallery').classList.add('hidden');
  $('#loading').classList.remove('hidden');
  $('#hud').classList.add('hidden');
  $('#loading-title').textContent = def.nombre;
  const setP = (p, step) => {
    $('#loading-bar').style.width = `${Math.round(p * 100)}%`;
    if (step) $('#loading-step').textContent = step + '…';
  };
  setP(0.02, 'Descargando');
  try {
    const mod = (await def.load()).default;
    const scenario = await engine.load(mod, setP);
    if (current !== id) return;
    rig.setScenario(scenario);
    rig.mode = null;
    $('#scene-name').textContent = def.nombre;
    $('#scene-place').textContent = def.lugar;
    document.title = `${def.nombre} · Escenarios 3D`;
    setP(1, 'Listo');
    $('#loading').classList.add('hidden');
    $('#hud').classList.remove('hidden');
    document.body.classList.add('viewing');
    rig.setMode(new URLSearchParams(location.search).get('modo') || 'cinematic');
  } catch (err) {
    console.error(err);
    $('#loading-step').textContent = 'No se pudo cargar el escenario: ' + err.message;
  }
}

function closeViewer() {
  current = null;
  if (engine) { engine.unload(); rig.mode = null; }
  if (document.pointerLockElement) document.exitPointerLock();
  $('#fade').style.opacity = 0;
  $('#hud').classList.add('hidden');
  $('#loading').classList.add('hidden');
  $('#gallery').classList.remove('hidden');
  document.body.classList.remove('viewing');
  document.title = 'Escenarios 3D';
}

function route() {
  const id = location.hash.replace('#', '');
  if (id) open(id); else closeViewer();
}

// Controles de la interfaz
document.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => rig?.setMode(b.dataset.mode)));
$('#back').addEventListener('click', () => { location.hash = ''; });
$('#quality').addEventListener('change', (e) => engine?.setLevel(e.target.value));
$('#dof').addEventListener('change', (e) => { if (engine) { engine.dofUser = e.target.checked; engine.setDof(e.target.checked); } });
$('#fullscreen').addEventListener('click', toggleFullscreen);
function toggleFullscreen() {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
  else document.exitFullscreen?.();
}
addEventListener('keydown', (e) => {
  if (!current || e.target.closest?.('select,input')) return;
  if (e.code === 'Digit1') rig.setMode('orbit');
  if (e.code === 'Digit2') rig.setMode('walk');
  if (e.code === 'Digit3') rig.setMode('cinematic');
  if (e.code === 'KeyF') toggleFullscreen();
  if (e.code === 'Escape' && !document.pointerLockElement && rig.mode !== 'walk') location.hash = '';
});

buildGallery();
setupPWA({ showHint });
addEventListener('hashchange', route);
route();
