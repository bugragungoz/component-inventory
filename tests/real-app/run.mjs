// The built Windows app in its own WebView2, driven over the DevTools protocol (CI on
// windows-latest, with the app its installer put there). This is the part the Linux harness cannot prove: the Tauri
// shell, WebView2, the dialog plugin (B7, B8 came from it), the deep-link registration and the
// single-instance hand-over, and the owner's old database migrating in the real data folder.
//
// The app passes WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS to WebView2 itself (src-tauri/src/lib.rs),
// which is how the DevTools port is opened here.
//
// Usage: node tests/real-app/run.mjs [path-to-exe] [--test-build]. Writes screenshots to
// test-results/real-app/. In CI it tests the very exe that ships. On a developer's computer use
// `npm run test:app`: it builds the app with an identifier of its own (src-tauri/tauri.test.conf.json),
// so the run has its own data folder, WebView2 profile and single-instance lock, and its window opens
// off screen, where nobody can mistake it for the real inventory.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright-core';
import { ROOT } from '../ui/harness.mjs';

if (process.platform !== 'win32') {
  console.log('The real-app run needs Windows and WebView2; skipped.');
  process.exit(0);
}

const identifierIn = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, 'src-tauri', file), 'utf8')).identifier;
const testBuild = process.argv.includes('--test-build');
const identifier = identifierIn(testBuild ? 'tauri.test.conf.json' : 'tauri.conf.json');
const exe = process.argv.slice(2).find((a) => !a.startsWith('--'))
  ?? path.join(process.env.CARGO_TARGET_DIR ?? path.join(ROOT, 'target'), 'release', 'component-inventory.exe');

// This run deletes the data folder of the app it tests (it needs an empty first start). That is fine
// for the shipped exe on a fresh CI runner; on anyone's computer it would destroy their inventory, so
// there it only runs a test build, and only after finding the test identifier inside the exe.
if (!testBuild && !process.env.CI) {
  console.log(`Refusing: this run deletes %APPDATA%\\${identifier}. Use "npm run test:app" on your own computer.`);
  process.exit(2);
}
if (testBuild && !fs.readFileSync(exe).includes(identifier)) {
  console.log(`Refusing: ${exe} is not a test build (no "${identifier}" in it).`);
  process.exit(2);
}
const dataDir = path.join(process.env.APPDATA, identifier);
const webviewDir = path.join(process.env.LOCALAPPDATA, identifier);
const removeFolder = (dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 40, retryDelay: 250 });
const dbFile = path.join(dataDir, 'component_inventory.db');
const shots = path.join(ROOT, 'test-results', 'real-app');
fs.mkdirSync(shots, { recursive: true });
const PORT = 9333;
// Without the second switch WebView2 stops drawing a window nobody can see.
const ENV = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT} --disable-backgrounding-occluded-windows` };

let failed = 0;
const check = (name, cond, extra = '') => {
  if (!cond) failed++;
  console.log(cond ? 'ok  ' : 'FAIL', '|', name, extra ? `| ${extra}` : '');
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Waits until something is so, as long as a slow runner may need; false when it never is. */
const becomes = async (test, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await test()) return true;
  return !!(await test());
};
const shot = (page, name) => page.screenshot({ path: path.join(shots, `${name}.png`) }).catch(() => {});

/** Reads the app's database next to the running app (SQLite allows readers while it writes). */
function query(sql, ...params) {
  // The app may be writing (a restore replaces the file): wait for it instead of failing at once.
  const db = new DatabaseSync(dbFile, { readOnly: true, timeout: 5000 });
  try {
    return db.prepare(sql).all(...params);
  } finally {
    db.close();
  }
}
const quantityOf = (code) => query('SELECT quantity FROM components WHERE part_code = ?', code)[0]?.quantity ?? null;
const totalPieces = () => query('SELECT COALESCE(SUM(quantity), 0) AS n FROM components')[0].n;

const link = (items) => {
  const payload = { format: 'cinv', version: 1, source: { site: 'motorobit', kind: 'order', url: '' }, items };
  return `component-inventory://import?d=${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
};

function diagnostics() {
  const ps = spawnSync('powershell', ['-NoProfile', '-Command',
    "Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'component-inventory|msedgewebview2' } | Select-Object ProcessId, Name, CommandLine | Format-List | Out-String -Width 400"], { encoding: 'utf8' });
  console.log(ps.stdout || ps.stderr);
}

async function portOpen() {
  for (const host of ['127.0.0.1', 'localhost']) {
    try {
      const r = await fetch(`http://${host}:${PORT}/json/version`);
      if (r.ok) return host;
    } catch {
      /* not up */
    }
  }
  return null;
}

