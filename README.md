# Escenarios 3D

Galería de escenarios 3D realistas que se recorren en el navegador, hechos con three.js.

**En línea:** https://aloeta-cmd.github.io/Escenarios3D/

| Escenario | Estado |
|---|---|
| Acantilados al atardecer (costa atlántica) | ✅ v0.1.0 |
| Bosque al amanecer con niebla | Próximamente |
| Casa de hormigón con luz natural | Próximamente |
| Ciudad mojada de noche | Próximamente |

## Qué incluye
- Materiales PBR con mezcla triplanar, iluminación por imagen a partir del cielo, sombras suaves que siguen a la cámara.
- Oclusión ambiental (N8AO), perspectiva aérea con niebla de altura, bloom sutil, tone mapping AgX, SMAA y profundidad de campo opcional.
- Océano con olas de Gerstner, reflejo planar, fresnel, transparencia según profundidad y espuma en la orilla.
- Hierba instanciada con viento y translucidez a contraluz.
- Cámara en órbita, recorrido en primera persona (teclado/ratón o táctil) y recorrido cinematográfico.
- Calidad baja/media/alta/ultra con detección automática y ajuste según los FPS medidos.

## Desarrollo
```sh
npm install
npm run dev      # servidor local
npm run build    # compila en dist/
npm run assets   # vuelve a descargar las texturas de Poly Haven
```
Capturas: `node scripts/shot.mjs "http://localhost:4173/Escenarios3D/?modo=cinematic&plano=2&t=0.5#costa" shots/x.png` (con `npm run preview` en marcha).

Créditos de recursos en [CREDITOS.md](CREDITOS.md).
