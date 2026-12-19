# Escenarios 3D

Galería de escenarios 3D realistas que se recorren en el navegador, hechos con three.js.

**En línea:** https://aloeta-cmd.github.io/Escenarios3D/

| Escenario | Estado |
|---|---|
| Acantilados al atardecer (costa atlántica) | ✅ v0.1.0 |
| Bosque al amanecer con niebla | ✅ v0.2.0 |
| Casa de hormigón con luz natural | ✅ v0.5.0 |
| Ciudad mojada de noche | ✅ v0.3.0 |
| Planeta desértico (dos soles, dunas colosales y ruinas) | 🚧 v0.7.0 |
| Arrecife de coral con cáusticas | 🚧 v0.7.0 |
| Cumbre nevada con aurora boreal | 🚧 v0.7.0 |
| Gruta de cristales | 🚧 v0.8.0 |
| Volcán al anochecer | 🚧 v0.8.0 |
| Superficie lunar | 🚧 v0.8.0 |
| Megaciudad de neón | 🚧 v0.8.0 |

## Qué incluye
- Materiales PBR con mezcla triplanar, iluminación por imagen a partir del cielo, sombras suaves que siguen a la cámara.
- Oclusión ambiental (N8AO), perspectiva aérea con niebla de altura, bloom sutil, tone mapping AgX, SMAA y profundidad de campo opcional.
- Océano con olas de Gerstner, reflejo planar, fresnel, transparencia según profundidad y espuma en la orilla.
- Hierba instanciada con viento y translucidez a contraluz.
- Niebla volumétrica con rayos de sol: marcha de rayos sobre el mapa de sombras del sol (dispersión Henyey-Greenstein).
- Casa de hormigón: sonda de luz interior (captura cúbica del salón con rebotes acumulados), sol con sombras y haces de polvo por el ventanal, luz de cielo con luces de área y lámparas que se encienden al anochecer.
- Ciudad de noche: asfalto mojado con charcos y reflejo planar con desenfoque según rugosidad, ondas de lluvia, ventanas con mapeo de interiores, neones con parpadeo y un grupo de luces dinámicas asignadas a los emisores más cercanos.
- Bosque de abetos procedurales con tres niveles de detalle, helechos, rocas con musgo y troncos instanciados por bloques.
- Cámara en órbita, recorrido en primera persona (teclado/ratón o táctil) y recorrido cinematográfico.
- Calidad baja/media/alta/ultra con detección automática y ajuste según los FPS medidos.

## Desarrollo
```sh
npm install
npm run dev      # servidor local
npm run build    # compila en dist/
npm run assets   # vuelve a descargar las texturas de Poly Haven
```
## Galería, recorridos y modo foto
- **Recorrido por todos los escenarios** (botón de la galería): encadena los planos cinematográficos de cada escenario con fundidos. En el modo cinemático la interfaz se oculta sola a los 3 s y aparecen franjas de cine.
- **◀ ▶** (o las flechas del teclado) pasan al escenario anterior o siguiente con transición.
- **Modo foto** (botón *Foto* o tecla **P**): congela el plano, oculta la interfaz y permite ajustar exposición, desenfoque (distancia e intensidad) y la hora del día en la costa, el bosque y la casa; descarga PNG a resolución de pantalla o doble. **H** oculta el panel.
- **Ciclo día/noche** (botón o tecla **C**) en la costa, el bosque y la casa: un día en unos 3 minutos, con luna, estrellas y exposición automática.

## Instalar como app
Escenarios 3D es una PWA: en Chrome/Edge aparece el botón **Instalar app** en la galería (o el icono de instalar en la barra de direcciones); en iPhone/iPad, Safari → Compartir → *Añadir a pantalla de inicio*. Los escenarios ya visitados funcionan sin conexión. Cuando hay una versión nueva aparece el aviso «Nueva versión disponible».

Comprobación automática: `node scripts/pwa-check.mjs http://localhost:4310/Escenarios3D/` (manifiesto, instalabilidad según Chrome, caché y carga sin conexión).

Parámetros de URL para pruebas: `?calidad=bajo|medio|alto|ultra`, `?modo=orbit|walk|cinematic`, `?plano=N&t=0.5` (fija un plano cinemático).

Capturas: `node scripts/shot.mjs "http://localhost:4310/Escenarios3D/?modo=cinematic&plano=2&t=0.5#costa" shots/x.png` (con `npm run preview` en marcha).

Créditos de recursos en [CREDITOS.md](CREDITOS.md).

## Desarrollo
- `npm run lint`, `npm test` (Vitest) y `npm run smoke` (cada escenario en Chrome sin ventana, con presupuestos de tamaño): los tres se ejecutan en CI.
- Arquitectura, carga diferida, assets (KTX2 y meshopt), calidad automática y **cómo añadir un escenario**: [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md).
- Historial de versiones: [CHANGELOG.md](CHANGELOG.md).