/** The window's page. WebView2 answers on the DevTools port before it has created the page. */
async function windowPage(browser) {
  for (let i = 0; i < 300; i++) {
    const page = browser.contexts().flatMap((c) => c.pages()).find((p) => !p.url().startsWith('devtools'));
    if (page) return page;
    await sleep(100);
  }
  throw new Error('WebView2 opened its DevTools port but no page in 30 s');
}

/**
 * Starts the app, connects to its WebView2 and waits for the first screen. The app is ended again when
 * any of that fails: a copy left running keeps the database open and breaks every later part.
 */
async function launch(name, args = []) {
  const t0 = Date.now();
  const app = spawn(exe, args, { env: ENV, stdio: 'inherit' });
  let exited = null;
  app.on('exit', (code) => { exited = code; });
  let browser = null;
  // By process id, with its WebView2 processes: ending by name would also end an installed copy.
  async function close() {
    await browser?.close().catch(() => {});
    if (exited === null) spawnSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' });
    for (let i = 0; i < 80 && (exited === null || (await portOpen())); i++) await sleep(250);
  }
  try {
    let host = null;
    for (let i = 0; i < 360 && !host; i++) {
      if (exited !== null) throw new Error(`${name}: the app exited with code ${exited} before its window opened`);
      host = await portOpen();
      if (!host) await sleep(250);
    }
    if (!host) throw new Error(`${name}: WebView2 did not open its DevTools port in 90 s`);
    browser = await chromium.connectOverCDP(`http://${host}:${PORT}`);
    const page = await windowPage(browser);
    const errors = [];
    const consoleLines = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleLines.push(`${m.type()}: ${m.text()}`.slice(0, 300)); });
    await page.waitForSelector('.app, .startup-error', { timeout: 60_000 });
    const startMs = Date.now() - t0;
    const { data_dir: opened } = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('startup_status'));
    if (path.resolve(opened) !== path.resolve(dataDir)) {
      await close();
      console.log(`Stopped: the app opened ${opened}, not ${dataDir}.`);
      process.exit(2);
    }
    return { app, page, errors, consoleLines, startMs, close };
  } catch (e) {
    diagnostics();
    await close();
    throw e;
  }
}

/**
 * Every start registers the component-inventory:// links for the exe that started. On a developer's
 * computer that takes them from the installed app; this puts the old registration back at the end.
 */
function keepLinkHandler() {
  const key = 'HKCU\\Software\\Classes\\component-inventory';
  const copy = path.join(os.tmpdir(), `component-inventory-links-${process.pid}.reg`);
  const had = spawnSync('reg', ['export', key, copy, '/y'], { stdio: 'ignore' }).status === 0;
  process.on('exit', () => {
    spawnSync('reg', ['delete', key, '/f'], { stdio: 'ignore' });
    if (!had) return;
    if (spawnSync('reg', ['import', copy], { stdio: 'ignore' }).status === 0) fs.rmSync(copy, { force: true });
    else console.log(`The link registration could not be put back; it is in ${copy}.`);
  });
}
if (testBuild) keepLinkHandler();

/** Whether Windows opens component-inventory:// links with the exe under test, not with an installed copy. */
function linksOpenTheTestedExe() {
  const r = spawnSync('reg', ['query', 'HKCU\\Software\\Classes\\component-inventory\\shell\\open\\command', '/ve'], { encoding: 'utf8' });
  return (r.stdout ?? '').toLowerCase().includes(path.resolve(exe).toLowerCase());
}

/** One part of the run; a failure is reported and the next part still runs. */
async function part(name, fn) {
  console.log(`\n# ${name}`);
  let s = null;
  try {
    s = await fn((x) => { s = x; return x; });
  } catch (e) {
    check(`${name}: finished`, false, String(e?.message ?? e).split('\n')[0]);
    if (s?.page) await shot(s.page, `${name.replace(/\W+/g, '-')}-failure`);
  } finally {
    if (s) {
      check(`${name}: no page errors`, s.errors.length === 0, s.errors.slice(0, 2).join(' ; '));
      await s.close();
    }
  }
}

