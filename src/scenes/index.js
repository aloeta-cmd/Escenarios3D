// Catálogo de escenarios. Los que no tienen `load` se muestran como "próximamente".
export const SCENARIOS = [
  {
    id: 'costa', nombre: 'Acantilados al atardecer', lugar: 'Costa atlántica',
    descripcion: 'Cala entre acantilados, farallones y el sol hundiéndose en el mar.',
    load: () => import('./costa/index.js'),
    tint: 'linear-gradient(160deg,#f6a15b 0%,#b5546a 45%,#26324f 100%)',
  },
  {
    id: 'bosque', nombre: 'Bosque al amanecer', lugar: 'Bosque templado',
    descripcion: 'Niebla volumétrica entre abetos, rayos de sol y un sendero entre helechos.',
    load: () => import('./bosque/index.js'),
    tint: 'linear-gradient(160deg,#e8e3c3 0%,#7d9a6a 50%,#1f3326 100%)',
  },
  {
    id: 'interior', nombre: 'Casa de hormigón', lugar: 'Interior arquitectónico',
    descripcion: 'Hormigón visto, madera y un patio con un abeto: haces de sol por el lucernario.',
    load: () => import('./interior/index.js'),
    tint: 'linear-gradient(160deg,#f2ede4 0%,#b9ab95 50%,#4a4239 100%)',
  },
  {
    id: 'ciudad', nombre: 'Ciudad mojada de noche', lugar: 'Calle urbana',
    descripcion: 'Asfalto con charcos, neones reflejados y lluvia fina.',
    load: () => import('./ciudad/index.js'),
    tint: 'linear-gradient(160deg,#ff3d81 0%,#3b2a7a 50%,#0b0d1a 100%)',
  },
  {
    id: 'desierto', nombre: 'Planeta desértico', lugar: 'Otro mundo',
    descripcion: 'Dunas colosales bajo dos soles y dos lunas, ruinas gigantes medio enterradas y una tormenta de arena en el horizonte.',
    load: () => import('./desierto/index.js'),
    tint: 'linear-gradient(160deg,#f7d9a8 0%,#d9774a 50%,#6b2f1f 100%)',
  },
  {
    id: 'arrecife', nombre: 'Arrecife de coral', lugar: 'Bajo el mar',
    descripcion: 'Cáusticas sobre la arena, haces de luz, corales, cardúmenes y un cantil que cae al azul.',
    load: () => import('./arrecife/index.js'),
    tint: 'linear-gradient(160deg,#9fe7f0 0%,#1b8aa6 45%,#06223a 100%)',
  },
  {
    id: 'cumbre', nombre: 'Cumbre bajo la aurora', lugar: 'Alta montaña',
    descripcion: 'Arista nevada, un lago helado que refleja la aurora boreal y un refugio con luz cálida.',
    load: () => import('./cumbre/index.js'),
    tint: 'linear-gradient(160deg,#5cf2a8 0%,#1d4a6b 45%,#050a18 100%)',
  },
  {
    id: 'cueva', nombre: 'Gruta de cristales', lugar: 'Bajo tierra',
    descripcion: 'Vigas de cristal gigantes, amatistas y un lago quieto bajo un único haz de sol.',
    load: () => import('./cueva/index.js'),
    tint: 'linear-gradient(160deg,#fff1cf 0%,#9a6fd6 40%,#120c18 100%)',
  },
  {
    id: 'volcan', nombre: 'Volcán al anochecer', lugar: 'Campo de lava',
    descripcion: 'Un volcán activo recortado contra el ocaso y una colada de lava que pasa junto al mirador.',
    load: () => import('./volcan/index.js'),
    tint: 'linear-gradient(160deg,#ff9a4d 0%,#a3263a 45%,#120708 100%)',
  },
  {
    id: 'luna', nombre: 'Superficie lunar', lugar: 'La Luna',
    descripcion: 'Cráteres bajo un sol rasante, cielo negro y un planeta azul suspendido sobre el horizonte.',
    load: () => import('./luna/index.js'),
    tint: 'linear-gradient(160deg,#9db7ff 0%,#4a4a4f 45%,#050506 100%)',
  },
  {
    id: 'neon', nombre: 'Megaciudad de neón', lugar: 'Ciudad del futuro',
    descripcion: 'Una pasarela mojada a 150 m de altura sobre un cañón de torres, tráfico aéreo, lluvia y nubes teñidas de neón.',
    load: () => import('./neon/index.js'),
    tint: 'linear-gradient(160deg,#ff2fa0 0%,#3b1d6e 45%,#050a1a 100%)',
  },
];
