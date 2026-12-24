/**
 * Category and subcategory icons (section 2 of the rebuild brief): single-stroke outlines on a
 * 24 px grid, 1.6 px stroke, round caps, drawn in `muted` and `accent-ink` when selected. They
 * redraw the old app's schematic shapes (resistor box, capacitor plates, coil, DIP chip, BJT circle,
 * diode, crystal, header...) in the Bugra style and fill every gap. A gallery for review is
 * rendered to docs/design/category-icons.png by `npm run test:visual`.
 */
const C = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const R = (x: number, y: number, w: number, h: number, r = 0) =>
  r
    ? `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`
    : `M${x} ${y}h${w}v${h}h${-w}z`;
const DOT = (x: number, y: number) => `M${x} ${y}h.01`;

// Shared building blocks.
const LEADS = 'M2 12h4M18 12h4';
const RES_BOX = R(6, 9, 12, 6, 1);
const CAP = ['M2 12h8', 'M14 12h8', 'M10 6.5v11', 'M14 6.5v11'];
const COIL = 'M3 13h1.5a2.4 2.4 0 0 1 4.5 0 2.4 2.4 0 0 1 4.5 0 2.4 2.4 0 0 1 4.5 0H21';
const DIODE = ['M2 12h6.5', 'M15.5 12H22', 'M8.5 7l7 5-7 5z', 'M15.5 7v10'];
const DIP = [R(7, 4, 10, 16, 1.5), 'M10.5 4a1.5 1.5 0 0 0 3 0', 'M4 8h3M4 12h3M4 16h3M17 8h3M17 12h3M17 16h3'];
const QFP = [R(6, 6, 12, 12, 1.5), 'M9 3v3M12 3v3M15 3v3M9 18v3M12 18v3M15 18v3M3 9h3M3 12h3M3 15h3M18 9h3M18 12h3M18 15h3', DOT(9, 9)];
const BJT_BODY = [C(13, 12, 7.5), 'M3 12h6.5', 'M9.5 8v8', 'M9.5 10l5.5-3.5V3', 'M9.5 14l5.5 3.5V21'];
const MOS_BODY = ['M3 12h5.5', 'M8.5 7.5v9', 'M11 7v3M11 10.8v2.4M11 14v3', 'M11 8.5h5V3', 'M11 15.5h5V21', 'M11 12h5v3.5'];
const RELAY_COIL = [R(3, 8, 7, 8, 1), 'M3 12h7', 'M6.5 5v3M6.5 16v3'];
// A breakout board with its pin row; the module icons draw their function on it.
const MODULE = [R(3, 3.5, 18, 13, 2), 'M7.5 16.5v4M12 16.5v4M16.5 16.5v4'];
// A bare board: two pads and the tracks between them and the edges.
const PCB = [R(3, 4, 18, 16, 2), C(8, 9, 1.5), C(16, 15, 1.5), 'M8 10.5V12l3 3v5', 'M16 13.5V12l-3-3V4'];
const CHIP_SMD = [R(5, 8, 14, 8, 1.2), 'M8 8v8', 'M16 8v8'];
const CRYSTAL = ['M2 12h4', 'M18 12h4', 'M6 7v10', 'M18 7v10', R(8.5, 8, 7, 8, 0.8)];
const coil = (side: 'left' | 'right', turns: number) => {
  const h = 16 / turns;
  const r = +(h / 2).toFixed(3);
  const bump = side === 'left' ? `a${r} ${r} 0 0 1 0 ${h.toFixed(3)}` : `a${r} ${r} 0 0 0 0 ${h.toFixed(3)}`;
  return side === 'left' ? `M3 4h2.5${bump.repeat(turns)}H3` : `M21 4h-2.5${bump.repeat(turns)}H21`;
};
const CORE = ['M11 4v16', 'M13 4v16'];
const TRANSFORMER = [coil('left', 4), coil('right', 4), ...CORE];
// Two emission arrows leaving the diode (up and away from the cathode), heads drawn open.
const LED_RAYS = ['M13.5 6l3.5-3.5', 'M14.4 2.5H17v2.6', 'M16.5 8.5l3.5-3.5', 'M17.4 5H20v2.6'];
/** A diode drawn on the edge from (x1, y1) to (x2, y2), pointing towards the second point. */
function edgeDiode(x1: number, y1: number, x2: number, y2: number): string[] {
  const len = Math.hypot(x2 - x1, y2 - y1);
  const [ux, uy] = [(x2 - x1) / len, (y2 - y1) / len];
  const [px, py] = [-uy, ux];
  const [mx, my] = [(x1 + x2) / 2, (y1 + y2) / 2];
  const f = (n: number) => +n.toFixed(2);
  const a = 1.7; // half the triangle's length along the edge
  const w = 2; // half its width
  const [bx, by] = [mx - ux * a, my - uy * a];
  const [tx, ty] = [mx + ux * a, my + uy * a];
  return [
    `M${f(bx + px * w)} ${f(by + py * w)}L${f(tx)} ${f(ty)}L${f(bx - px * w)} ${f(by - py * w)}z`,
    `M${f(tx + px * w)} ${f(ty + py * w)}L${f(tx - px * w)} ${f(ty - py * w)}`,
  ];
}
/** A bridge rectifier: four diodes on a diamond, all conducting towards + (top) from - (bottom). */
const BRIDGE = [
  'M12 3L21 12L12 21L3 12z',
  ...edgeDiode(3, 12, 12, 3),
  ...edgeDiode(21, 12, 12, 3),
  ...edgeDiode(12, 21, 3, 12),
  ...edgeDiode(12, 21, 21, 12),
];
const SENSOR_WAVES = ['M7.75 7.75a6 6 0 0 0 0 8.5', 'M16.25 7.75a6 6 0 0 1 0 8.5', 'M5.25 5.25a9.5 9.5 0 0 0 0 13.5', 'M18.75 5.25a9.5 9.5 0 0 1 0 13.5'];