// 1. A first start on an empty profile.
removeFolder(dataDir);
if (testBuild) removeFolder(webviewDir);
await part('first start on an empty profile', async (keep) => {
  const s = keep(await launch('empty'));
  check('the app starts', await s.page.locator('.app').count() === 1, `${s.startMs} ms to the first screen`);
  if (!testBuild) {
    // Only an installed app surely has it: where a build leaves its resources depends on the version of cargo.
    const files = await s.page.evaluate(() => window.__TAURI_INTERNALS__.invoke('extension_folder'));
    const wanted = JSON.parse(fs.readFileSync(path.join(ROOT, 'extension', 'manifest.json'), 'utf8')).version;
    check('the browser extension of this version lies beside the app', !!files && !files.startsWith('\\\\?') && ['content.js', 'bridge.js', 'popup.html', 'popup.js'].every((f) => fs.existsSync(path.join(files, f)))
      && JSON.parse(fs.readFileSync(path.join(files, 'manifest.json'), 'utf8')).version === wanted, String(files));
    // The test build stays off the screen of a developer; the real one has to fill it.
    const size = await s.page.evaluate(() => [outerWidth, screen.availWidth, innerHeight, screen.availHeight]);
    check('the window opens maximized', size[0] >= size[1] && size[2] > size[3] * 0.8, size.join());
  }
  check('the empty inventory says what to do', await becomes(() => s.page.locator('.empty-state').first().isVisible()));
  check('a database was created in the data folder', fs.existsSync(dbFile));
  const backups = fs.existsSync(path.join(dataDir, 'backups')) ? fs.readdirSync(path.join(dataDir, 'backups')) : [];
  check('a new database needs no migration copy', !backups.some((f) => f.startsWith('pre-migration')), backups.join(', '));
  await shot(s.page, 'empty');

  // B17: a printed order PDF read by pdf.js and its worker inside WebView2.
  const want = JSON.parse(fs.readFileSync(path.join(ROOT, 'test-fixtures/orders/expected.json'), 'utf8')).motorobit;
  await s.page.getByRole('button', { name: 'Import', exact: true }).first().click();
  const t0 = Date.now();
  await s.page.setInputFiles('input[type=file]', path.join(ROOT, 'test-fixtures/orders/pdf/motorobit-order.pdf'));
  const reviewed = await s.page.waitForSelector('.review', { timeout: 60_000 }).then(() => true, () => false);
  const note = reviewed ? `${Date.now() - t0} ms` : `${await s.page.locator('.import-start').innerText().catch(() => '')} | ${s.consoleLines.slice(-6).join(' ; ')}`;
  check('a printed order PDF opens the review in WebView2 (B17)', reviewed, note);
  await shot(s.page, reviewed ? 'pdf-review' : 'pdf-review-missing');
  if (reviewed) {
    check('the PDF review lists every line', await s.page.locator('.review-table tbody tr').count() === want.length);
    await s.page.locator('.review-head').getByRole('button', { name: 'Cancel', exact: true }).click();
  }

  // A scan has no text: Windows recognizes it. A computer without that part of Windows says so instead.
  await s.page.setInputFiles('input[type=file]', path.join(ROOT, 'test-fixtures/orders/pdf/scanned-order.pdf'));
  const scanned = await Promise.race([
    s.page.waitForSelector('.review', { timeout: 60_000 }).then(() => 'review', () => 'nothing'),
    s.page.getByText('no text could be recognized').waitFor({ timeout: 60_000 }).then(() => 'refused', () => 'nothing'),
  ]);
  check('a scanned order is read, or refused with the reason', scanned !== 'nothing', scanned);
  await shot(s.page, 'pdf-scan');
  if (scanned === 'review') {
    const read = await s.page.locator('.review-table tbody tr').evaluateAll((rows) => rows.map((r) => [...r.querySelectorAll('input:not([type=checkbox])')].map((i) => i.value).join(' ')));
    check('its lines and counts are those on the paper', ['LM358DR 5', 'IRFZ44N 12', 'BC547B 250', '1N4148W 100'].every((w) => read.some((r) => r.startsWith(w))), read.join(' ; '));
    check('and the review asks to compare it with the paper', await s.page.getByText('Lines may be missing').isVisible());
    await s.page.locator('.review-head').getByRole('button', { name: 'Cancel', exact: true }).click();
  }
  return s;
});

// 2. The owner's situation: an old (schema 0) database.
removeFolder(dataDir);
fs.mkdirSync(dataDir, { recursive: true });
const seed = new DatabaseSync(dbFile);
seed.exec(fs.readFileSync(path.join(ROOT, 'test-fixtures/db/v0-schema.sql'), 'utf8'));
seed.close();

