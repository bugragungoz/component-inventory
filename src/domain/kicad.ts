/**
 * KiCad schematics (`.kicad_sch`, KiCad 6 and newer): what the schematic view draws, and the parts
 * a schematic needs for the parts list. Coordinates are millimetres.
 *
 * The file is one nested list, `(kicad_sch (symbol (lib_id "Device:R") (at 10 20 0) ...) ...)`. It is
 * read into lists once, and only a list's own items are asked: a note that says "(dnp yes)" or holds a
 * single bracket is text, nothing else.
 */

export interface Point { x: number; y: number }
export interface Segment { x1: number; y1: number; x2: number; y2: number }
export interface Placement {
  /** The number, "U1", or "U?" while the schematic is not numbered. */
  reference: string;
  value: string;
  libId: string;
  /** Name of the drawing in the file. It differs from libId when the symbol was changed in this file. */
  drawing: string;
  x: number;
  y: number;
  rot: number;
  /** Which part of the symbol this is: an LM358 has two amplifiers and the supply pins. */
  unit: number;
  bodyStyle: number;
  mirrorY: boolean;
  mirrorX: boolean;
  /** Marked "Do not populate" or "Exclude from bill of materials". */
  excluded: boolean;
}

// ---- Reading the file ----------------------------------------------------------------------------

type Node = Array<string | Node>;