/** A gear outline: `teeth` teeth between radius `root` and `tip`. */
function gear(cx: number, cy: number, root: number, tip: number, teeth: number): string {
  const f = (n: number) => +n.toFixed(2);
  const pt = (r: number, a: number) => `${f(cx + r * Math.cos(a))} ${f(cy + r * Math.sin(a))}`;
  const step = (2 * Math.PI) / teeth;
  let d = '';
  for (let i = 0; i < teeth; i++) {
    const a = i * step - Math.PI / 2;
    d += `${i ? 'L' : 'M'}${pt(root, a - step * 0.32)}L${pt(tip, a - step * 0.2)}L${pt(tip, a + step * 0.2)}L${pt(root, a + step * 0.32)}`;
  }
  return `${d}z`;
}

export const CATEGORY_ICONS: Record<string, string[]> = {
  // ---- Categories ----
  resistor: [LEADS, RES_BOX],
  potentiometer: [LEADS, RES_BOX, 'M12 3v5', 'M10 6l2 2.5 2-2.5'],
  thermistor: [LEADS, RES_BOX, 'M5 19l3-3h11'],
  varistor: [LEADS, RES_BOX, 'M5 18.5h2.5L16.5 5.5'],
  capacitor: CAP,
  inductor: [COIL],
  transformer: TRANSFORMER,
  transistor: BJT_BODY.concat(['M15 17.5l-3.2-.4 1.4-2.3']),
  thyristor: [...DIODE, 'M15.5 12l3 4.5V21'],
  diode: DIODE,
  led: [...DIODE.map((d) => d.replace('M15.5 12H22', 'M15.5 12H18')), ...LED_RAYS],
  ic: DIP,
  microcontroller: QFP,
  sensor: [C(12, 12, 2), ...SENSOR_WAVES],
  // Coil (with its diagonal), the dashed mechanical link and the switch blade it moves.
  relay: [R(3, 8, 6, 8, 1), 'M3 16l6-8', 'M6 5v3M6 16v3', 'M9 12.5h1.2M12 12.5h1.2M15 12.5h1.5', 'M16 21v-4l4.5-8.5', 'M19.5 3v4.5'],
  connector: [R(11, 3, 8, 18, 1.5), 'M5 7h6M5 12h6M5 17h6', DOT(15, 7), DOT(15, 12), DOT(15, 17)],
  crystal: CRYSTAL,
  switch: [C(6.5, 15, 1.5), C(17.5, 15, 1.5), 'M2.5 15H5M19 15h2.5', 'M7.8 14.2L17 8'],
  module: [...MODULE, R(9, 7, 6, 6, 0.8)],
  mechanical: ['M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z', C(12, 12, 3.2)],
  // A tube of paste: nozzle, body, crimped end.
  consumables: ['M5.5 21h13', 'M6.5 21l1-10.5 3-3h3l3 3 1 10.5', 'M10.5 7.5l.5-5h2l.5 5', 'M10 15h4'],
  uncategorized: [R(4, 4, 16, 16, 3), 'M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.5v.7', DOT(12, 17)],
  custom: ['M12 3.5l4 7H8z', R(3.5, 14, 6.5, 6.5, 1), C(17.25, 17.25, 3.25)],

  // ---- Resistors ----
  'resistor-axial': [LEADS, R(6, 8.5, 12, 7, 3.5), 'M9.5 8.5v7', 'M12 8.5v7', 'M14.5 8.5v7'],
  'resistor-wirewound': [LEADS, RES_BOX, 'M8 15l1.5-6M11 15l1.5-6M14 15l1.5-6'],
  'chip-smd': CHIP_SMD,
  'resistor-power': ['M2 12h3M19 12h3', R(5, 7, 14, 10, 1.5), 'M8 7v10M16 7v10', 'M10.5 10h3M10.5 14h3'],
  'resistor-precision': [LEADS, RES_BOX, 'M12 3v4', 'M10 5h4', 'M10 19.5h4'],
  'resistor-network': [R(3, 7, 18, 7, 1), 'M6 14v4M10 14v4M14 14v4M18 14v4', DOT(5.5, 10.5)],
  shunt: ['M2 12h3M19 12h3', R(5, 9.5, 14, 5, 1), 'M8 9.5V6M16 9.5V6'],

  // ---- Potentiometers ----
  trimpot: [R(5, 5, 14, 14, 2), C(12, 12, 4), 'M9.5 14.5l5-5', 'M8 19v2.5M12 19v2.5M16 19v2.5'],
  'trimpot-multiturn': [R(3, 7, 18, 9, 1.5), 'M6 11.5h.01', 'M14 9.5a2 2 0 1 1 0 4', 'M7 16v4M12 16v4M17 16v4'],
  knob: [C(12, 10, 6.5), 'M12 10l3.5-3.5', 'M8 19h8'],
  'knob-log': [C(12, 10, 6.5), 'M12 10l3.5-3.5', 'M7 20c3 0 6-1 10-4'],
  slider: [R(3, 9, 18, 6, 3), R(10, 6, 4, 12, 1)],

  // ---- Thermistors and varistors ----
  'thermistor-ntc': [LEADS, RES_BOX, 'M5 19l3-3h11', 'M19.5 3v4', 'M18 5.5l1.5 1.5L21 5.5'],
  'thermistor-ptc': [LEADS, RES_BOX, 'M5 19l3-3h11', 'M19.5 7V3', 'M18 4.5L19.5 3 21 4.5'],
  'varistor-disc': [C(12, 9, 6), 'M9 15v6M15 15v6', 'M9 9h6'],

  // ---- Capacitors ----
  'capacitor-polarized': ['M2 12h8', 'M15 12h7', 'M10 6.5v11', 'M15.5 6.5a8 8 0 0 0 0 11', 'M5 7h3M6.5 5.5v3'],
  'capacitor-disc': [C(12, 9, 6), 'M10 15v6M14 15v6'],
  'capacitor-tantalum': ['M12 3c-3 4-5 7-5 9.5a5 5 0 0 0 10 0C17 10 15 7 12 3z', 'M10 18v3M14 18v3', 'M10 11h4M12 9v4'],
  'capacitor-film': [R(5, 6, 14, 11, 1.5), 'M9 17v4M15 17v4', 'M8.5 11.5h7'],
  'capacitor-can': [R(7, 3, 10, 15, 2), 'M7 6.5h10', 'M10 18v3M14 18v3'],
  'capacitor-super': ['M2 12h7', 'M15 12h7', 'M9 6v12M10.5 6v12', 'M13.5 6v12M15 6v12'],
  'chip-mlcc': [...CHIP_SMD, 'M11 10.5v3M13 10.5v3'],
  'capacitor-variable': [...CAP, 'M6 18L18 6', 'M15 6h3v3'],

  // ---- Inductors ----
  'inductor-core': [COIL, 'M3 8h18', 'M3 6h18'],
  toroid: [C(12, 12, 8), C(12, 12, 4), 'M6 6.5l2.8 2.8M18 6.5l-2.8 2.8M6 17.5l2.8-2.8M18 17.5l-2.8-2.8'],
  choke: ['M3 9h1.5a2.4 2.4 0 0 1 4.5 0 2.4 2.4 0 0 1 4.5 0 2.4 2.4 0 0 1 4.5 0H21', 'M3 17h1.5a2.4 2.4 0 0 1 4.5 0 2.4 2.4 0 0 1 4.5 0 2.4 2.4 0 0 1 4.5 0H21', 'M3 12.5h18', DOT(4, 6), DOT(4, 20)],
  'inductor-power': [R(5, 5, 14, 14, 3), C(12, 12, 4), 'M12 8a4 4 0 0 1 0 8'],
  'inductor-smd': [R(4, 6, 16, 12, 2), 'M8 6v12M16 6v12', 'M10 12h4'],
  'ferrite-bead': ['M2 12h5', 'M17 12h5', R(7, 8, 10, 8, 4), 'M10 8v8M14 8v8'],

  // ---- Transformers ----
  'transformer-up': [coil('left', 3), coil('right', 5), ...CORE],
  'transformer-down': [coil('left', 5), coil('right', 3), ...CORE],
  'transformer-isolation': [...TRANSFORMER, 'M12 1.5v1.5M12 21v1.5'],
  'transformer-audio': [coil('left', 4), ...CORE, 'M15.5 9.5h2l3.5-3v11l-3.5-3h-2z'],
  'toroid-transformer': [C(12, 12, 8), C(12, 12, 4), 'M4 12h4M16 12h4', 'M12 4v4M12 16v4'],
  'transformer-pulse': [...TRANSFORMER, DOT(7, 3.5), DOT(17, 3.5)],

  // ---- Transistors ----
  'bjt-npn': BJT_BODY.concat(['M15 17.5l-3.2-.4 1.4-2.3']),
  'bjt-pnp': BJT_BODY.concat(['M10 14.6l3.2.4-1.4 2.3']),
  'mosfet-n': [...MOS_BODY, 'M11 12l2.5-1.5v3z'],
  'mosfet-p': [...MOS_BODY, 'M16 12l-2.5-1.5v3z'],
  igbt: ['M3 12h5.5', 'M8.5 7.5v9', 'M11 7v10', 'M11 9.5l5-3V3', 'M11 14.5l5 3V21', 'M16 17.5l-3-.3 1.2-2.3'],
  jfet: ['M3 15h7', 'M10 7v10', 'M10 9h6V3', 'M10 15.5h6V21', 'M7 13.5l2.5 1.5L7 16.5'],
  darlington: [C(13, 12, 8), 'M3 12h4', 'M7 9v6', 'M7 10.5l4-2.5V4', 'M7 13.5l3.5 2', 'M12 14v-4.5', 'M12 11l4-2.5V4', 'M12 13l4 2.5V20'],

  // ---- Thyristors ----
  scr: [...DIODE, 'M15.5 12l3 4.5V21'],
  triac: ['M2 12h4', 'M18 12h4', 'M6 4v16', 'M18 4v16', 'M6 6l12 5-12 0z', 'M18 13l-12 5 12 0z', 'M6 18l-3 3'],
  diac: ['M2 12h4', 'M18 12h4', 'M6 4v16', 'M18 4v16', 'M6 6l12 5-12 0z', 'M18 13l-12 5 12 0z'],

  // ---- Diodes ----
  'diode-schottky': [...DIODE.slice(0, 3), 'M15.5 7v10', 'M15.5 7h2v1.5', 'M15.5 17h-2v-1.5'],
  'diode-zener': [...DIODE.slice(0, 3), 'M15.5 7v10', 'M15.5 7l2-1.5', 'M15.5 17l-2 1.5'],
  'diode-tvs': ['M2 12h3', 'M19 12h3', 'M5 8l6 4-6 4z', 'M19 8l-6 4 6 4z', 'M12 7v10', 'M12 7l1.5-1M12 17l-1.5 1'],
  'diode-fast': [...DIODE, 'M3 5h4M5.5 3.5L7 5 5.5 6.5'],
  bridge: BRIDGE,
  'diode-varactor': [...DIODE.slice(0, 3), 'M15.5 7v10', 'M18 7v10', 'M18 12h4'],

  // ---- LEDs ----
  'led-power': [...DIODE.map((d) => d.replace('M15.5 12H22', 'M15.5 12H18')), ...LED_RAYS, 'M4 20h16'],
  'led-rgb': [C(8, 9, 4), C(16, 9, 4), C(12, 15.5, 4)],
  'led-addressable': [R(4, 4, 16, 16, 2.5), C(12, 12, 3.5), 'M2 8h2M2 16h2M20 8h2M20 16h2'],
  'led-ir': [...DIODE.map((d) => d.replace('M15.5 12H22', 'M15.5 12H18')), 'M17.5 5c1-1 2-1 3 0', 'M19 3c2-2 3-1 3 0'],
  'led-uv': [...DIODE.map((d) => d.replace('M15.5 12H22', 'M15.5 12H18')), 'M18 5l1-2M20.5 6.5l2-1M19.5 9h2.5'],
  laser: [...DIODE.map((d) => d.replace('M15.5 12H22', 'M15.5 12H18')), 'M17 5l5-3'],
  'led-segment': [R(5, 3, 14, 18, 2), 'M9 7h6', 'M9 12h6', 'M9 17h6', 'M9 7v10', 'M15 7v10'],
  photo: [...DIODE, 'M3 5.5l2.5 2.5M5.5 8h-2M5.5 8V6', 'M6 3l2.5 2.5M8.5 5.5h-2M8.5 5.5v-2'],

  // ---- ICs ----
  opamp: ['M6 4v16l14-8z', 'M2 8h4M2 16h4', 'M20 12h2', 'M7.5 8h2.5M8.75 6.75v2.5', 'M7.5 16h2.5'],
  comparator: ['M6 4v16l14-8z', 'M2 8h4M2 16h4', 'M20 12h2', 'M8 14h2v-4h2'],
  timer: [...DIP, C(12, 12, 2.6), 'M12 10.5V12l1 .8'],
  regulator: [R(5, 7, 14, 10, 1.5), 'M2 10h3', 'M19 10h3', 'M12 17v4', 'M8 12h2M14 12h2'],
  'regulator-switching': [R(5, 7, 14, 10, 1.5), 'M2 10h3', 'M19 10h3', 'M12 17v4', 'M8 13.5h2v-3h2v3h2v-3h2'],
  reference: ['M2 12h6.5', 'M15.5 12H22', 'M8.5 7l7 5-7 5z', 'M15.5 7v10', 'M12 14.5V21'],
  'gate-driver': [R(4, 5, 12, 14, 1.5), 'M16 9h2.5a2 2 0 0 1 2 2v2', 'M16 15h5', 'M7 9h3M7 12h5M7 15h3'],
  motor: [C(12, 12, 8.5), 'M8.5 15.5v-7L12 13l3.5-4.5v7'],
  pwm: [R(3, 4, 18, 16, 2), 'M5 15h3v-6h3v6h3v-6h3v6h2'],
  optocoupler: [R(3, 4, 18, 16, 2), 'M6 8.5l3 3.5-3 3.5z', 'M9 8.5v7', 'M12 10.5l2 1.5M12 13.5l2 1.5', 'M16 8v8', 'M16 10l3-2', 'M16 14l3 2'],
  'logic-gate': ['M5 5h6a7 7 0 0 1 0 14H5z', 'M2 9h3M2 15h3', 'M18 12h4'],
  'shift-register': [R(2.5, 8, 5, 8, 1), R(9.5, 8, 5, 8, 1), R(16.5, 8, 5, 8, 1), 'M7.5 12h2M14.5 12h2', 'M4 5h16', 'M17.5 3.5L19 5l-1.5 1.5'],
  mux: ['M6 3l12 4v10L6 21z', 'M2 7h4M2 12h4M2 17h4', 'M18 12h4', 'M12 19v3'],
  'led-driver': [R(3, 6, 10, 12, 1.5), 'M13 12h2', 'M15 8.5l5 3.5-5 3.5z', 'M20 8.5v7', 'M18 4.5l2-2'],
  serial: [R(3, 7, 18, 10, 5), DOT(7.5, 10.5), DOT(11, 10.5), DOT(14.5, 10.5), DOT(9.25, 13.5), DOT(12.75, 13.5), DOT(16.5, 10.5)],
  bus: ['M2 9h20', 'M2 15h20', 'M6 9v6', 'M12 9v6', 'M18 9v6'],
  wireless: [...DIP, 'M9.5 10a3.5 3.5 0 0 1 5 0', 'M11 12a1.4 1.4 0 0 1 2 0', DOT(12, 14)],
  antenna: ['M12 10v11', 'M8.5 21h7', C(12, 8.5, 1.5), 'M9 5.5a4.25 4.25 0 0 0 0 6M15 5.5a4.25 4.25 0 0 1 0 6', 'M6.5 3a7.75 7.75 0 0 0 0 11M17.5 3a7.75 7.75 0 0 1 0 11'],
  speaker: ['M4 9h4l5-4v14l-5-4H4z', 'M16 9a4 4 0 0 1 0 6', 'M18.5 6.5a7.5 7.5 0 0 1 0 11'],
  adc: ['M2 12c1.5-5 3-5 4.5 0s3 5 4.5 0', 'M13 16h2.5v-3H18v-3h2.5v-3H22', 'M2 20h20'],
  dac: ['M2 16h2.5v-3H7v-3h2.5V7H11', 'M13 12c1.5-5 3-5 4.5 0s3 5 4.5 0', 'M2 20h20'],
  memory: [R(4, 6, 16, 12, 1.5), 'M7 6V3M10 6V3M14 6V3M17 6V3M7 18v3M10 18v3M14 18v3M17 18v3', 'M8 10h8M8 14h5'],
  clock: [C(12, 12, 8.5), 'M12 7v5l3.5 2'],
  'battery-charger': [R(3, 7, 16, 10, 1.5), 'M19 10.5h2v3h-2', 'M11.5 8.5L9 12.5h3.5L10 15.5'],
  'current-sense': [C(12, 12, 8), 'M8 15l1.6-6h.8L12 15', 'M8.6 13h3', 'M14 11h3M15.5 9.5v3'],

  // ---- Sensors ----
  thermometer: ['M7.5 13.5v-8a2.5 2.5 0 0 1 5 0v8a4 4 0 1 1-5 0z', 'M10 16.5V10', 'M16 5h3M16 9h3M16 13h3'],
  humidity: ['M12 3.5c3.5 4.5 6 7.5 6 10.5a6 6 0 0 1-12 0c0-3 2.5-6 6-10.5z', 'M9.5 14.5a2.5 2.5 0 0 0 2.5 2.5'],
  gauge: ['M6 18.5a9 9 0 1 1 12 0', C(12, 12, 1.5), 'M13 11l3.5-3.5'],
  magnet: ['M5 4.5h4v8a3 3 0 0 0 6 0v-8h4v8a7 7 0 0 1-14 0z', 'M5 8.5h4M15 8.5h4'],
  axes: ['M10 14V3M10 14h11M10 14l-6 6', 'M7.5 5.5L10 3l2.5 2.5', 'M18.5 11.5L21 14l-2.5 2.5', 'M4 16.5V20h3.5'],
  rotation: ['M12 3v18', 'M15 15.8A9 4 0 1 0 9 15.8', 'M6.5 13.2L9 15.8l-2.5 2.6'],
  imu: [R(3.5, 3.5, 17, 17, 2), 'M12 13V7M12 13l5 3M12 13l-5 3'],
  proximity: [R(3, 8, 5, 8, 1), 'M11 9a4.25 4.25 0 0 1 0 6', 'M14 6a8.5 8.5 0 0 1 0 12', 'M20.5 4v16'],
  distance: ['M3 6v12M21 6v12', 'M6 12h12', 'M9 9l-3 3 3 3', 'M15 9l3 3-3 3'],
  ultrasonic: [R(4, 12, 6, 8, 1), R(14, 12, 6, 8, 1), 'M2.5 20h19', 'M9 8a4.25 4.25 0 0 1 6 0', 'M6 5a8.5 8.5 0 0 1 12 0'],
  motion: [C(13.5, 4.5, 2), 'M12.5 9.5L11 15l3.5 2 .5 4.5', 'M11 15l-1 3-3.5 3', 'M7 13.5l1.5-3 4-1 2.5 3 3 .5'],
  light: [C(12, 12, 4), 'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4'],
  gas: ['M3 8.5h9a2.75 2.75 0 1 0-2.75-2.75', 'M3 12.5h14.5a3 3 0 1 0-3-3', 'M3 16.5h9a2.5 2.5 0 1 1-2.5 2.5'],
  force: ['M12 3v9', 'M8.5 8.5L12 12l3.5-3.5', 'M3 15.5h18', 'M6.5 15.5l-3 5h6zM17.5 15.5l-3 5h6z'],

  // ---- Relays ----
  'relay-dpdt': [...RELAY_COIL, 'M14 5.5l4.5 2', 'M14 13.5l4.5 2', 'M20 4v3M20 12v3', 'M14 6.5v.01M14 14.5v.01'],
  'relay-ssr': [R(3, 5, 18, 14, 2), 'M6 9l3 3-3 3z', 'M9 9v6', 'M12 12h2', 'M15 9v6l3-3z'],
  reed: [R(3, 8, 18, 8, 4), 'M2 12h5l5 1.5', 'M22 12h-6'],

  // ---- Connectors ----
  header: [R(3, 10, 18, 5, 1), 'M6 10V4M10 10V4M14 10V4M18 10V4', 'M6 15v5M10 15v5M14 15v5M18 15v5'],
  'header-female': [R(3, 4, 18, 11, 1), 'M6 4v5M10 4v5M14 4v5M18 4v5', 'M6 15v5M10 15v5M14 15v5M18 15v5'],
  terminal: [R(3, 4, 18, 13, 1), 'M9 4v13M15 4v13', C(6, 10.5, 0.5), C(12, 10.5, 0.5), C(18, 10.5, 0.5), 'M6 17v4M12 17v4M18 17v4'],
  'ic-socket': [R(5, 3, 14, 18, 1.5), 'M10 3a2 2 0 0 0 4 0', 'M8 7.5h1.5M8 11h1.5M8 14.5h1.5M8 18h1.5', 'M14.5 7.5H16M14.5 11H16M14.5 14.5H16M14.5 18H16'],
  housing: [R(4.5, 10, 15, 10.5, 1.5), 'M8 10V3.5M12 10V3.5M16 10V3.5', 'M8 14v2.5M12 14v2.5M16 14v2.5'],
  usb: ['M12 3.5v14', 'M9.5 5.5L12 3l2.5 2.5', C(12, 19.25, 1.75), 'M12 16l-5.5-3v-2', C(6.5, 9.25, 1.75), 'M12 13.5l5.5-3V8', R(15.75, 4.5, 3.5, 3.5, 0.3)],
  rj45: ['M3.5 4.5h17v11h-4v4h-9v-4h-4z', 'M7.5 4.5V9M10.5 4.5V9M13.5 4.5V9M16.5 4.5V9'],
  dsub: ['M4.9 6h14.2a2 2 0 0 1 1.9 2.5l-1.9 8a2 2 0 0 1-1.9 1.5H6.8a2 2 0 0 1-1.9-1.5L3 8.5A2 2 0 0 1 4.9 6z', DOT(8, 10), DOT(12, 10), DOT(16, 10), DOT(10, 14), DOT(14, 14)],
  'dc-jack': [R(3, 9, 8, 6, 0.5), R(11, 6.5, 6.5, 11, 1.5), 'M6 9v6', 'M17.5 12h4'],
  bullet: ['M4.5 6h11.5l5 3.5v5L16 18H4.5A1.5 1.5 0 0 1 3 16.5v-9A1.5 1.5 0 0 1 4.5 6z', C(8, 12, 2), C(15, 12, 2)],
  coax: [C(12, 12, 7), C(12, 12, 3.5), DOT(12, 12), 'M2.5 12H5M19 12h2.5'],
  idc: [R(3, 3, 5, 18, 1), R(16, 3, 5, 18, 1), 'M8 6h8M8 10h8M8 14h8M8 18h8'],

  // ---- Crystals ----
  oscillator: [R(3, 5, 18, 14, 2), 'M6 12c1.5-4 3-4 4.5 0s3 4 4.5 0 3-4 3-4'],
  tcxo: [...CRYSTAL, 'M12 2v3'],
  resonator: [...CRYSTAL, 'M12 16v6'],

  // ---- Switches ----
  tactile: ['M12 2.5v4M9.5 4L12 6.5 14.5 4', 'M8 13v-3h8v3', R(4, 13, 16, 5, 1), 'M7 18v3M17 18v3'],
  'slide-switch': [R(3, 10, 18, 6.5, 1), 'M6.5 10V5.5h5V10', 'M7 16.5v4M12 16.5v4M17 16.5v4'],
  toggle: [R(4, 13, 16, 5, 1), 'M8.5 13V9.5h7V13', 'M12 9.5L15.5 3', 'M7 18v3M12 18v3M17 18v3'],
  'rotary-switch': [C(12, 14, 5.5), 'M12 14l4.8-2.8', 'M12 6V4.5M18.9 10l1.3-.75M5.1 10l-1.3-.75M18.9 18l1.3.75M5.1 18l-1.3.75'],
  dip: [R(3, 6, 18, 12, 1.5), 'M7.5 9v2.5M12 9v2.5M16.5 12.5V15', 'M7.5 6V3M12 6V3M16.5 6V3M7.5 18v3M12 18v3M16.5 18v3'],
  rocker: [R(6, 3, 12, 18, 2), 'M6 12h12', 'M12 6v3', C(12, 16.5, 1.75)],
  limit: [R(3, 12, 18, 6.5, 1), 'M6 18.5V21M12 18.5V21M18 18.5V21', 'M5.5 12V9.5L16.5 6', C(18.5, 5.5, 2)],

  // ---- Modules ----
  'module-power': [...MODULE, 'M13 6l-3.5 4.5h5L11 14'],
  'module-sensor': [...MODULE, DOT(12, 10), 'M9 7a4.25 4.25 0 0 0 0 6M15 7a4.25 4.25 0 0 1 0 6'],
  display: [...MODULE, R(6, 6.5, 12, 7, 0.5)],
  'module-rf': [...MODULE, DOT(12, 13), 'M9.75 10.25a3.2 3.2 0 0 1 4.5 0', 'M7.5 8a6.4 6.4 0 0 1 9 0'],
  devboard: [R(5, 5.5, 16, 13, 2), 'M5 9.5H2.5v5H5', R(10.5, 9.5, 5, 5, 0.5), 'M9 5.5V3M13 5.5V3M17 5.5V3M9 18.5V21M13 18.5V21M17 18.5V21'],
  programmer: ['M8.5 8V3h7v5', R(5, 8, 14, 13, 2), 'M8.5 12l2.5 2.5L8.5 17', 'M13 17h2.5'],
  meter: [R(3, 5, 18, 14, 2), 'M6 15a6 6 0 0 1 12 0', 'M12 15l3-4'],

  // ---- Mechanical ----
  heatsink: [R(3, 16, 18, 4, 0.5), 'M4 16V4M8 16V4M12 16V4M16 16V4M20 16V4'],
  standoff: ['M3 7.5h18M3 16.5h18', 'M8.5 7.5v9M15.5 7.5v9', 'M9.5 7.5V4h5v3.5M9.5 16.5V20h5v-3.5'],
  screw: ['M6 8a6 5 0 0 1 12 0z', 'M9 8v9.5l3 3.5 3-3.5V8', 'M9 13l6-2M9 17l6-2'],
  fan: [R(3, 3, 18, 18, 2.5), C(12, 12, 2), 'M12 10c-1-3 0-5 3-5', 'M14 12c3-1 5 0 5 3', 'M12 14c1 3 0 5-3 5', 'M10 12c-3 1-5 0-5-3'],
  cable: [R(2.5, 8, 9.5, 8, 1.5), 'M12 12h9.5', 'M12 10c3 0 3-4.5 6-4.5h3.5', 'M12 14c3 0 3 4.5 6 4.5h3.5'],
  pcb: PCB,
  enclosure: [R(5, 4, 14, 16, 2), DOT(8.5, 7.5), DOT(15.5, 7.5), DOT(8.5, 16.5), DOT(15.5, 16.5), 'M5 10H2.5v4H5M19 10h2.5v4H19'],
  'battery-holder': ['M3 6.5V17a1.5 1.5 0 0 0 1.5 1.5h15A1.5 1.5 0 0 0 21 17V6.5', R(6, 6.5, 9, 8.5, 1), 'M17.5 9.5v2.5'],

  // ---- Consumables ----
  // A spool of solder wire seen from the side, with the free end hanging down.
  solder: ['M4.5 4v16M16.5 4v16', 'M4.5 7h12M4.5 17h12', 'M8 17L9.5 7M12 17l1.5-10', 'M16.5 7h1a3 3 0 0 1 3 3v10'],
  flux: ['M9.5 2.5h5V6h-5z', 'M9.5 6L6.5 9.5V20a1.5 1.5 0 0 0 1.5 1.5h8a1.5 1.5 0 0 0 1.5-1.5V9.5L14.5 6', 'M12 11c1.6 2 2.5 3.2 2.5 4.5a2.5 2.5 0 0 1-5 0c0-1.3.9-2.5 2.5-4.5z'],
  'heat-shrink': ['M5 9a2 3 0 1 0 0 6a2 3 0 1 0 0-6z', 'M5 9h14a2 3 0 0 1 0 6H5', 'M13 2.5v3.5M10.5 3.5L13 6l2.5-2.5', 'M13 21.5V18M10.5 20.5L13 18l2.5 2.5'],
  tape: [C(11, 11.5, 8), C(11, 11.5, 3.5), 'M11 19.5h10.5'],
  spray: ['M5 21v-8.5a3.5 3.5 0 0 1 3.5-3.5h2a3.5 3.5 0 0 1 3.5 3.5V21z', 'M7.5 9V5h4v4', 'M15.5 5l5-2M15.5 7h5.5M15.5 9l5 2'],
  tool: ['M17.7 3.5l-3.3 3.2 2.9 2.9 3.2-3.3a5.5 5.5 0 0 1-7.1 7.3l-6.3 6.3a2.1 2.1 0 0 1-3-3l6.3-6.3a5.5 5.5 0 0 1 7.3-7.1z'],
  // A small jar (paste, flux) with its lid and label.
  jar: [R(4.5, 4, 15, 4, 1), 'M6 8v10.5a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8', 'M9.5 14h5'],
  pliers: [C(12, 10.5, 2.5), 'M10 9l.5-6M14 9l-.5-6', 'M10.5 12.5c-3 1.5-4 4.5-4 8.5M13.5 12.5c3 1.5 4 4.5 4 8.5'],
  screwdriver: [R(8.5, 12.5, 7, 9, 2), 'M12 16v2.5', 'M12 12.5V7', 'M10 2.5h4L13 7h-2z'],
  // A ferrite toroid: the ring core alone, no winding.
  'toroid-core': [C(12, 12, 8.5), C(12, 12, 4)],
  'pcb-board': PCB,
  gear: [gear(12, 12, 6.8, 9.2, 8), C(12, 12, 3)],
  // A custom chip (the old app's legacy and VCR parts): a package with the word ASIC.
  asic: [R(5, 5, 14, 14, 1.5), 'M9 2.5V5M12 2.5V5M15 2.5V5M9 19v2.5M12 19v2.5M15 19v2.5M2.5 9H5M2.5 12H5M2.5 15H5M19 9h2.5M19 12h2.5M19 15h2.5', 'text:12,12.2,4.6:ASIC'],
  // Protection devices: a shield with a surge bolt.
  shield: ['M12 2.8l7.5 3v5.7c0 4.6-3.1 8.2-7.5 9.7-4.4-1.5-7.5-5.1-7.5-9.7V5.8z', 'M12.8 7.5l-3 5h3.2l-1.8 4'],
  fuse: ['M2 12h20', R(6, 9, 12, 6, 1)],
  // A resettable PPTC fuse: the fuse with the diagonal of a temperature-dependent part.
  'fuse-ptc': ['M2 12h20', R(6, 9, 12, 6, 1), 'M5 18.5h2.5L16.5 5.5'],
};