await part('the old database, questions, backups, a deep link and single instance', async (keep) => {
  const s = keep(await launch('old database'));
  const { page } = s;
  check('the app starts', await page.locator('.app').count() === 1, `${s.startMs} ms to the first screen`);
  await page.waitForSelector('.tr', { timeout: 20_000 });
  check('the old database is migrated and every part is there', await page.locator('.tr').count() === 10);
  const backups = fs.readdirSync(path.join(dataDir, 'backups'));
  check('a copy of the old file was kept before the migration', backups.some((f) => f.startsWith('pre-migration-v0')), backups.join(', '));
  await shot(page, 'inventory');

  // Delete acts at once; Ctrl+Z brings the part back.
  const first = page.locator('.tr').first();
  const code = (await first.locator('.code-cell').innerText()).trim();
  const stored = () => query('SELECT COUNT(*) AS n FROM components WHERE part_code = ?', code)[0].n;
  await first.click();
  await page.locator('.detail-actions .bg-btn-danger').click();
  await page.locator('.snackbar-action', { hasText: 'Undo' }).waitFor({ timeout: 5000 });
  check('Delete takes the part out of the database', stored() === 0);
  await page.keyboard.press('Control+z');
  check('Ctrl+Z puts it back', await becomes(() => stored() === 1));

  // The page sizes itself and asks the shell for everything else about the window.
  const width = () => page.evaluate(() => window.innerWidth);
  const usual = await width();
  await page.keyboard.press('Control+=');
  const grew = await becomes(async () => Math.abs(usual / await width() - 1.1) < 0.02);
  check('Ctrl and + makes the interface larger', grew, `${usual} -> ${await width()} px wide`);
  await page.keyboard.press('Control+0');
  check('Ctrl+0 goes back', await becomes(async () => await width() === usual), `${await width()}`);
  check('no page of its own scrolls', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight));

  // These cover the screen for a moment: on a runner, or when they are asked for.
  if (process.env.CI || process.argv.includes('--window')) {
    const state = () => page.evaluate(() => window.__TAURI_INTERNALS__.invoke('window_state'));
    const said = (want) => becomes(async () => { const now = await state(); return Object.entries(want).every(([k, v]) => now[k] === v); });
    const height = () => page.evaluate(() => window.innerHeight);
    if (!(await state()).maximized) await page.locator('.win-maximize').click();
    check('the middle button fills the screen', await said({ maximized: true }));
    await sleep(400);
    const filled = await height();
    await page.keyboard.press('F11');
    check('F11 covers the whole screen', await said({ fullscreen: true }));
    let whole = [];
    const covered = await becomes(async () => { whole = await page.evaluate(() => [innerHeight, screen.height]); return Math.abs(whole[0] - whole[1]) <= 1; });
    check('without a strip where the taskbar was', covered, `${whole[0]} of ${whole[1]}, before ${filled}`);
    await shot(page, 'fullscreen');
    await page.keyboard.press('F11');
    check('F11 again fills the screen as before', await said({ fullscreen: false, maximized: true }));
    check('with the same height', await becomes(async () => Math.abs(await height() - filled) <= 1), `${await height()} / ${filled}`);
    await page.locator('.win-maximize').click();
    check('the middle button goes back to a size with room around it', await said({ maximized: false }));
  }

  // A second copy started by hand hands over to this one and exits.
  const second = spawn(exe, [], { env: ENV, stdio: 'ignore' });
  const secondExit = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 15_000);
    second.on('exit', (c) => { clearTimeout(timer); resolve(c); });
  });
  check('a second copy exits and leaves one app running (single instance)', secondExit !== null && s.app.exitCode === null, `second exit code ${secondExit}`);

  // Backup, change, restore with Cancel and with Restore, then undo the restore (B8).
  const before = quantityOf('BT139-800E');
  await page.locator('.nav-item').nth(3).click(); // Backups (the migration toast has a Backups button too)
  await page.getByRole('button', { name: 'Back up now' }).first().click();
  await page.waitForFunction(() => document.querySelectorAll('.data-table tbody tr').length >= 2, null, { timeout: 10_000 });
  await page.locator('.nav-item').first().click();
  await page.locator('.tr', { hasText: 'BT139-800E' }).click();
  await page.getByRole('button', { name: 'Add one' }).click();
  check('the stepper writes to the database', await becomes(() => quantityOf('BT139-800E') === before + 1), `${before} -> ${quantityOf('BT139-800E')}`);
  await page.locator('.nav-item').nth(3).click(); // Backups (the migration toast has a Backups button too)
  await page.getByRole('button', { name: 'Restore', exact: true }).first().click();
  await page.locator('.bg-dialog-question [data-cancel]').click();
  await sleep(500);
  check('Cancel does not restore (B8)', quantityOf('BT139-800E') === before + 1);
  await page.getByRole('button', { name: 'Restore', exact: true }).first().click();
  await page.locator('.bg-dialog-question [data-confirm]').click();
  await page.waitForSelector('.bg-dialog-question', { state: 'detached' });
  check('Restore brings the backup back', await becomes(() => quantityOf('BT139-800E') === before), String(quantityOf('BT139-800E')));
  await shot(page, 'restored');
  await page.locator('.snackbar-action', { hasText: 'Undo' }).last().click();
  check('Undo of the restore brings the newer data back', await becomes(() => quantityOf('BT139-800E') === before + 1), String(quantityOf('BT139-800E')));

  // A deep link while the app runs: Windows starts a second copy, single-instance hands the link
  // to this one, and the review screen opens.
  const pieces = totalPieces();
  const registered = linksOpenTheTestedExe();
  check('the app registered component-inventory:// links for itself', registered);
  if (registered) spawnSync('cmd.exe', ['/c', 'start', '""', link([{ name: '91K 603 SMD Direnç - 10 Adet', qty: 10 }])], { stdio: 'inherit' });
  const opened = registered && await page.waitForSelector('.review', { timeout: 30_000 }).then(() => true, () => false);
  check('a component-inventory:// link reaches the running app and opens the review', opened);
  if (opened) {
    check('the pack rule applies in the real app (10 x 10 = 100)', (await page.locator('.review-table tbody tr .why').first().innerText()).trim() === '100');
    await shot(page, 'deep-link-review');
    await page.getByRole('button', { name: /Import 1 line/ }).click();
    await page.getByRole('heading', { name: 'Imported' }).waitFor({ timeout: 15_000 });
    check('the import adds 100 pieces to the inventory', await becomes(() => totalPieces() === pieces + 100), `${pieces} -> ${totalPieces()}`);
    await page.getByRole('button', { name: 'Import another file' }).click();
    await page.locator('.import-history').getByRole('button', { name: 'Undo import' }).first().click();
    await page.locator('.bg-dialog-question [data-confirm]').click();
    check('Undo import puts the count back', await becomes(() => totalPieces() === pieces), String(totalPieces()));
  }
  return s;
});

