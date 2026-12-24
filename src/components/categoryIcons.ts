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

// Shared building blocks. Parallel strokes stay about 3.5 units apart, so nothing clogs at 18 px.
const resBox = (y: number) => [`M2.5 ${y}h3M18.5 ${y}h3`, R(5.5, y - 3, 13, 6, 1)];
// IEC: the footed slash marks a resistance that depends on a quantity; the letter names it.
const DEPENDENT = [...resBox(10), 'M3.5 18.5h3L17.5 2.5'];
const LETTER_T = 'M16 15.5v4a2 2 0 0 0 2 2h1M14 17.5h5';
const CAP = ['M2.5 12H10', 'M14 12h7.5', 'M10 5.5v13', 'M14 5.5v13'];
const BUMPS = 'a2.5 3.5 0 0 1 5 0a2.5 3.5 0 0 1 5 0a2.5 3.5 0 0 1 5 0';
/** A diode symbol pointing right, its triangle starting at `x`, on the line `y`. */
const diodeAt = (x: number, y: number) => [`M2.5 ${y}H${x}`, `M${x + 8} ${y}H21.5`, `M${x} ${y - 5}v10l8-5z`];
const DIODE = [...diodeAt(8, 12), 'M16 7v10'];
const DIP = [R(6.5, 3, 11, 18, 1.5), 'M10 3a2 2 0 0 0 4 0', 'M3 7.5h3.5M3 12h3.5M3 16.5h3.5M17.5 7.5H21M17.5 12H21M17.5 16.5H21'];
const QFP = [R(5.5, 5.5, 13, 13, 1.5), 'M8.5 2.5v3M12 2.5v3M15.5 2.5v3M8.5 18.5v3M12 18.5v3M15.5 18.5v3M2.5 8.5h3M2.5 12h3M2.5 15.5h3M18.5 8.5h3M18.5 12h3M18.5 15.5h3', DOT(9, 9)];
// Collector and emitter leave the bar at 45 degrees, so the arrowhead falls on the pixel grid.
const NPN = ['M3 12h7', 'M10 6v12', 'M10 10l7-7', 'M10 14l7 7', 'M15.5 15.5v4h-4'];
const SCR = [...DIODE, 'M16 12l3.5 5v4.5'];
const MOS_BODY = ['M2.5 12h5', 'M7.5 6.5v11', 'M11.5 4v3M11.5 10.5v3M11.5 17v3', 'M11.5 5.5H19v-3', 'M11.5 18.5H19v3'];
const THYRISTOR_PAIR = ['M2.5 12H7', 'M17 12h4.5', 'M7 3v18', 'M17 3v18', 'M7 4l10 3.5L7 11', 'M17 13L7 16.5 17 20'];
const crystalAt = (y: number) => [`M2.5 ${y}h4M17.5 ${y}h4`, `M6.5 ${y - 4}v8M17.5 ${y - 4}v8`, R(10, y - 6, 4, 12, 0.5)];
/** A transformer winding with its bumps towards the core, from `top` to `bottom`. */
const winding = (side: 'left' | 'right', turns: number, top: number, bottom: number) => {
  const h = (bottom - top) / turns;
  const [edge, x, sweep] = side === 'left' ? [2.5, 4.5, 1] : [21.5, 19.5, 0];
  return `M${edge} ${top}H${x}${`a${h / 2} ${h / 2} 0 0 ${sweep} 0 ${h}`.repeat(turns)}H${edge}`;
};
const CORE = ['M10.25 4v16', 'M13.75 4v16'];
// The diode of the light emitters, low and left to leave room for what it emits.
const EMITTER = [...diodeAt(5.5, 15), 'M13.5 10v10'];
const LED = [...EMITTER, 'M10.5 7l4-4', 'M11 3h3.5v3.5', 'M17 12.5L21.5 8', 'M18 8h3.5v3.5'];
// A light source driving a contact across an isolation gap.
const LIGHT_INPUT = ['M5.5 3v5M5.5 14v7', 'M2.5 8h6l-3 6z', 'M2.5 14h6', 'M11 9.5l2 2.5-2 2.5'];
const CONTACT = 'M19.5 3v5M19.5 21v-5l-3.5-7.5';
const OPAMP = ['M5.5 3v18L20 12z', 'M2.5 9h3M2.5 15h3', 'M20 12h1.5'];
// A breakout board with its pin row; the module icons draw their function on it.
const MODULE = [R(3, 3.5, 18, 13, 2), 'M7.5 16.5v4M12 16.5v4M16.5 16.5v4'];
// A bare board: two pads and the tracks between them and the edges.
const PCB = [R(3, 4, 18, 16, 2), C(8, 9, 1.5), C(16, 15, 1.5), 'M8 10.5V12l3 3v5', 'M16 13.5V12l-3-3V4'];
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
  resistor: resBox(12),
  potentiometer: [...resBox(15), 'M12 3v9', 'M9 9l3 3 3-3'],
  thermistor: [...DEPENDENT, LETTER_T],
  varistor: [...DEPENDENT, 'M14.5 15.5V19a2.5 2.5 0 0 0 5 0v-3.5'],
  capacitor: CAP,
  inductor: [`M2.5 14h2${BUMPS}h2`],
  transformer: [winding('left', 3, 4, 20), winding('right', 3, 4, 20), ...CORE],
  transistor: NPN,
  thyristor: SCR,
  diode: DIODE,
  led: LED,
  ic: DIP,
  microcontroller: QFP,
  sensor: [C(12, 12, 2), ...SENSOR_WAVES],
  // Coil (with its diagonal), the dashed mechanical link and the switch blade it moves.
  relay: [R(2.5, 8, 8, 8, 1), 'M2.5 16l8-8', 'M6.5 3v5M6.5 16v5', 'M13 12h1.5', CONTACT],
  connector: [R(11, 3, 8, 18, 1.5), 'M5 7h6M5 12h6M5 17h6', DOT(15, 7), DOT(15, 12), DOT(15, 17)],
  crystal: crystalAt(12),
  switch: [C(6.5, 15, 1.5), C(17.5, 15, 1.5), 'M2.5 15H5M19 15h2.5', 'M7.8 14.2L17 8'],
  module: [...MODULE, R(9, 7, 6, 6, 0.8)],
  mechanical: ['M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z', C(12, 12, 3.2)],
  // A tube of paste: nozzle, body, crimped end.
  consumables: ['M5.5 21h13', 'M6.5 21l1-10.5 3-3h3l3 3 1 10.5', 'M10.5 7.5l.5-5h2l.5 5', 'M10 15h4'],
  uncategorized: [R(4, 4, 16, 16, 3), 'M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.5v.7', DOT(12, 17)],
  custom: ['M12 3.5l4 7H8z', R(3.5, 14, 6.5, 6.5, 1), C(17.25, 17.25, 3.25)],

  // ---- Resistors ----
  'resistor-axial': ['M2 12h3M19 12h3', R(5, 8, 14, 8, 2.5), 'M8.5 8v8M12 8v8M15.5 8v8'],
  'resistor-wirewound': ['M2 12h3M19 12h3', R(5, 8, 14, 8, 1), 'M7.5 16l2-8M11 16l2-8M14.5 16l2-8'],
  'chip-smd': [R(3, 7, 18, 10, 1), 'M7.5 7v10M16.5 7v10'],
  'resistor-power': ['M2 12h2.5M19.5 12H22', R(4.5, 5.5, 15, 13, 1), 'M8 9l2 6 2-5 2 5 2-6'],
  'resistor-precision': [...resBox(17), 'M12 2.5V7M9.75 4.75h4.5', 'M9.75 10.25h4.5'],
  'resistor-network': [R(3, 7, 18, 7, 1), 'M6 14v4M10 14v4M14 14v4M18 14v4', DOT(5.5, 10.5)],
  shunt: [...resBox(15), 'M8.5 12V6.5h-6M15.5 12V6.5h6'],

  // ---- Potentiometers ----
  trimpot: [R(4.5, 2.5, 15, 15, 1.5), C(12, 10, 4.5), 'M10.5 11.5l3-3', 'M8 17.5v4M12 17.5v4M16 17.5v4'],
  'trimpot-multiturn': [R(2.5, 4, 19, 13, 1.5), C(8.5, 10.5, 3.5), 'M7.5 11.5l2-2', 'M7 17v4M12 17v4M17 17v4'],
  knob: [C(12, 12.5, 5), 'M12 12.5L15.5 9', 'M5.6 18.9a9 9 0 1 1 12.8 0'],
  'knob-linear': ['M3.5 3v17.5H21', 'M7 17L18.5 5.5'],
  'knob-log': ['M3.5 3v17.5H21', 'M7 17c6.5-.5 11-4 11.5-13'],
  slider: ['M8.5 8H4a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h4.5', 'M15.5 8H20a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-4.5', R(8.5, 4.5, 7, 15, 1), 'M12 9v6'],

  // ---- Thermistors and varistors ----
  'thermistor-ntc': [...DEPENDENT, 'M14.5 18.5h5'],
  'thermistor-ptc': [...DEPENDENT, 'M14.5 18.5h5M17 16v5'],
  'varistor-disc': [C(12, 9, 6.5), 'M8 14.1v7.4M16 14.1v7.4', 'M9.5 6.5L12 12l2.5-5.5'],

  // ---- Capacitors ----
  'capacitor-polarized': ['M2.5 12H10', 'M14.2 12h7.3', 'M10 5.5v13', 'M17 5.5a9 9 0 0 0 0 13', 'M3 6h4M5 4v4'],
  'capacitor-disc': [R(4.5, 3, 15, 10.5, 5.25), 'M8.5 13.5V16L7 18v3.5M15.5 13.5V16l1.5 2v3.5'],
  'capacitor-tantalum': ['M12 2.5C8.5 6.5 6 9.5 6 12.5a6 6 0 0 0 12 0c0-3-2.5-6-6-10z', 'M9.5 18v3.5M14.5 18v3.5', 'M9.75 12.5h4.5M12 10.25v4.5'],
  'capacitor-film': [R(3.5, 4, 17, 13, 1), 'M7.5 17v4.5M16.5 17v4.5', 'M7 10.5h3.2M13.8 10.5H17', 'M10.2 7.5v6M13.8 7.5v6'],
  'capacitor-can': [R(6, 2.5, 12, 15, 1.5), 'M6 6.5h12', 'M9.5 17.5v4M14.5 17.5v4'],
  'capacitor-super': ['M2.5 12H6M18 12h3.5', R(6, 5.5, 4, 13, 0.5), R(14, 5.5, 4, 13, 0.5)],
  'chip-mlcc': [R(2.5, 5.5, 19, 13, 1), 'M2.5 12h7.7M13.8 12h7.7', 'M10.2 9v6M13.8 9v6'],
  'capacitor-variable': ['M2.5 12H10M14 12h7.5', 'M10 7v10M14 7v10', 'M4.5 19.5l15-15', 'M15.5 4.5h4v4'],

  // ---- Inductors ----
  'inductor-core': [`M2.5 17h2${BUMPS}h2`, 'M4.5 8.5h15'],
  toroid: [C(14, 12, 7.5), C(14, 12, 3), 'M11.9 9.9L8.5 6.5h-6M11.9 14.1l-3.4 3.4h-6'],
  choke: [`M2.5 8.5h2${BUMPS}h2`, 'M2.5 15.5h2a2.5 3.5 0 0 0 5 0a2.5 3.5 0 0 0 5 0a2.5 3.5 0 0 0 5 0h2', 'M4.5 12h15'],
  'inductor-power': ['M4 4h16M4 20h16', 'M7 4v16M17 4v16', 'M7 9l10-2M7 13l10-2M7 17l10-2'],
  'inductor-smd': [R(2.5, 5.5, 19, 13, 1), 'M2.5 14H6a2 3.5 0 0 1 4 0a2 3.5 0 0 1 4 0a2 3.5 0 0 1 4 0h3.5'],
  'ferrite-bead': ['M2.5 12h5', 'M19.5 12h2', 'M7.5 7h9.5c1.4 0 2.5 2.2 2.5 5s-1.1 5-2.5 5H7.5', 'M7.5 7C6.1 7 5 9.2 5 12s1.1 5 2.5 5 2.5-2.2 2.5-5-1.1-5-2.5-5z'],

  // ---- Transformers ----
  'transformer-up': [winding('left', 2, 8, 16), winding('right', 4, 4, 20), ...CORE],
  'transformer-down': [winding('left', 4, 4, 20), winding('right', 2, 8, 16), ...CORE],
  'transformer-isolation': [winding('left', 3, 4, 20), winding('right', 3, 4, 20), 'M12 3v3.5M12 10.25v3.5M12 17.5V21'],
  'transformer-audio': [winding('left', 3, 4, 20), 'M10.25 4v16', 'M13.5 9.5H16l5-4v13l-5-4h-2.5z'],
  'toroid-transformer': [winding('left', 4, 4, 20), winding('right', 4, 4, 20), C(12, 12, 3.25)],
  'transformer-pulse': [winding('left', 2, 10, 20), winding('right', 2, 10, 20), 'M10.25 10v10M13.75 10v10', 'M6 6.5h3.5V3h5v3.5H18'],

  // ---- Transistors ----
  'bjt-npn': NPN,
  'bjt-pnp': ['M3 12h7', 'M10 6v12', 'M10 10l7-7', 'M10 14l7 7', 'M12.5 3.5v4h4'],
  'mosfet-n': [...MOS_BODY, 'M11.5 12H19v6.5', 'M15.5 9l-3 3 3 3'],
  'mosfet-p': [...MOS_BODY, 'M11.5 12H19V5.5', 'M14.5 9l3 3-3 3'],
  igbt: ['M2.5 12H7', 'M7 7v10', 'M10.5 5.5v13', 'M10.5 10l7-7', 'M10.5 14l7 7', 'M16 15.5v4h-4'],
  jfet: ['M3 12h8', 'M11 5v14', 'M11 8h7V3', 'M11 16h7v5', 'M7 9l3 3-3 3'],
  darlington: ['M2.5 9H6', 'M6 5.5v7', 'M6 7.5L10.5 3h8', 'M6 10.5l4.5 4.5H13', 'M13 11.5v7', 'M13 13.5L18.5 8V3', 'M13 16.5l5 5', 'M17.5 17.5V21H14'],
  'darlington-pnp': ['M2.5 15H6', 'M6 11.5v7', 'M6 16.5l4.5 4.5h8', 'M6 13.5L10.5 9H13', 'M13 5.5v7', 'M13 10.5l5.5 5.5v5', 'M13 7.5l5-5', 'M15 2.5v3h3'],

  // ---- Thyristors ----
  scr: SCR,
  triac: [...THYRISTOR_PAIR, 'M7 16.5L3 20.5'],
  diac: THYRISTOR_PAIR,

  // ---- Diodes ----
  'diode-schottky': [...diodeAt(8, 12), 'M19 7.5v-2h-3v13h-3v-2'],
  'diode-zener': [...diodeAt(8, 12), 'M13 4.5L16 7v10l3 2.5'],
  'diode-tvs': ['M2.5 12h2M19.5 12h2', 'M4.5 7v10l7.5-5z', 'M19.5 7v10L12 12z', 'M9.5 4.5L12 6.5v11l2.5 2'],
  'diode-fast': [...diodeAt(8, 15.5), 'M16 10.5v10', 'M8 2.5l3.5 2.75L8 8M13 2.5l3.5 2.75L13 8'],
  bridge: ['M12 2.5l9.5 9.5-9.5 9.5L2.5 12z', 'M9.5 8.5v7l5-3.5z', 'M14.5 8.5v7'],
  'diode-varactor': ['M2.5 12H6M17.5 12h4', 'M6 7v10l8-5z', 'M14 7v10M17.5 7v10'],

  // ---- LEDs ----
  'led-power': [...diodeAt(5.5, 12.5), 'M13.5 7.5v10', 'M11 5.5L14 2.5M11 2.5h3v3', 'M17 10l4.5-4.5', 'M18 5.5h3.5V9', 'M3 21h18'],
  'led-rgb': [C(12, 8.5, 5.5), C(8.5, 14.5, 5.5), C(15.5, 14.5, 5.5)],
  'led-addressable': ['M7.5 4h11A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-11z', C(12, 12, 4), 'M2 9.5h2M2 15h2M20 9.5h2M20 15h2'],
  'led-ir': [...EMITTER, 'M13.5 2.5V8', 'M17 8V2.5h2a1.75 1.75 0 0 1 0 3.5h-2M19 6l2 2'],
  'led-uv': [...EMITTER, 'M10.5 2.5v3.25a2.25 2.25 0 0 0 4.5 0V2.5', 'M17.5 2.5l2 5.5 2-5.5'],
  laser: [...EMITTER, 'M12.5 9.5l7-7', 'M15.5 2.5h4v4'],
  'led-segment': [R(4.5, 2.5, 15, 19, 1.5), R(8.5, 6.5, 7, 11), 'M8.5 12h7'],
  photo: [...diodeAt(10.5, 15), 'M18.5 10v10', 'M9 3l4 4', 'M9.5 7H13V3.5', 'M3 7.5l4 4', 'M3.5 11.5H7V8'],

  // ---- ICs ----
  opamp: [...OPAMP, 'M8.5 9h3', 'M8.25 15h3.5M10 13.25v3.5'],
  comparator: [...OPAMP, 'M8.5 14.5H11v-5h2.5'],
  timer: [C(12, 13.5, 8), 'M9.5 2.5h5M12 2.5v3', 'M12 9v4.5'],
  regulator: ['M7 9V4a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v5', DOT(12, 6), R(5, 9, 14, 7, 1), 'M8.5 16v5.5M12 16v5.5M15.5 16v5.5'],
  'regulator-switching': [R(3, 3, 18, 18, 1.5), 'M3.5 20.5l17-17', 'M6 6.75h4.5M6 10h4.5', 'M13.5 14H18M13.5 17.25H18'],
  reference: [...diodeAt(8, 12), 'M13 4.5L16 7v10l3 2.5', 'M11.5 15v6.5'],
  'gate-driver': ['M2.5 7v10l7-5z', 'M9.5 12H14M14 7v10', 'M17.5 5.5v13', 'M17.5 8h4V3M17.5 16h4v5'],
  motor: [C(12, 12, 9), 'M8 16V8l4 5 4-5v8'],
  pwm: ['M2.5 17.5H5v-11h3.5v11H13v-11h5.5v11h3'],
  optocoupler: [...LIGHT_INPUT, 'M15.5 7.5v9', 'M15.5 10L21 4.5V3', 'M15.5 14l5.5 5.5V21', 'M20 15v3.5h-3.5'],
  'logic-gate': ['M6 5h5.5a7 7 0 0 1 0 14H6z', 'M2.5 8.5H6M2.5 15.5H6', 'M18.5 12h3'],
  'shift-register': [R(2.5, 11.5, 19, 9, 1), 'M8.75 11.5v9M15.25 11.5v9', 'M4 5.5h16', 'M17 2.5l3 3-3 3'],
  mux: ['M6.5 3l11 4.5v9L6.5 21z', 'M2.5 7h4M2.5 12h4M2.5 17h4', 'M17.5 12h4', 'M12 18.8v2.7'],
  'led-driver': [R(2.5, 9, 6, 12, 1), 'M8.5 15H12M18 15h3.5', 'M12 10.5v9l6-4.5z', 'M18 10.5v9', 'M15.5 8L20 3.5', 'M16.5 3.5H20V7'],
  serial: ['M3 7h18', 'M17.5 3.5L21 7l-3.5 3.5', 'M21 17H3', 'M6.5 13.5L3 17l3.5 3.5'],
  bus: ['M2.5 12h19', R(3.5, 3, 5.5, 5, 0.5), R(15, 3, 5.5, 5, 0.5), R(9.25, 16, 5.5, 5, 0.5), 'M6.25 8v4M17.75 8v4M12 12v4'],
  wireless: [R(5, 3, 14, 18, 1.5), 'M2 8h3M2 12h3M2 16h3M19 8h3M19 12h3M19 16h3', 'M8 10.5a5.65 5.65 0 0 1 8 0', 'M10 13.5a2.8 2.8 0 0 1 4 0', DOT(12, 16.5)],
  antenna: ['M12 10.5v11', 'M8.5 21.5h7', C(12, 9, 1.5), 'M8.5 5.5a5 5 0 0 0 0 7', 'M15.5 5.5a5 5 0 0 1 0 7', 'M6 3a8.5 8.5 0 0 0 0 12', 'M18 3a8.5 8.5 0 0 1 0 12'],
  speaker: ['M4 9h4l5-4v14l-5-4H4z', 'M16 9a4 4 0 0 1 0 6', 'M18.5 6.5a7.5 7.5 0 0 1 0 11'],
  adc: ['M2.5 12c1.3-6.5 2.7-6.5 4 0s2.7 6.5 4 0', 'M13 17.5h2.75V12h2.75V6.5h3'],
  dac: ['M2.5 17.5h3V12h2.75V6.5H11', 'M13.5 12c1.3-6.5 2.7-6.5 4 0s2.7 6.5 4 0'],
  memory: [R(3, 6, 18, 12, 1), 'M9 6v12M15 6v12M3 12h18', 'M6 2.5V6M12 2.5V6M18 2.5V6M6 18v3.5M12 18v3.5M18 18v3.5'],
  clock: [C(12, 12, 8.5), 'M12 7v5l3.5 2'],
  'battery-charger': [R(3, 7, 16, 10, 1.5), 'M19 10.5h2v3h-2', 'M11.5 8.5L9 12.5h3.5L10 15.5'],
  'current-sense': ['M2 12h3M19 12h3', C(12, 12, 7), 'M9 15.5l3-7.5 3 7.5M10 13.2h4'],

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
  'relay-dpdt': [R(2.5, 8, 6.5, 8, 1), 'M5.75 3v5M5.75 16v5', 'M10 6h2.5l5.5-3h3.5', 'M18 9h3.5', 'M10 18h2.5l5.5-3h3.5', 'M18 21h3.5'],
  'relay-spdt': [R(2.5, 8, 8, 8, 1), 'M2.5 16l8-8', 'M6.5 3v5M6.5 16v5', 'M13 12h1.5', 'M18.5 21v-5l-3-8V3', 'M21.5 3v5'],
  'relay-ssr': [...LIGHT_INPUT, CONTACT],
  reed: [R(4, 6.5, 16, 11, 5.5), 'M2 10.25h12.5', 'M22 13.75H9.5'],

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
  idc: ['M9.5 18.5H4A1.5 1.5 0 0 1 2.5 17V7A1.5 1.5 0 0 1 4 5.5h16A1.5 1.5 0 0 1 21.5 7v10a1.5 1.5 0 0 1-1.5 1.5h-5.5', DOT(6.5, 10), DOT(10.25, 10), DOT(13.75, 10), DOT(17.5, 10), DOT(6.5, 14), DOT(10.25, 14), DOT(13.75, 14), DOT(17.5, 14)],

  // ---- Crystals ----
  oscillator: [R(3, 5, 18, 14, 1.5), 'M6.5 12c1.8-5.5 3.7-5.5 5.5 0s3.7 5.5 5.5 0'],
  tcxo: [...crystalAt(8.5), LETTER_T],
  resonator: [...crystalAt(9), 'M12 15v6.5'],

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
  display: [R(2.5, 7, 19, 13, 2), R(6, 10.5, 12, 6, 0.5), 'M7.5 7V3.5M12 7V3.5M16.5 7V3.5'],
  'module-rf': [...MODULE, DOT(12, 13), 'M9.75 10.25a3.2 3.2 0 0 1 4.5 0', 'M7.5 8a6.4 6.4 0 0 1 9 0'],
  devboard: [R(5, 5.5, 16, 13, 2), 'M5 9.5H2.5v5H5', R(10.5, 9.5, 5, 5, 0.5), 'M9 5.5V3M13 5.5V3M17 5.5V3M9 18.5V21M13 18.5V21M17 18.5V21'],
  programmer: ['M8.5 8V3h7v5', R(5, 8, 14, 13, 2), 'M8.5 12l2.5 2.5L8.5 17', 'M13 17h2.5'],
  meter: [R(3, 5, 18, 14, 2), 'M6 15a6 6 0 0 1 12 0', 'M12 15l3-4'],

  // ---- Mechanical ----
  heatsink: [R(3, 16, 18, 4, 0.5), 'M4 16V4M8 16V4M12 16V4M16 16V4M20 16V4'],
  standoff: ['M10 8V2.5h4V8', R(7, 8, 10, 13.5, 1), 'M10.25 8v13.5M13.75 8v13.5'],
  screw: ['M6 8a6 5 0 0 1 12 0z', 'M9 8v9.5l3 3.5 3-3.5V8', 'M9 13l6-2M9 17l6-2'],
  fan: [R(3, 3, 18, 18, 2.5), C(12, 12, 2), 'M12 10c-1-3 0-5 3-5', 'M14 12c3-1 5 0 5 3', 'M12 14c1 3 0 5-3 5', 'M10 12c-3 1-5 0-5-3'],
  cable: [R(2.5, 8, 9.5, 8, 1.5), 'M12 12h9.5', 'M12 10c3 0 3-4.5 6-4.5h3.5', 'M12 14c3 0 3 4.5 6 4.5h3.5'],
  pcb: PCB,
  enclosure: [R(5, 4, 14, 16, 2), DOT(8.5, 7.5), DOT(15.5, 7.5), DOT(8.5, 16.5), DOT(15.5, 16.5), 'M5 10H2.5v4H5M19 10h2.5v4H19'],
  'battery-holder': [R(2.5, 5, 19, 14, 2), R(6, 8.5, 9.5, 7, 1), 'M18 11v2'],

  // ---- Consumables ----
  // A spool of solder wire seen from the side, with the free end hanging down.
  solder: ['M4.5 4v16M16.5 4v16', 'M4.5 7h12M4.5 17h12', 'M8 17L9.5 7M12 17l1.5-10', 'M16.5 7h1a3 3 0 0 1 3 3v10'],
  flux: ['M9.5 2.5h5V6h-5z', 'M9.5 6L6.5 9.5V20a1.5 1.5 0 0 0 1.5 1.5h8a1.5 1.5 0 0 0 1.5-1.5V9.5L14.5 6', 'M12 11c1.6 2 2.5 3.2 2.5 4.5a2.5 2.5 0 0 1-5 0c0-1.3.9-2.5 2.5-4.5z'],
  'heat-shrink': ['M4.5 9.5a2 2.5 0 1 0 0 5a2 2.5 0 1 0 0-5z', 'M4.5 9.5h15a2 2.5 0 0 1 0 5h-15', 'M12 2.5V7M9 4l3 3 3-3', 'M12 21.5V17M9 20l3-3 3 3'],
  tape: [C(11, 11.5, 8), C(11, 11.5, 3.5), 'M11 19.5h10.5'],
  spray: ['M5 21v-8.5a3.5 3.5 0 0 1 3.5-3.5h2a3.5 3.5 0 0 1 3.5 3.5V21z', 'M7.5 9V5h4v4', 'M15.5 5l5-2M15.5 7h5.5M15.5 9l5 2'],
  tool: ['M17.7 3.5l-3.3 3.2 2.9 2.9 3.2-3.3a5.5 5.5 0 0 1-7.1 7.3l-6.3 6.3a2.1 2.1 0 0 1-3-3l6.3-6.3a5.5 5.5 0 0 1 7.3-7.1z'],
  // A small jar (paste, flux) with its lid and label.
  jar: [R(6.5, 3, 11, 3.5, 1), 'M7.5 6.5C5.5 7 4.5 8.5 4.5 10.5v8a2.5 2.5 0 0 0 2.5 2.5h10a2.5 2.5 0 0 0 2.5-2.5v-8c0-2-1-3.5-3-4', 'M4.5 11.5h15M4.5 16.5h15'],
  pliers: ['M8.5 8.5v-3l2-3M15.5 8.5v-3l-2-3', 'M8.5 8.5l7 4.5c2.5 2 2.5 5 1.5 8.5', 'M15.5 8.5l-7 4.5c-2.5 2-2.5 5-1.5 8.5'],
  screwdriver: [R(7.5, 11.5, 9, 10, 2.5), 'M12 15v3', 'M12 11.5v-5', 'M9.5 2.5h5l-1 4h-3z'],
  // A ferrite toroid: the ring core alone, no winding.
  'toroid-core': [C(12, 12, 8.5), C(12, 12, 4)],
  'pcb-board': PCB,
  gear: [gear(12, 12, 6.8, 9.2, 8), C(12, 12, 3)],
  // A custom chip (the old app's legacy and VCR parts): a package with the word ASIC.
  asic: [R(2, 6.5, 20, 11, 1.5), 'M6.5 3v3.5M12 3v3.5M17.5 3v3.5M6.5 17.5V21M12 17.5V21M17.5 17.5V21', 'text:12,12.3,7:ASIC'],
  // Protection devices: a shield with a surge bolt.
  shield: ['M12 2.5l8 3v6c0 4.8-3.3 8.4-8 10-4.7-1.6-8-5.2-8-10v-6z', 'M13 7.5L9.5 12.5h5L11 17'],
  fuse: ['M2.5 12h19', R(5.5, 8, 13, 8, 1)],
  // A resettable PPTC fuse: the fuse with the diagonal of a temperature-dependent part.
  'fuse-ptc': ['M2.5 11.5h19', R(5.5, 7.5, 13, 8, 1), 'M4 20.5h3L17.5 3'],
};
