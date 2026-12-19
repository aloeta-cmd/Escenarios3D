# Arquitectura de Escenarios 3D

Escenarios 3D es una galería de escenas fotorrealistas en three.js. El **motor** (render, postprocesado, cámara, calidad, ciclo día/noche) está separado del **contenido** (cada escenario es un módulo que se carga a demanda).

```
index.html ─ src/main.js            galería, HUD, transiciones, modo foto, rutas (#id)
                │  import() diferido
                ▼
        src/core/engine.js         Engine: renderer, composer, calidad, exposición, ciclo
        src/core/controls.js       CameraRig: órbita, a pie, cinemático
        src/core/*.js              sky, atmosphere, volumetric, reflector, materials, textures, assets, quality
                │  def.load() → import() diferido
                ▼
        src/scenes/<id>/index.js   un escenario: export default { create(ctx) → Scenario }
        public/assets/…            texturas KTX2, modelos GLB (meshopt), miniaturas WebP
```

## Carga diferida (code splitting)

| Qué | Cuándo se descarga | Tamaño (gzip, v0.6.0) |
|---|---|---|
| Arranque: `index-*.js` (galería, HUD y PWA) | al abrir la web | ≈ 6 KB |
| Motor: `engine-*.js`, three.js y controles | en segundo plano cuando la galería está quieta, o al abrir el primer escenario | ≈ 330 KB |
| Escenario: `costa-*.js`, `bosque-*.js`… | al pasar el ratón por su tarjeta, al abrirlo, o el siguiente del recorrido | 5–14 KB cada uno |
| Compartidos: `sky`, `noise`, `trees`, `GLTFLoader`, tablas LTC de luces de área… | la primera vez que un escenario los importa | — |
| Assets: texturas, modelos | al cargar el escenario; el service worker los guarda para usarlos sin conexión | 3–8 MB por escenario |

Los presupuestos se miden en CI con `scripts/smoke.mjs` (ver más abajo).

## Assets

- **Texturas PBR**: `public/assets/textures/<juego>/{diff,nor,arm}.ktx2` (Basis ETC1S con mipmaps). `KTX2Loader` las transcodifica al formato de la GPU (BC7, ASTC, ETC2… o RGBA si no hay ninguno). En GPU ocupan 4–6 veces menos que una imagen descomprimida. El transcodificador está en `public/basis/`.
- **Modelos**: `public/assets/models/<n>/<n>.glb`, con geometría cuantizada y comprimida con meshopt (`EXT_meshopt_compression`) y texturas WebP incrustadas. Se cargan con `createModelLoader(manager)` de `src/core/assets.js`.
- **Generación**: `npm run assets` descarga de Poly Haven (CC0) lo listado en `scripts/fetch-assets.mjs` y luego ejecuta:
  - `scripts/optimize-models.mjs`: glTF → GLB con meshopt;
  - `scripts/encode-ktx2.mjs`: WebP → KTX2.

  Todo es JavaScript (npm), sin binarios externos.
- **Créditos**: todo recurso nuevo se añade a `CREDITOS.md`.

## Calidad automática

`src/core/quality.js`:
1. `classifyGpu(nombre, {mobile, cores, memory})` asigna un nivel inicial (bajo / medio / alto / ultra) a partir del nombre de la GPU (`WEBGL_debug_renderer_info`) y del dispositivo. Es una función pura con pruebas en `tests/quality.test.js`.
2. `adaptLevel()` baja un nivel si la media cae de 30 FPS y sube una sola vez si va sobrada.
3. El nivel que realmente aguantó se recuerda por GPU en `localStorage` (`e3d-nivel:<gpu>`): en la siguiente visita se empieza por él.

Los presets (`PRESETS`) controlan la resolución, las sombras, el AO, la reflexión, la densidad de vegetación, el SMAA y los pasos de la luz volumétrica. Para forzar uno: `?calidad=bajo|medio|alto|ultra`.

## Cómo añadir un escenario