// 3. A deep link while the app is closed: Windows starts the app with the link as its argument.
await part('a deep link while the app is closed', async (keep) => {
  const s = keep(await launch('closed', [link([{ code: 'NE555', name: 'NE555 Timer DIP-8', qty: 3 }])]));
  const opened = await s.page.waitForSelector('.review', { timeout: 30_000 }).then(() => true, () => false);
  check('the link opens the review when the app starts from it', opened);
  if (opened) check('the review shows the line from the link', await s.page.locator('.review-table tbody tr').count() === 1);
  await shot(s.page, 'deep-link-cold');
  return s;
});

// 4. 100,000 parts through the real IPC (the harness bridge cannot say how fast this is).
await part('100,000 parts in the real app', async (keep) => {
  const db = new DatabaseSync(dbFile);
  db.exec('BEGIN');
  const insert = db.prepare('INSERT INTO components (part_code, category, subcategory, quantity, package, description) VALUES (?, ?, ?, ?, ?, ?)');
  const cats = [['Resistors', 'SMD', '0603'], ['Capacitors', 'MLCC', '0805'], ['ICs', 'Op-Amp', 'SO-8'], ['Transistors', 'MOSFET N-Channel', 'TO-220']];
  for (let i = 0; i < 100_000; i++) {
    const [c, sub, pkg] = cats[i % cats.length];
    insert.run(`PERF-${String(i).padStart(6, '0')}`, c, sub, i % 500, pkg, `Synthetic part ${i}`);
  }
  db.exec('COMMIT');
  db.close();
  const s = keep(await launch('100k'));
  const { page } = s;
  const t0 = Date.now();
  await page.waitForFunction(() => document.querySelectorAll('.tr').length > 0 && /100[,.\s]?0\d\d/.test(document.querySelector('.statusbar')?.textContent ?? ''), null, { timeout: 60_000 });
  const listed = s.startMs + (Date.now() - t0);
  check('100,000 parts: the list is on screen within 10 s of starting', listed < 10_000, `${listed} ms (first screen ${s.startMs} ms)`);
  check('only the rows in view are in the DOM', (await page.locator('.tr').count()) < 80, `${await page.locator('.tr').count()} rows`);
  const searchStart = Date.now();
  await page.fill('#inventory-search', 'PERF-099999');
  await page.waitForFunction(() => document.querySelectorAll('.tr').length === 1, null, { timeout: 10_000 });
  check('a search over 100,000 parts answers in under 1.5 s', Date.now() - searchStart < 1500, `${Date.now() - searchStart} ms`);
  await shot(page, 'perf-100k');
  return s;
});

if (testBuild) for (const dir of [dataDir, webviewDir]) removeFolder(dir);
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
