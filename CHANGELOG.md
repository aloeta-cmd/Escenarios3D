# Registro de cambios

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/); versiones según [SemVer](https://semver.org/lang/es/).

## [0.8.1] — sin publicar
### Corregido
- Modelos con triángulos estirados: helechos, rocas y tronco del bosque, y coche, faroles, cortinas y demás mobiliario de la ciudad. Al colocarlos se desbordaban sus coordenadas comprimidas.

## [0.8.0] — 2026-12-20
### Añadido
- Escenario: **Gruta de cristales**. Cámara subterránea de diseño propio atravesada por vigas de cristal lechoso de hasta 50 m, racimos de amatista y cristal azul, un lago quieto con reflejo y gotas, y un único haz de sol que entra por un óculo del techo: se ve en el polvo (luz volumétrica) y enciende por dentro los cristales que atraviesa. Cristales con transmisión y fibras internas; luz rebotada desde la mancha del suelo.
- Escenario: **Volcán al anochecer**. Estratovolcán de diseño propio recortado contra el crepúsculo, con lago de lava en el cráter y una columna eruptiva iluminada desde abajo. Las coladas siguen la pendiente del relieve y tallan su cauce con diques; la principal cruza el campo de basalto junto al mirador con costra en placas que avanza y grietas incandescentes que tiñen las rocas vecinas. Chispas, fumarolas y luces de la colada que parpadean.
- Escenario: **Superficie lunar**. Tierras altas saturadas de cráteres de todos los tamaños, el borde de un gran cráter de 1,4 km como mirador, macizos y la curvatura que acerca el horizonte. Sol rasante sin atmósfera (sombras negras y nítidas, cielo negro, efecto oposición en el regolito) y un planeta azul con continentes y nubes inventados, terminador y halo atmosférico. Rocas CC0 simplificadas.
- Escenario: **Megaciudad de neón**. De diseño propio: una pasarela mojada a 150 m de altura asomada a un cañón de megatorres de hasta 1 km. Fachadas de vidrio con oficinas encendidas por tramos, paneles luminosos con glifos inventados (sin texto legible), franjas de neón, tráfico aéreo en carriles a varias alturas (solo luces), lluvia, vapor de la calle y nubes bajas teñidas de magenta. Reflejo planar en la pasarela.
- Pruebas: geometría de la gruta, cristales que cruzan el haz y recorridos de cámara libres; relieve del volcán y trazado de las coladas; cráteres lunares; trazado de la megaciudad.
### Cambiado
- Las mallas de terreno por niveles ya no dejan rendijas en sus uniones (faldón y solape).

## [0.7.0] — 2026-12-20
### Añadido
- Escenario: **Planeta desértico**. Dunas colosales (40–130 m) con barlovento suave y caras de avalancha, rizaduras de viento y destellos de la arena; un cielo de otro mundo con dos soles y dos lunas con fase; agujas de arenisca, un arco natural y mesas en el horizonte; ruinas gigantes de diseño propio medio enterradas en una salina; tormenta de arena en el horizonte y arena que vuela de las crestas. Ciclo día/noche, modo foto y cinco planos cinematográficos.
- Escenario: **Arrecife de coral**. Fondo a 5–15 m con macizos de coral, una cresta arrecifal y un cantil que cae al azul. Cáusticas animadas (Voronoi con dispersión de color) sobre la arena, la roca, los corales y los peces. Haces de luz volumétricos que atraviesan el patrón de las olas y superficie vista desde abajo con ventana de Snell y reflexión total interna. Corales procedurales (ramificados, de mesa, cerebro, abanicos y blandos que se mecen), cardúmenes, pradera de fanerógamas, caracolas y nieve marina.
- Escenario: **Cumbre bajo la aurora**. Noche en alta montaña: mirador en una arista nevada sobre un valle glaciar, cordillera al norte y aurora boreal animada (cortinas con rayos que se deslizan, pliegues que ondulan, verde con bordes magenta y techo violeta). Lago helado con grietas y burbujas que refleja la aurora, abetos nevados, un refugio con luz cálida, nieve con sastrugi y destellos de hielo, cielo con Vía Láctea.
- Plano lejano de la cámara configurable por escenario (`cameraFar`).
- Pruebas: perfil y pendientes de las dunas; profundidades del arrecife; relieve de la cumbre; miniatura, captura del manifiesto y créditos de cada escenario.
### Cambiado
- El instanciado por bloques de modelos glTF pasa a `src/core/instancing.js` (compartido).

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