1. **Crea el módulo** `src/scenes/<id>/index.js`:

   ```js
   import * as THREE from 'three';
   import { loadPBRSets } from '../../core/textures.js';
   import { createModelLoader } from '../../core/assets.js';
   import { createSky, sunDirection } from '../../core/sky.js';

   export default {
     async create({ renderer, camera, onProgress, quality, level }) {
       const manager = new THREE.LoadingManager();
       manager.onProgress = (_u, l, t) => onProgress?.(0.1 + 0.6 * (l / t), 'Texturas');
       const loadModel = createModelLoader(manager);
       const modelsP = Promise.all(['mi_modelo'].map(loadModel));      // arrancan en paralelo
       const { suelo } = await loadPBRSets({ suelo: 'rocky_trail' }, manager, renderer);

       const scene = new THREE.Scene();
       // … geometría, luces y materiales; un DirectionalLight con castShadow para el sol …
       const [modelo] = await modelsP;

       return {
         scene,                        // obligatorio
         sun,                          // DirectionalLight principal (o null de noche)
         sunDir, shadowRange: 60,      // encuadre de la sombra alrededor de la cámara
         exposure: 1, bloom: 0.4,      // exposición base y bloom
         ao: { aoRadius: 2, intensity: 2 },            // opcional: ajustes de N8AO
         atmosphere: { … }, volumetric: { … },          // opcional: niebla de altura y luz volumétrica
         view: { orbitTarget, orbitPosition, spawn },  // cámaras de órbita y a pie
         shots: [{ from, to, look, lookFrom?, duration, fov }],  // planos cinemáticos
         bounds: [x0, z0, x1, z1], heightAt: (x, z) => 0, walkSpeed: 1,  // modo a pie
         waterLevel: null,
         cameraFar: 6000,              // opcional: plano lejano de la cámara (m)
         timeOfDay: { min, max, value, az, side: 'am' | 'pm', maxElev },  // opcional: modo foto y ciclo
         setSunElevation(deg, regenerate, az) {},  // obligatorio si hay timeOfDay
         autoEV: 0,                    // compensación de exposición que pide la escena (noche)
         update(dt, t, camera) {},     // cada cuadro
         applyQuality(q) {},           // cambio de preset
         dispose() {},                 // libera lo que no cuelga de scene (render targets, PMREM…)
       };
     },
   };
   ```

   El motor libera al salir las geometrías, los materiales y las texturas que cuelgan de `scene`. Lo demás se libera en `dispose()`.

2. **Regístralo** en `src/scenes/index.js` (el orden es el de la galería y el recorrido):

   ```js
   { id: 'desierto', nombre: 'Dunas al atardecer', lugar: 'Desierto',
     descripcion: '…', load: () => import('./desierto/index.js'),
     tint: 'linear-gradient(…)' },
   ```

3. **Assets**: añade texturas y modelos a `scripts/fetch-assets.mjs` y ejecuta `npm run assets`. Acredítalos en `CREDITOS.md`.

4. **Miniatura**: con `npm run preview` en marcha, captura un plano con
   `SIN_HUD=1 node scripts/shot.mjs "http://localhost:4310/Escenarios3D/?modo=cinematic&plano=0&t=0.5&calidad=ultra#<id>" shots/thumb.png 15000`.
   Guárdala en `public/assets/thumbs/<id>.webp` (800×500) y añádela a `screenshots` en `public/manifest.webmanifest`.

5. **Pruebas**: añade el id a `sceneIds` en `scripts/smoke.mjs` y ejecuta `npm run lint && npm test && npm run smoke`.

6. **Versión**: sube la minor (`CHANGELOG.md`, tag `vX.Y.0` y Release en español).

## Pruebas y presupuestos

| Comando | Qué comprueba |
|---|---|
| `npm run lint` | ESLint (configuración plana en `eslint.config.js`) |
| `npm test` | Vitest: calidad y GPU, ciclo día/noche y sol, catálogo de escenarios |
| `npm run smoke` | Compila y sirve `dist/`, y abre cada escenario en Chrome sin ventana. Comprueba que carga sin errores y sin imagen negra, la accesibilidad básica de la galería y los presupuestos: arranque ≤ 40 KB gzip, motor ≤ 360 KB, cada escenario ≤ 60 KB y ningún archivo de más de 8 MB |
| `node scripts/pwa-check.mjs <url>` | Manifiesto, instalabilidad según Chrome y carga sin conexión |

CI (`.github/workflows/ci.yml`) ejecuta todo en cada PR y en cada push a `main`. En el runner sin GPU, Chrome usa SwiftShader.

## PWA

`vite.config.js` genera `dist/sw.js` desde `src/pwa/sw-template.js`:
- caché del shell por versión (`git describe`);
- caché de assets por hash de nombres y tamaños;
- red primero para el HTML y caché primero para JS, texturas y modelos.

`src/pwa/register.js` gestiona el botón «Instalar» y el aviso «Nueva versión disponible».
