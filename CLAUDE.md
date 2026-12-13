# Escenarios3D

Escenarios 3D **altamente realistas** en el navegador con three.js, publicados en GitHub Pages.

## Objetivo
- Una galería de 3-4 escenarios fotorrealistas navegables (por ejemplo: bosque al amanecer con niebla, costa rocosa con océano, interior arquitectónico con luz natural, ciudad mojada de noche). Elegir y proponer los conceptos.
- Calidad visual primero: materiales PBR, iluminación por imagen (HDRI/entorno), sombras suaves, oclusión ambiental (SSAO/GTAO), niebla volumétrica o atmósfera, agua con reflejos, vegetación con instancing, tone mapping ACES/AgX, bloom sutil, antialiasing, profundidad de campo opcional.
- Cámara: modo órbita y modo recorrido en primera persona; recorridos cinematográficos automáticos.
- Rendimiento: ajustes de calidad (bajo/medio/alto/ultra) y detección automática; que funcione en celular con calidad reducida. Medir FPS.
- Stack sugerido: Vite + three (postprocessing / three/addons). WebGPU solo si hay fallback a WebGL.

## Recursos
- Solo CC0 o CC-BY con crédito en `CREDITOS.md` (Poly Haven, ambientCG son CC0). Si una descarga se bloquea por permisos, detenerse y avisar; mientras, usar texturas/terreno generados por código.
- Cuidar el tamaño del repo: texturas comprimidas (KTX2/WebP), resoluciones razonables, sin archivos >50 MB.

## Despliegue y versiones
- Repo **público** `aloeta-cmd/Escenarios3D`: el usuario autorizó crearlo y hacer push a él. No tocar otros repos.
- Vite `base: '/Escenarios3D/'`. Workflow `.github/workflows/deploy.yml`: push a main → checkout con fetch-depth 0 → npm ci → build → upload-pages-artifact → deploy-pages. Pages en modo Actions (build_type=workflow).
- Versión visible discreta en la interfaz (`__APP_VERSION__` = `git describe --tags --always` · commit corto · fecha UTC) y `dist/version.json`. Primer despliegue con tag `v0.1.0` y GitHub Release con notas en español; subir minor por cada escenario nuevo.
- Desplegar en cuanto haya un primer escenario presentable; luego iterar.
- `gh` en /opt/homebrew/bin con la cuenta aloeta-cmd; Node.js v26 instalado. Push por SSH.

## Reglas
- Nada de secretos en el repo. No esquivar bloqueos de permisos.
- El usuario habla español: interfaz y mensajes en español.

## Coordinación
La sesión "Principal" (en ~/Documents) coordina. Al terminar cada bloque o despliegue, mandar a "Principal" un resumen corto en español con el enlace publicado y la versión.
