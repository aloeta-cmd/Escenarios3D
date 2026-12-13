# Registro de cambios

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/); versiones según [SemVer](https://semver.org/lang/es/).

## [0.6.0] — 2026-12-13
### Cambiado
- **Carga diferida.**
  - La galería arranca con 6 KB de JS (antes 335 KB).
  - El motor (three.js y postprocesado) se descarga en segundo plano o al abrir el primer escenario.
  - Cada escenario es un chunk de 5–14 KB y se precarga al pasar por su tarjeta o antes del siguiente plano del recorrido.
- **Texturas en KTX2** (Basis ETC1S con mipmaps): 4–6 veces menos memoria de GPU y 26 % menos descarga (18,4 → 13,6 MB).
- **Modelos en GLB con meshopt**: 18,5 → 12 MB.
- **Calidad automática por GPU**: clasificación por modelo de GPU y dispositivo. El nivel que realmente aguanta a 30 FPS o más se recuerda por GPU para la siguiente visita.
### Añadido
- Pruebas unitarias (Vitest), ESLint y prueba de humo en Chrome sin ventana en CI, en cada PR y en cada push a `main`. Comprueba la carga de cada escenario, que no haya imagen negra, la accesibilidad básica y los presupuestos de tamaño.
- `docs/ARQUITECTURA.md` con «Cómo añadir un escenario».
- Accesibilidad: foco visible con teclado, `prefers-reduced-motion` y roles en el selector de modo.
- Scripts `optimize-models.mjs` y `encode-ktx2.mjs`, integrados en `npm run assets`.

## [0.5.0] — 2026-12-13
### Añadido
- Escenario 4: **Casa de hormigón**. Salón de hormigón visto con tarima, ventanal corrido, lucernario lineal y un patio de grava con un abeto. Muebles CC0 de Poly Haven y cinco planos cinematográficos. Se puede recorrer a pie.
- Sonda de luz interior: la casa se ilumina con una captura cúbica del propio salón (sol en el suelo, ventanal y techo) que acumula rebotes, en lugar del cielo sin ocluir.
- **Ciclo día/noche** (botón «Ciclo día/noche» o tecla C) en la costa, el bosque y la casa: un día completo en unos 3 minutos. Hay luna, estrellas y cielo nocturno; la exposición es automática y el entorno se recalcula como mucho cada 0,4 s.
- La casa enciende sus lámparas al anochecer.
- Hora del día en el modo foto de la casa; mover el control detiene el ciclo.
- Ajustes de oclusión ambiental por escenario.

## [0.4.0] — 2026-12-12
### Añadido
- Transiciones con fundido, recorrido automático por todos los escenarios y modo foto: exposición, enfoque, bokeh, hora del día y captura a 2×.

## [0.3.1]
### Añadido
- App instalable (PWA): manifiesto, iconos, service worker con caché por versión, aviso de nueva versión y botón «Instalar».

## [0.3.0]
### Añadido
- Escenario 3: ciudad mojada de noche.

## [0.2.0]
### Añadido
- Escenario 2: bosque al amanecer con niebla volumétrica.

## [0.1.0]
### Añadido
- Escenario 1: costa rocosa al atardecer. Galería, modos órbita, a pie y cinematográfico, y presets de calidad.
