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
const BOARD = R(3, 5, 18, 14, 2);
const BOARD_HOLES = [DOT(5.8, 7.8), DOT(18.2, 7.8), DOT(5.8, 16.2), DOT(18.2, 16.2)];
const crystalAt = (y: number) => [`M2.5 ${y}h4M17.5 ${y}h4`, `M6.5 ${y - 4}v8M17.5 ${y - 4}v8`, R(10, y - 6, 4, 12, 0.5)];
const HEADER = [R(4, 9, 16, 6, 1), DOT(7, 12), DOT(10, 12), DOT(14, 12), DOT(17, 12)];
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
const SENSOR_WAVES = ['M7.8 7.8a6 6 0 0 0 0 8.4', 'M16.2 7.8a6 6 0 0 1 0 8.4', 'M5 5a10 10 0 0 0 0 14', 'M19 5a10 10 0 0 1 0 14'];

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
  sensor: [C(12, 12, 2.5), ...SENSOR_WAVES],
  // Coil (with its diagonal), the dashed mechanical link and the switch blade it moves.
  relay: [R(2.5, 8, 8, 8, 1), 'M2.5 16l8-8', 'M6.5 3v5M6.5 16v5', 'M13 12h1.5', CONTACT],
  connector: [R(8, 3, 8, 18, 1.5), 'M3 7h5M3 12h5M3 17h5', DOT(12, 7), DOT(12, 12), DOT(12, 17)],
  crystal: crystalAt(12),
  switch: ['M2 15h5', 'M17 15h5', DOT(7, 15), DOT(17, 15), 'M7 15l9-6'],
  module: [BOARD, ...BOARD_HOLES, R(9, 9, 6, 6, 1)],
  mechanical: ['M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z', C(12, 12, 3.2)],
  // A pen-style soldering iron: handle, grip rings, metal shaft and tip.
  // A pen soldering iron held at an angle: handle with a grip ring, shaft, tip and cable.
  consumables: ['M6.6 20.6l5.5-5.5a2.2 2.2 0 0 0-3.1-3.1l-5.5 5.5a2.2 2.2 0 0 0 3.1 3.1z', 'M6.2 15.2l2.6 2.6', 'M11.6 12.4L18 6', 'M17.1 5.1l4.1-2.3-2.3 4.1z', 'M3.4 20.6L2 22'],
  uncategorized: [R(4, 4, 16, 16, 3), 'M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.5v.7', DOT(12, 17)],
  custom: ['M3.5 12.5V4.5a1 1 0 0 1 1-1h8l8 8-9 9z', DOT(8, 8)],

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
  'trimpot-multiturn': [R(2.5, 8, 19, 9, 1), 'M5 8V4.5h4.5V8', 'M7 17v4M12 17v4M17 17v4'],
  knob: [C(12, 12.5, 5), 'M12 12.5L15.5 9', 'M5.6 18.9a9 9 0 1 1 12.8 0'],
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
  'toroid-transformer': [winding('left', 3, 4, 20), winding('right', 3, 4, 20), C(12, 12, 2.5)],
  'transformer-pulse': [winding('left', 2, 10, 20), winding('right', 2, 10, 20), 'M10.25 10v10M13.75 10v10', 'M6 6.5h3.5V3h5v3.5H18'],

  // ---- Transistors ----
  'bjt-npn': NPN,
  'bjt-pnp': ['M3 12h7', 'M10 6v12', 'M10 10l7-7', 'M10 14l7 7', 'M12.5 3.5v4h4'],
  'mosfet-n': [...MOS_BODY, 'M11.5 12H19v6.5', 'M15.5 9l-3 3 3 3'],
  'mosfet-p': [...MOS_BODY, 'M11.5 12H19V5.5', 'M14.5 9l3 3-3 3'],
  igbt: ['M2.5 12H7', 'M7 7v10', 'M10.5 5.5v13', 'M10.5 10l7-7', 'M10.5 14l7 7', 'M16 15.5v4h-4'],
  jfet: ['M3 12h8', 'M11 5v14', 'M11 8h7V3', 'M11 16h7v5', 'M7 9l3 3-3 3'],
  darlington: ['M2.5 9H6', 'M6 5.5v7', 'M6 7.5L10.5 3h8', 'M6 10.5l4.5 4.5H13', 'M13 11.5v7', 'M13 13.5L18.5 8V3', 'M13 16.5l5 5', 'M17.5 17.5V21H14'],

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
  thermometer: ['M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0z', 'M12 9v7', 'M16 6h2M16 9h2M16 12h2'],
  humidity: ['M12 3.5c3.5 4.5 6 7.5 6 10.5a6 6 0 0 1-12 0c0-3 2.5-6 6-10.5z', 'M9.5 14.5a2.5 2.5 0 0 0 2.5 2.5'],
  gauge: ['M4 16a8 8 0 1 1 16 0', 'M12 16l4-5', 'M6.5 16h11'],
  magnet: ['M6 4v8a6 6 0 0 0 12 0V4', 'M6 4h4v8a2 2 0 0 0 4 0V4h4', 'M6 8h4M14 8h4'],
  axes: ['M5 19V5', 'M5 19h14', 'M5 19l9-7', 'M3.5 6.5L5 5l1.5 1.5', 'M17.5 17.5L19 19l-1.5 1.5'],
  rotation: [C(12, 12, 3), 'M19 12a7 7 0 1 1-2-4.9', 'M19 4v4h-4'],
  imu: [R(4, 4, 16, 16, 2), 'M8 16V8', 'M8 16h8', 'M8 16l5.5-4', C(15, 9, 1.5)],
  proximity: [R(3, 8, 5, 8, 1), 'M10.5 9a4 4 0 0 1 0 6', 'M13.5 7a7 7 0 0 1 0 10', 'M18 4v16'],
  distance: ['M4 6v12', 'M20 6v12', 'M4 12h16', 'M7 9.5L4.5 12 7 14.5', 'M17 9.5l2.5 2.5-2.5 2.5'],
  ultrasonic: [C(7.5, 12, 4), C(16.5, 12, 4), C(7.5, 12, 1.5), C(16.5, 12, 1.5), 'M3 18h18'],
  motion: [C(12, 5, 2), 'M12 7v6l-3 6', 'M12 13l3 6', 'M8 10h8', 'M19 7a4 4 0 0 1 0 6M5 7a4 4 0 0 0 0 6'],
  light: [C(12, 12, 4), 'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4'],
  gas: ['M7 18a4 4 0 0 1-.5-8 5.5 5.5 0 0 1 10.6 1.4A3.3 3.3 0 0 1 17 18z', 'M9 21h.01M13 21h.01M17 21h.01'],
  force: ['M12 3v9', 'M9 9l3 3 3-3', 'M4 15h16', 'M4 18h16', 'M7 15v3M17 15v3'],

  // ---- Relays ----
  'relay-dpdt': [R(2.5, 8, 6.5, 8, 1), 'M5.75 3v5M5.75 16v5', 'M10 6h2.5l5.5-3h3.5', 'M18 9h3.5', 'M10 18h2.5l5.5-3h3.5', 'M18 21h3.5'],
  'relay-ssr': [...LIGHT_INPUT, CONTACT],
  reed: [R(4, 6.5, 16, 11, 5.5), 'M2 10.25h12.5', 'M22 13.75H9.5'],

  // ---- Connectors ----
  header: HEADER.concat(['M7 9V5M10 9V5M14 9V5M17 9V5']),
  'header-female': [R(4, 8, 16, 8, 1), R(6, 10.5, 2, 3, 0.5), R(9, 10.5, 2, 3, 0.5), R(13, 10.5, 2, 3, 0.5), R(16, 10.5, 2, 3, 0.5)],
  terminal: [R(3, 7, 18, 12, 1.5), C(8, 12, 2), C(16, 12, 2), 'M7 12h2M15 12h2', 'M3 16h18'],
  'ic-socket': [R(6, 3, 12, 18, 1.5), 'M10.5 3a1.5 1.5 0 0 0 3 0', R(8.5, 7, 7, 10, 0.8)],
  housing: [R(4, 6, 16, 12, 2), R(7, 9, 3, 4, 0.6), R(14, 9, 3, 4, 0.6), 'M8 18v2M16 18v2'],
  usb: ['M12 2.5v15', C(12, 19.5, 2), 'M12 7l-4 3v3', 'M12 10l4-3V5', R(14.8, 3, 2.4, 2.4, 0.3), C(8, 14, 1.2)],
  rj45: [R(4, 5, 16, 14, 1.5), 'M8 19v-5h8v5', 'M9 8v3M11 8v3M13 8v3M15 8v3'],
  dsub: ['M3 7h18l-2.5 10h-13z', DOT(7, 10), DOT(10, 10), DOT(14, 10), DOT(17, 10), DOT(8.5, 14), DOT(12, 14), DOT(15.5, 14)],
  'dc-jack': [R(4, 6, 12, 12, 1.5), C(10, 12, 3), DOT(10, 12), 'M16 9h4M16 15h4'],
  bullet: [R(3, 7, 7, 10, 2), R(14, 7, 7, 10, 2), 'M6.5 10v4M17.5 10v4', 'M10 12h4'],
  coax: [C(12, 12, 8), C(12, 12, 4), DOT(12, 12)],
  idc: [R(3, 7, 18, 10, 1.5), 'M6 10h12M6 14h12', 'M9 17v4M12 17v4M15 17v4'],

  // ---- Crystals ----
  oscillator: [R(3, 5, 18, 14, 1.5), 'M6.5 12c1.8-5.5 3.7-5.5 5.5 0s3.7 5.5 5.5 0'],
  tcxo: [...crystalAt(8.5), LETTER_T],
  resonator: [...crystalAt(9), 'M12 15v6.5'],

  // ---- Switches ----
  tactile: [R(4, 6, 16, 12, 2), C(12, 12, 3.5), 'M2 9h2M2 15h2M20 9h2M20 15h2'],
  'slide-switch': [R(3, 8, 18, 8, 1.5), R(6, 10, 5, 4, 0.8), 'M7 16v3M12 16v3M17 16v3'],
  toggle: [R(4, 13, 16, 7, 1.5), 'M12 13L16 4', C(16.5, 3.8, 1.4)],
  'rotary-switch': [C(12, 12, 7), C(12, 12, 2.5), 'M12 9.5V5', 'M12 2.5v1M21.5 12h-1M2.5 12h1M18.7 5.3l-.7.7M5.3 5.3l.7.7'],
  dip: [R(3, 6, 18, 12, 1.5), R(5.5, 8.5, 2.5, 7, 0.5), R(10.75, 8.5, 2.5, 7, 0.5), R(16, 8.5, 2.5, 7, 0.5), 'M5.5 9.5h2.5M10.75 14.5h2.5M16 9.5h2.5'],
  rocker: [R(4, 6, 16, 12, 2), 'M7 15l10-4.5', 'M12 6v1.5'],
  limit: [R(3, 11, 14, 9, 1.5), 'M13 11L19 5', C(20, 4, 1.4), 'M6 20v2M14 20v2'],

  // ---- Modules ----
  'module-power': [BOARD, ...BOARD_HOLES, 'M13 8l-3 4.5h4l-3 4'],
  'module-sensor': [BOARD, ...BOARD_HOLES, C(12, 12, 2), 'M9 9a4.2 4.2 0 0 0 0 6M15 9a4.2 4.2 0 0 1 0 6'],
  display: [R(3, 5, 18, 12, 2), R(6, 8, 12, 6, 0.5), 'M8 21h8', 'M12 17v4'],
  'module-rf': [BOARD, ...BOARD_HOLES, 'M12 15V9', 'M9.5 10a3.5 3.5 0 0 1 5 0'],
  devboard: [BOARD, ...BOARD_HOLES, R(9, 9, 6, 6, 0.8), 'M3 10h-1v4h1'],
  programmer: [R(6, 3, 12, 13, 2), 'M10 16v5h4v-5', 'M9 7h6', 'M9 10h4'],
  meter: [R(3, 5, 18, 14, 2), 'M6 15a6 6 0 0 1 12 0', 'M12 15l3-4'],

  // ---- Mechanical ----
  heatsink: ['M3 20h18', 'M5 20V8M9 20V5M13 20V5M17 20V8M21 20V10', 'M3 20V10'],
  standoff: ['M8 3h8l2 3v12l-2 3H8l-2-3V6z', 'M6 8h12M6 16h12'],
  screw: [C(12, 5.5, 3), 'M10.5 5.5h3', 'M10 8.5v11l2 2 2-2v-11', 'M10 11l4 1.5M10 14l4 1.5M10 17l4 1.5'],
  fan: [R(3, 3, 18, 18, 2.5), C(12, 12, 2), 'M12 10c-1-3 0-5 3-5', 'M14 12c3-1 5 0 5 3', 'M12 14c1 3 0 5-3 5', 'M10 12c-3 1-5 0-5-3'],
  cable: ['M3 19c4 0 4-5 8-5s4-5 8-5', 'M19 9V5', 'M17 5h4', 'M3 19v2'],
  pcb: [R(3, 5, 18, 14, 2), ...BOARD_HOLES, 'text:12,12.3,6.4:PCB'],
  enclosure: ['M3 8l9-4 9 4v9l-9 4-9-4z', 'M3 8l9 4 9-4', 'M12 12v9'],
  'battery-holder': [R(3, 7, 16, 10, 1.5), 'M19 10.5h2v3h-2', 'M7 12h3M8.5 10.5v3', 'M13 12h3'],

  // ---- Consumables ----
  // A spool of solder wire seen from the side, with the free end hanging down.
  solder: ['M7 4.5a2.5 7.5 0 1 0 0 15a2.5 7.5 0 1 0 0-15z', 'M15 4.5a2.5 7.5 0 0 1 0 15', 'M7 4.5h8M7 19.5h8', 'M7 10.2a.8 1.8 0 1 0 0 3.6a.8 1.8 0 1 0 0-3.6z', 'M17.3 9.5c2.2 0 3.2 1.2 3.2 3.2V21'],
  flux: ['M9 3h6v3H9z', 'M8 6h8l1 3v10.5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 19.5V9z', 'M7 13h10'],
  'heat-shrink': [R(3, 8, 18, 8, 4), 'M7 8v8M17 8v8', 'M10 12h4'],
  tape: [C(12, 12, 8), C(12, 12, 3.5), 'M20 12h2v8h-8'],
  spray: ['M8 9h8v11.5a.5.5 0 0 1-.5.5h-7a.5.5 0 0 1-.5-.5z', 'M10 9V6h4v3', 'M14 6h3', 'M19 4h.01M20 7h.01M19 10h.01'],
  tool: ['M14.5 4.5a4 4 0 0 0-5 5L3.5 15.5l5 5 6-6a4 4 0 0 0 5-5l-2.5 2.5-3-3z'],
  // A small jar (paste, flux) with its lid and label.
  jar: [R(6.5, 3.5, 11, 3.5, 1), 'M7.5 7h9v11.5a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2z', 'M10 12.5h4'],
  pliers: ['M10.2 2.5c-.4 2.5.2 5 1.8 6.6', 'M13.8 2.5c.4 2.5-.2 5-1.8 6.6', C(12, 10.6, 1.6), 'M10.9 11.8C9.5 14.5 8 17.5 7 21.5', 'M13.1 11.8c1.4 2.7 2.9 5.7 3.9 9.7'],
  screwdriver: [R(9, 13, 6, 8.5, 2), 'M11 15.5v3.5M13 15.5v3.5', 'M12 13V5.5', 'M10.8 5.5h2.4l-.4-3h-1.6z'],
  // A ferrite toroid: the ring core alone, no winding.
  'toroid-core': [C(12, 12, 8.5), C(12, 12, 4)],
  // A bare board with its mounting holes and the word PCB.
  'pcb-board': [R(3, 5, 18, 14, 2), ...BOARD_HOLES, 'text:12,12.3,6.4:PCB'],
  gear: [gear(12, 12, 6.8, 9.2, 8), C(12, 12, 3)],
  // A custom chip (the old app's legacy and VCR parts): a package with the word ASIC.
  asic: [R(2, 6.5, 20, 11, 1.5), 'M6.5 3v3.5M12 3v3.5M17.5 3v3.5M6.5 17.5V21M12 17.5V21M17.5 17.5V21', 'text:12,12.3,7:ASIC'],
  // Protection devices: a shield with a surge bolt.
  shield: ['M12 2.5l8 3v6c0 4.8-3.3 8.4-8 10-4.7-1.6-8-5.2-8-10v-6z', 'M13 7.5L9.5 12.5h5L11 17'],
  fuse: ['M2.5 12h19', R(5.5, 8, 13, 8, 1)],
  // A resettable PPTC fuse: the fuse with the diagonal of a temperature-dependent part.
  'fuse-ptc': ['M2.5 11.5h19', R(5.5, 7.5, 13, 8, 1), 'M4 20.5h3L17.5 3'],
};