const TOKEN = /"([^"\\]*(?:\\.[^"\\]*)*)"|[()]|[^\s()"]+/gs;
const ESCAPED: Record<string, string> = { n: '\n', r: '\r', t: '\t' };

/** The file as lists, or null when it is no schematic or ends in the middle: half a list is no list. */
function readFile(src: string): Node | null {
  const file: Node = [];
  const open: Node[] = [file];
  for (const m of src.matchAll(TOKEN)) {
    const list = open[open.length - 1];
    if (!list) return null;
    if (m[0] === '(') {
      const inner: Node = [];
      list.push(inner);
      open.push(inner);
    } else if (m[0] === ')') open.pop();
    else list.push(m[1] === undefined ? m[0] : m[1].replace(/\\(.)/gs, (_, c: string) => ESCAPED[c] ?? c));
  }
  const root = file[0];
  return open.length === 1 && Array.isArray(root) && root[0] === 'kicad_sch' ? root : null;
}

export const isReadable = (src: string): boolean => readFile(src) !== null;

const kids = (n: Node | undefined, name: string): Node[] => (n ?? []).filter((x): x is Node => Array.isArray(x) && x[0] === name);
const kid = (n: Node | undefined, name: string): Node | undefined => kids(n, name)[0];
const text = (n: Node | undefined, at = 1): string => (typeof n?.[at] === 'string' ? (n[at] as string).trim() : '');
const num = (n: Node | undefined, at = 1): number => Number(text(n, at)) || 0;
const point = (n: Node | undefined): Point => ({ x: num(n, 1), y: num(n, 2) });
const property = (n: Node, name: string): string => text(kids(n, 'property').find((p) => text(p) === name), 2);
/** "(dnp yes)", "(in_bom no)"; without the item KiCad's default counts. */
const flag = (n: Node, name: string, byDefault: boolean): boolean => (kid(n, name) ? text(kid(n, name)) !== 'no' : byDefault);
const isExcluded = (n: Node): boolean => flag(n, 'dnp', false) || !flag(n, 'in_bom', true);

function readPlacement(s: Node): Placement {
  const at = kid(s, 'at');
  const libId = text(kid(s, 'lib_id'));
  const mirror = text(kid(s, 'mirror'));
  return {
    reference: property(s, 'Reference'),
    value: property(s, 'Value'),
    libId,
    drawing: text(kid(s, 'lib_name')) || libId,
    ...point(at),
    rot: num(at, 3),
    unit: num(kid(s, 'unit')) || 1,
    bodyStyle: num(kid(s, 'body_style') ?? kid(s, 'convert')) || 1,
    mirrorY: mirror === 'y',
    mirrorX: mirror === 'x',
    excluded: isExcluded(s),
  };
}

export interface SheetFile { name: string; file: string }

const fileName = (path: string): string => (path.split(/[\\/]/).pop() ?? '').toLowerCase();

/**
 * The symbols of a schematic and of its sheets. A sheet that is used twice is there twice, each time
 * with its own numbers: KiCad 7 and newer write them into the symbol, KiCad 6 into the first file.
 */
function readSymbols(root: Node, files: Map<string, Node>): { symbols: Placement[]; missing: SheetFile[] } {
  const symbols: Placement[] = [];
  const missing: SheetFile[] = [];
  const top = `/${text(kid(root, 'uuid'))}`;
  const listed = new Map(kids(kid(root, 'symbol_instances'), 'path').map((p) => [text(p), p]));
  const visit = (doc: Node, path: string, excluded: boolean, open: string[]): void => {
    for (const s of kids(doc, 'symbol')) {
      const p = readPlacement(s);
      const uses = kids(kid(s, 'instances'), 'project').flatMap((x) => kids(x, 'path'));
      const here = uses.find((u) => text(u) === top + path) ?? listed.get(`${path}/${text(kid(s, 'uuid'))}`);
      symbols.push({
        ...p,
        reference: text(kid(here, 'reference')) || p.reference || '?',
        value: text(kid(here, 'value')) || p.value,
        unit: num(kid(here, 'unit')) || p.unit,
        excluded: excluded || p.excluded,
      });
    }
    for (const s of kids(doc, 'sheet')) {
      const file = property(s, 'Sheetfile') || property(s, 'Sheet file');
      const name = property(s, 'Sheetname') || property(s, 'Sheet name') || file;
      const off = excluded || isExcluded(s);
      const inner = files.get(fileName(file));
      if (inner && !open.includes(file)) visit(inner, `${path}/${text(kid(s, 'uuid'))}`, off, [...open, file]);
      else if (!off) missing.push({ name, file });
    }
  };
  visit(root, '', false, []);
  return { symbols, missing };
}

// ---- Which part in stock a symbol means ----------------------------------------------------------

/** m is milli and M is mega: 1m and 1M are nine digits apart, so the case of this letter counts. */
const FACTOR: Record<string, number> = { p: 1e-12, n: 1e-9, u: 1e-6, µ: 1e-6, μ: 1e-6, m: 1e-3, k: 1e3, M: 1e6, meg: 1e6, g: 1e9 };
const UNIT: Record<string, string> = { f: 'F', h: 'H', hz: 'Hz', v: 'V', a: 'A', w: 'W', r: 'Ω', ohm: 'Ω', ohms: 'Ω', ω: 'Ω' };
const NUMBER = '(?:0|[1-9]\\d*)(?:[.,]\\d+)?|[.,]\\d+';
const PREFIX = 'meg|[pnuµμmkg]';
const UNITS = 'f|hz|h|v|a|w|r|ohms?|Ω';
/** 4.7k, 4700, 0.1uF, 100R */
const PLAIN = new RegExp(`^(${NUMBER})(${PREFIX})?(${UNITS})?$`, 'iu');
/** 4k7, 2u2F, 0R1, 5V1: the letter stands where the point would be. */
const INFIX = new RegExp(`^(\\d+)(?:(${PREFIX})|([rvΩ]))(\\d{1,2})(${UNITS})?$`, 'iu');

/** One value by its size, "4700Ω", or null for a text that is no value. `unit` is what a bare number means. */
function sizeKey(token: string, unit: string): string | null {
  const plain = PLAIN.exec(token);
  const infix = plain ? null : INFIX.exec(token);
  const [number, prefix = '', letters] = plain ? [plain[1]!, plain[2], plain[3]] : infix ? [`${infix[1]}.${infix[4]}`, infix[2], infix[3] ?? infix[5]] : [''];
  if (!number) return null;
  // 1N60 and 2N70 are type numbers; 4.700 can be 4700 as well as 4.7.
  if (/^\dn\d0$/i.test(token) || (!prefix && /^[1-9]\d{0,2}[.,]\d{3}$/.test(number))) return null;
  const of = letters ? UNIT[letters.toLowerCase()]! : unit;
  // A bare "104" on a capacitor may be 100 nF or 104 pF. Only for a resistor it can be nothing but ohms.
  if (!of || (!letters && !prefix && of !== 'Ω')) return null;
  const factor = prefix ? FACTOR[prefix === 'M' || (prefix === 'm' && of === 'Hz') ? 'M' : prefix.toLowerCase()]! : 1;
  return `${Number((Number(number.replace(',', '.')) * factor).toPrecision(9))}${of}`;
}

/**
 * The same key for every way to write a value (4k7 = 4.7k = 4700, 100n = 0.1uF) or a code
 * (LM-7805 = lm 7805). A point between digits always counts: 4.7k is not 47k.
 */
export function partKey(name: string, unit = ''): string {
  const joined = name.trim().replace(new RegExp(`(\\d)\\s+(?=(?:${PREFIX})?(?:${UNITS})?(?![\\p{L}\\d]))(?=\\p{L})`, 'giu'), '$1');
  const tokens = joined.split(/[\s/;|()]+/).filter(Boolean);
  const sizes = tokens.map((token) => sizeKey(token, unit));
  if (sizes[0]) return sizes.map((size, i) => size ?? tokens[i]!.toUpperCase()).sort().join(' ');
  return joined.toUpperCase().replace(/(\d),(?=\d)/g, '$1.').replace(/[\s\-_]|\.(?!\d)|(?<!\d)\./g, '');
}

/** What the letters of a number stand for: the unit of a bare value, and the category it is kept in. */
const KINDS: Record<string, { unit: string; category: string }> = {
  R: { unit: 'Ω', category: 'Resistors' },
  RN: { unit: 'Ω', category: 'Resistors' },
  RV: { unit: 'Ω', category: 'Potentiometers' },
  VR: { unit: 'Ω', category: 'Potentiometers' },
  POT: { unit: 'Ω', category: 'Potentiometers' },
  RT: { unit: 'Ω', category: 'Thermistors' },
  TH: { unit: 'Ω', category: 'Thermistors' },
  C: { unit: 'F', category: 'Capacitors' },
  L: { unit: 'H', category: 'Inductors' },
  Y: { unit: 'Hz', category: 'Crystals' },
  X: { unit: 'Hz', category: 'Crystals' },
};
const UNIT_OF = new Map(Object.values(KINDS).map((k) => [k.category, k.unit]));
const ANY_UNIT = [...new Set(UNIT_OF.values())];

export interface StockPart { id: number; part_code: string; category: string }

const kindOf = (p: Placement) => KINDS[/^[a-z]+/i.exec(p.reference)?.[0].toUpperCase() ?? ''];
/** The value names the part. The name of the symbol only stands in for an empty one. */
const nameOf = (p: Placement): string => (p.value && p.value !== '~' ? p.value : (p.libId.split(':').pop() ?? ''));
const keyOf = (p: Placement): string => partKey(nameOf(p), kindOf(p)?.unit);

function entry<K, V>(map: Map<K, V>, key: K, make: () => V): V {
  const found = map.get(key) ?? make();
  map.set(key, found);
  return found;
}

/** Finds the part in stock a symbol asks for. */
export function stockFinder(parts: StockPart[]): (p: Placement) => StockPart | null {
  const byKey = new Map<string, StockPart[]>();
  for (const part of parts) {
    const unit = UNIT_OF.get(part.category);
    const keys = ['', ...(unit ? [unit] : ANY_UNIT)].map((u) => partKey(part.part_code, u));
    for (const key of new Set(keys)) if (key) entry(byKey, key, () => []).push(part);
  }
  return (p) => {
    const key = keyOf(p);
    const kind = kindOf(p);
    // "10K" alone does not say what it is: a 10K trimmer is no 10k resistor.
    const fits = (byKey.get(key) ?? []).filter((c) => !kind || key.includes(' ') || !UNIT_OF.has(c.category) || c.category === kind.category);
    return fits.find((c) => c.part_code.toUpperCase() === nameOf(p).toUpperCase()) ?? fits[0] ?? null;
  };
}

// ---- The parts a schematic needs -----------------------------------------------------------------

export interface SchematicMatch { component_id: number; part_code: string; qty: number; refs: string[] }

export interface SchematicBom {
  /** Symbols of parts; supply symbols (#PWR) are none. */
  symbols: number;
  /** Pieces to place: the units of one part are one piece. */
  parts: number;
  /** One line for each part in stock. */
  matches: SchematicMatch[];
  /** Values that no part in stock has. */
  unmatched: Array<{ value: string; qty: number; refs: string[] }>;
  /** Marked in KiCad as not populated or not in the bill of materials: not counted. */
  excluded: string[];
  /** Counted, but the schematic is not numbered yet ("R?") or uses a number twice. */
  unnumbered: string[];
  doubled: string[];
  /** Their parts are not counted. */
  missingSheets: SheetFile[];
}

const byNumber = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true });

/** "C1-C20, C25": three and more in a row in short form. With a limit, "..." says that there are more. */
export function referenceList(refs: string[], limit = Infinity): string {
  const runs: string[][] = [];
  for (const r of refs) {
    const run = runs.at(-1);
    const next = run?.at(-1)!.replace(/\d+$/, (n) => String(Number(n) + 1));
    if (run && next === r && next !== run.at(-1)) run.push(r);
    else runs.push([r]);
  }
  const all = runs.flatMap((run) => (run.length > 2 ? [`${run[0]}-${run.at(-1)}`] : run)).join(', ');
  return all.length <= limit ? all : `${all.slice(0, all.lastIndexOf(', ', limit - 5))}, ...`;
}

/** The parts of a schematic, against the parts in stock. `sheets` holds the further files by name. */
export function bomFromSchematic(src: string, stock: StockPart[], sheets: Map<string, string> = new Map()): SchematicBom | null {
  const root = readFile(src);
  if (!root) return null;
  const files = new Map<string, Node>();
  for (const [name, content] of sheets) {
    const doc = readFile(content);
    if (doc) files.set(fileName(name), doc);
  }
  const { symbols: all, missing } = readSymbols(root, files);
  const symbols = all.filter((p) => !p.reference.startsWith('#'));

  // The units of one number make one part. The same unit twice under one number is two parts.
  const byReference = new Map<string, Array<{ symbol: Placement; units: Set<number> }>>();
  for (const p of symbols) {
    if (p.excluded) continue;
    const group = entry(byReference, p.reference, () => []);
    const part = group.find((x) => x.symbol.value === p.value && !x.units.has(p.unit));
    if (part) part.units.add(p.unit);
    else group.push({ symbol: p, units: new Set([p.unit]) });
  }

  const find = stockFinder(stock);
  const matches = new Map<number, SchematicMatch>();
  const unmatched = new Map<string, SchematicBom['unmatched'][number]>();
  const parts = [...byReference.values()].flat().map((x) => x.symbol).sort((a, b) => byNumber(a.reference, b.reference));
  for (const p of parts) {
    const found = find(p);
    const line = found
      ? entry(matches, found.id, () => ({ component_id: found.id, part_code: found.part_code, qty: 0, refs: [] }))
      : entry(unmatched, `${kindOf(p)?.category} ${keyOf(p)}`, () => ({ value: nameOf(p), qty: 0, refs: [] }));
    line.qty += 1;
    line.refs.push(p.reference);
  }
  const numbered = (r: string): boolean => !r.endsWith('?');
  return {
    symbols: symbols.length,
    parts: parts.length,
    matches: [...matches.values()],
    unmatched: [...unmatched.values()],
    excluded: [...new Set(symbols.filter((p) => p.excluded).map((p) => p.reference))].sort(byNumber),
    unnumbered: parts.map((p) => p.reference).filter((r) => !numbered(r)),
    doubled: [...byReference].filter(([r, group]) => numbered(r) && group.length > 1).map(([r]) => r).sort(byNumber),
    missingSheets: missing,
  };
}

// ---- Drawing -------------------------------------------------------------------------------------

function addLine(segs: Segment[], points: Point[]): void {
  for (let i = 1; i < points.length; i++) segs.push({ x1: points[i - 1]!.x, y1: points[i - 1]!.y, x2: points[i]!.x, y2: points[i]!.y });
}

function box(a: Point, b: Point): Point[] {
  return [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a];
}

function addArcSegments(segs: Segment[], sx: number, sy: number, mx: number, my: number, ex: number, ey: number): void {
  const d = 2 * (sx * (my - ey) + mx * (ey - sy) + ex * (sy - my));
  if (Math.abs(d) < 1e-12) {
    segs.push({ x1: sx, y1: sy, x2: ex, y2: ey });
    return;
  }
  const s1 = sx * sx + sy * sy;
  const s2 = mx * mx + my * my;
  const s3 = ex * ex + ey * ey;
  const ux = (s1 * (my - ey) + s2 * (ey - sy) + s3 * (sy - my)) / d;
  const uy = (s1 * (ex - mx) + s2 * (sx - ex) + s3 * (mx - sx)) / d;
  const r = Math.hypot(sx - ux, sy - uy);
  const a0 = Math.atan2(sy - uy, sx - ux);
  const twoPi = 2 * Math.PI;
  const normSweep = (s: number): number => {
    let t = s;
    while (t <= -Math.PI) t += twoPi;
    while (t > Math.PI) t -= twoPi;
    return t;
  };
  const candidates = [
    normSweep(Math.atan2(ey - uy, ex - ux) - a0),
    normSweep(Math.atan2(ey - uy, ex - ux) - a0 + twoPi),
    normSweep(Math.atan2(ey - uy, ex - ux) - a0 - twoPi),
  ];
  let bestSweep = candidates[0]!;
  let bestErr = Infinity;
  for (const cand of candidates) {
    const midAng = a0 + cand * 0.5;
    const mx2 = ux + r * Math.cos(midAng);
    const my2 = uy + r * Math.sin(midAng);
    const err = Math.hypot(mx2 - mx, my2 - my);
    if (err < bestErr) {
      bestErr = err;
      bestSweep = cand;
    }
  }
  const n = Math.max(10, Math.min(40, Math.ceil((Math.abs(bestSweep) * r) / 0.4)));
  for (let i = 0; i < n; i++) {
    const t0 = a0 + (bestSweep * i) / n;
    const t1 = a0 + (bestSweep * (i + 1)) / n;
    segs.push({
      x1: ux + r * Math.cos(t0),
      y1: uy + r * Math.sin(t0),
      x2: ux + r * Math.cos(t1),
      y2: uy + r * Math.sin(t1),
    });
  }
}

function addShape(segs: Segment[], item: Node): void {
  const [kind] = item;
  const points = kids(kid(item, 'pts'), 'xy').map(point);
  if (kind === 'polyline') addLine(segs, points);
  else if (kind === 'rectangle') addLine(segs, box(point(kid(item, 'start')), point(kid(item, 'end'))));
  else if (kind === 'bezier' && points.length === 4) {
    const at = (t: number, k: 'x' | 'y'): number =>
      (1 - t) ** 3 * points[0]![k] + 3 * (1 - t) ** 2 * t * points[1]![k] + 3 * (1 - t) * t ** 2 * points[2]![k] + t ** 3 * points[3]![k];
    addLine(segs, Array.from({ length: 13 }, (_, i) => ({ x: at(i / 12, 'x'), y: at(i / 12, 'y') })));
  } else if (kind === 'circle') {
    const c = point(kid(item, 'center'));
    const r = num(kid(item, 'radius'));
    addLine(segs, Array.from({ length: 21 }, (_, i) => ({ x: c.x + Math.cos((Math.PI * i) / 10) * r, y: c.y + Math.sin((Math.PI * i) / 10) * r })));
  } else if (kind === 'arc') {
    const [s, m, e] = [point(kid(item, 'start')), point(kid(item, 'mid')), point(kid(item, 'end'))];
    addArcSegments(segs, s.x, s.y, m.x, m.y, e.x, e.y);
  } else if (kind === 'pin') {
    const p = point(kid(item, 'at'));
    const turn = (num(kid(item, 'at'), 3) * Math.PI) / 180;
    const length = num(kid(item, 'length'));
    addLine(segs, [p, { x: p.x + length * Math.cos(turn), y: p.y + length * Math.sin(turn) }]);
  }
}

/**
 * The lines of a symbol. Its drawing consists of pieces "LM358_1_1" (unit, body style); 0 in either
 * place belongs to all of them.
 */
function symbolLines(library: Node | undefined, p: Placement): Segment[] {
  const segs: Segment[] = [];
  const mine = (piece: Node): boolean => {
    const m = /_(\d+)_(\d+)$/.exec(text(piece));
    return m !== null && (m[1] === '0' || Number(m[1]) === p.unit) && (m[2] === '0' || Number(m[2]) === p.bodyStyle);
  };
  for (const shapes of library ? [library, ...kids(library, 'symbol').filter(mine)] : []) {
    for (const item of shapes) if (Array.isArray(item)) addShape(segs, item);
  }
  return segs;
}

/**
 * A point of a symbol's drawing on the sheet. Drawings have Y pointing up, sheets have it pointing
 * down. The symbol is turned first, against the clock; then `(mirror y)` swaps left and right on the
 * sheet and `(mirror x)` top and bottom.
 */
export function worldPointFromLibLocal(p: Placement, lx: number, ly: number): Point {
  const rad = (p.rot * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const x = lx * c - ly * s;
  const y = -lx * s - ly * c;
  return { x: p.x + (p.mirrorY ? -x : x), y: p.y + (p.mirrorX ? -y : y) };
}

export type PlacementStatus = 'ok' | 'short' | 'extra' | 'unknown' | 'excluded';

export interface OverlayMarker {
  x: number;
  y: number;
  status: PlacementStatus;
  reference: string;
  value: string;
}

export interface OverlayModel {
  width: number;
  height: number;
  wires: Segment[];
  symbols: Segment[];
  markers: OverlayMarker[];
  sheets: Array<{ x: number; y: number; width: number; height: number; name: string }>;
  refSize: number;
  dotR: number;
}

const VIEW_LONG_SIDE = 920;
const MARGIN_MM = 8;

/** Everything the schematic view draws of one file, in view coordinates (long side 920). */
export function buildOverlayModel(src: string, stock: StockPart[], bom: Map<number, { needed: number; stock: number }>): OverlayModel | null {
  const root = readFile(src);
  if (!root) return null;
  const { symbols: placements } = readSymbols(root, new Map());
  const wires: Segment[] = [];
  for (const name of ['wire', 'bus']) for (const w of kids(root, name)) addLine(wires, kids(kid(w, 'pts'), 'xy').map(point));
  const library = new Map(kids(kid(root, 'lib_symbols'), 'symbol').map((s) => [text(s), s]));
  const symbols: Segment[] = [];
  for (const p of placements) {
    for (const seg of symbolLines(library.get(p.drawing), p)) {
      const a = worldPointFromLibLocal(p, seg.x1, seg.y1);
      const b = worldPointFromLibLocal(p, seg.x2, seg.y2);
      symbols.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
    }
  }
  const sheets = kids(root, 'sheet').map((s) => ({ ...point(kid(s, 'at')), width: num(kid(s, 'size'), 1), height: num(kid(s, 'size'), 2), name: property(s, 'Sheetname') || property(s, 'Sheet name') }));

  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  const include = (x: number, y: number): void => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };
  for (const p of placements) include(p.x, p.y);
  for (const l of [...wires, ...symbols]) { include(l.x1, l.y1); include(l.x2, l.y2); }
  for (const s of sheets) { include(s.x, s.y); include(s.x + s.width, s.y + s.height); }
  if (minX === Infinity) return null;

  const width = maxX - minX + 2 * MARGIN_MM;
  const height = maxY - minY + 2 * MARGIN_MM;
  const longSide = Math.max(width, height);
  const k = VIEW_LONG_SIDE / longSide;
  const nx = (x: number): number => (x - minX + MARGIN_MM) * k;
  const ny = (y: number): number => (y - minY + MARGIN_MM) * k;
  const scaled = (l: Segment): Segment => ({ x1: nx(l.x1), y1: ny(l.y1), x2: nx(l.x2), y2: ny(l.y2) });

  const find = stockFinder(stock);
  const statusOf = (p: Placement): PlacementStatus => {
    if (p.excluded) return 'excluded';
    const part = find(p);
    const line = part && bom.get(part.id);
    if (line) return line.stock >= line.needed ? 'ok' : 'short';
    return part ? 'extra' : 'unknown';
  };
  return {
    width: width * k,
    height: height * k,
    wires: wires.map(scaled),
    symbols: symbols.map(scaled),
    markers: placements
      .filter((p) => !p.reference.startsWith('#'))
      .map((p) => ({ x: nx(p.x), y: ny(p.y), status: statusOf(p), reference: p.reference, value: p.value })),
    sheets: sheets.map((s) => ({ x: nx(s.x), y: ny(s.y), width: s.width * k, height: s.height * k, name: s.name })),
    refSize: Math.max(10, Math.min(15, 11 + longSide / 180)),
    dotR: Math.max(4.2, Math.min(7.5, 5 + longSide / 220)),
  };
}
