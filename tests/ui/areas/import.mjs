// Getting data in: files, the review screen, links from the extension.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../harness.mjs';
import { check, confirmDialog, finish, part, scenario } from '../scenario.mjs';

await scenario('import: CSV review, pack size edit, apply, undo from history', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.call('save_component', { component: part('LM7805', { quantity: 4 }) });
  const csv = path.join(h.state.outDir, 'order.csv');
  fs.writeFileSync(csv, 'Part Code;Description;Quantity\nLM7805;Regulator;3\nNE555;Timer;2\nBAD;Broken;iki\n');
  await h.open();
  await page.getByRole('button', { name: 'Import', exact: true }).first().click();
  await page.setInputFiles('input[type=file]', csv);
  await page.waitForSelector('.review');
  check('the review lists every line', await page.locator('.review-table tbody tr').count() === 3);
  check('a count it cannot read is flagged, not guessed', await page.locator('.review-table tbody tr', { hasText: 'Broken' }).locator('[aria-invalid="true"]').count() === 1);
  await page.getByLabel('Import LM7805').uncheck();
  const summary = (await page.locator('.review-head p').innerText()).trim();
  check('one line is "1 line", in the summary and on the button', summary.startsWith('1 line · 2 pieces') && await page.getByRole('button', { name: 'Import 1 line', exact: true }).count() === 1, summary);
  await page.getByLabel('Import LM7805').check();
  const ne = page.locator('.review-table tbody tr', { hasText: 'Timer' });
  await ne.getByLabel(/Pieces per unit/).fill('10');
  await ne.getByLabel(/Pieces per unit/).press('Enter');
  check('editing the pack size updates the pieces', (await ne.locator('.why').innerText()).trim() === '20');
  check('"why this number" explains it', (await ne.locator('.why').getAttribute('title'))?.includes('2 units x 10-piece pack = 20 pieces'));
  const units = ne.getByLabel(/^Units of/);
  await units.fill('1');
  await units.press('Enter');
  check('one unit is "1 unit"', (await ne.locator('.why').getAttribute('title'))?.includes('1 unit x 10-piece pack = 10 pieces'));
  await units.fill('2');
  await units.press('Enter');
  await page.getByRole('button', { name: /Import 2 lines/ }).click();
  await page.getByRole('heading', { name: 'Imported' }).waitFor();
  const after = Object.fromEntries((await h.call('list_components', {})).map((c) => [c.part_code, c.quantity]));
  check('add mode adds to stock and creates new parts', after.LM7805 === 7 && after.NE555 === 20 && !('BAD' in after), JSON.stringify(after));
  await page.getByRole('button', { name: 'Import another file' }).click();
  await page.locator('.import-history').getByRole('button', { name: 'Undo import' }).click();
  await confirmDialog(h).locator('[data-confirm]').click();
  await page.waitForTimeout(600);
  const undone = Object.fromEntries((await h.call('list_components', {})).map((c) => [c.part_code, c.quantity]));
  check('undo puts the counts back and removes what the import created', undone.LM7805 === 4 && !('NE555' in undone), JSON.stringify(undone));
});

// B17: the owner's PDF import did nothing in the app. The same three printed orders the unit tests
// read with Node go through the built page here, so the browser's pdf.js and its worker are covered.
await scenario('import: three printed order PDFs, every line and piece (B17)', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const expected = JSON.parse(fs.readFileSync(path.join(ROOT, 'test-fixtures/orders/expected.json'), 'utf8'));
  await h.open();
  await page.getByRole('button', { name: 'Import', exact: true }).first().click();
  for (const shop of ['ozdisan', 'motorobit', 'robocombo']) {
    const want = expected[shop];
    const pieces = want.reduce((a, w) => a + w.pieces, 0);
    const t0 = Date.now();
    await page.setInputFiles('input[type=file]', path.join(ROOT, 'test-fixtures/orders/pdf', `${shop}-order.pdf`));
    await page.waitForSelector('.review', { timeout: 30_000 });
    const rows = await page.locator('.review-table tbody tr').count();
    const summary = (await page.locator('.review-head p').innerText()).trim();
    check(`${shop}: the review lists every line with its pieces`, rows === want.length && summary.startsWith(`${want.length} lines · ${pieces.toLocaleString('en-US')} pieces`), `${rows} rows, "${summary}", ${Date.now() - t0} ms`);
    await page.locator('.review-head').getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.waitForSelector('.review', { state: 'detached' });
  }
  check('nothing was written by looking at the reviews', (await h.call('list_components', {})).length === 0);
});

await scenario('import: a deep link from the extension opens the review', { locale: 'tr-TR' }, async (h) => {
  const { page } = h;
  await h.open();
  const link = await page.evaluate(async () => {
    const payload = { format: 'cinv', version: 1, source: { site: 'motorobit', kind: 'order', url: '' }, items: [{ name: '91K 603 SMD Direnç - 10 Adet', qty: 10 }, { name: 'IRFZ44N - 55V 49A Mosfet - TO220', qty: 8 }] };
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return `component-inventory://import?d=${btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
  });
  // One send can reach the app more than once (seen on the owner's laptop): it is one review.
  h.state.deepLinks.push(link, link);
  await h.emit('deep-link-pending', null);
  await page.waitForSelector('.review', { timeout: 10_000 });
  h.state.deepLinks.push(link);
  await h.emit('deep-link-pending', null);
  await page.waitForTimeout(600);
  check('a repeated delivery of the same link is not queued', (await page.locator('.bg-snackbar', { hasText: 'başka bir liste bekliyor' }).count()) === 0);
  check('the review opens in Turkish', await page.locator('.review-head h2', { hasText: 'İnceleme' }).isVisible());
  check('the pack rule applies (10 x 10 = 100)', (await page.locator('.review-table tbody tr').first().locator('.why').innerText()).trim() === '100');
  check('html lang follows the language', (await page.evaluate(() => document.documentElement.lang)) === 'tr');

  // A list that arrives while a review is open waits its turn; a broken link is reported.
  const second = await page.evaluate(async () => {
    const payload = { format: 'cinv', version: 1, source: { site: 'robocombo', kind: 'order', url: '' }, items: [{ name: '2N2222 NPN Tip Transistör', code: '1905300001', qty: 2 }] };
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return `component-inventory://import?d=${btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
  });
  h.state.deepLinks.push('component-inventory://import?d=not-json', second);
  await h.emit('deep-link-pending', null);
  await page.locator('.bg-snackbar', { hasText: 'başka bir liste bekliyor' }).waitFor({ timeout: 8000 });
  check('a second list waits while a review is open', (await page.locator('.review-head h2').innerText()).includes('Motorobit'));
  await page.locator('.review-head').getByRole('button', { name: 'Vazgeç' }).click();
  await page.locator('.review-head h2', { hasText: 'Robocombo' }).waitFor({ timeout: 8000 });
  check('after Cancel the waiting list opens', true);
  check('the unreadable link is reported, not dropped silently', (await page.locator('.bg-snackbar', { hasText: 'okunamadı' }).count()) > 0);
  await page.locator('.review-head').getByRole('button', { name: 'Vazgeç' }).click();
  await page.waitForTimeout(800);
  check('after the last Cancel no review opens again', (await page.locator('.review').count()) === 0);
});

await scenario('a small window: notices never cover the import button, and repeats do not stack', { locale: 'en-US', viewport: { width: 960, height: 640 } }, async (h) => {
  const { page } = h;
  await h.open();
  for (let k = 0; k < 3; k++) {
    const payload = { format: 'cinv', version: 1, source: { site: 'motorobit', kind: 'order', url: '' }, items: [{ name: `NE555 Timer ${k}`, code: `NE555-${k}`, qty: k + 1 }] };
    h.state.deepLinks.push(`component-inventory://import?d=${Buffer.from(JSON.stringify(payload)).toString('base64url')}`);
    await h.emit('deep-link-pending', null);
    await page.waitForTimeout(150);
  }
  await page.waitForSelector('.review');
  check('two lists waiting give one notice, not two', await page.locator('.bg-snackbar', { hasText: 'waiting' }).count() === 1, `${await page.locator('.bg-snackbar').count()} notices`);
  await page.evaluate(() => { const el = document.querySelector('.review').closest('.view-body'); el.scrollTop = el.scrollHeight; });
  await page.waitForTimeout(200);
  const covered = await page.evaluate(() => {
    const b = document.querySelector('.review-apply .bg-btn').getBoundingClientRect();
    return [...document.querySelectorAll('.bg-snackbar')].map((e) => e.getBoundingClientRect())
      .filter((r) => !(r.right <= b.left || r.left >= b.right || r.bottom <= b.top || r.top >= b.bottom)).length;
  });
  check('scrolled to the end, no notice covers the import button', covered === 0, `${covered} covering`);
  const stackLeft = await page.locator('.snackbars').evaluate((el) => el.getBoundingClientRect().left);
  check('notices start at the edge of a page without the categories', stackLeft >= 8 && stackLeft <= 24, `${Math.round(stackLeft)} px`);
  await page.locator('.nav-item').first().click();
  const gap = await page.evaluate(() => document.querySelector('.snackbars').getBoundingClientRect().left - document.querySelector('.sidebar').getBoundingClientRect().right);
  check('and just past the categories where they are shown', gap >= 0 && gap <= 24, `${Math.round(gap)} px`);
});

await scenario('import: a plain JSON list of parts (an export, not from the extension)', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const file = path.join(h.state.outDir, 'component inventory.json');
  fs.writeFileSync(file, JSON.stringify([
    { part_code: '1N4007', category: 'Diodes', subcategory: 'Rectifier - Standard', quantity: 136, package: 'DO-41', location: 'Kutu 1', voltage_max: 1000, datasheet_url: null, created_at: '2026-09-26 16:37:44' },
    { part_code: 'BC547', category: 'Transistors', subcategory: 'BJT NPN', quantity: 48, package: 'TO-92', location: '', attributes: { hfe: '110' } },
  ], null, 2));
  await h.open();
  await page.getByRole('button', { name: 'Import', exact: true }).first().click();
  await page.setInputFiles('input[type=file]', file);
  await page.waitForSelector('.review', { timeout: 10_000 });
  const counts = await page.locator('.review-table tbody tr .why').allInnerTexts();
  check('a plain JSON list opens the review with every line', counts.map((s) => s.trim()).join(',') === '136,48', counts.join(','));
  await page.getByRole('button', { name: /Import 2 lines/ }).click();
  await page.getByRole('heading', { name: 'Imported' }).waitFor({ timeout: 15_000 });
  const parts = Object.fromEntries((await h.call('list_components', {})).map((c) => [c.part_code, `${c.quantity} ${c.category} ${c.location}`.trim()]));
  check('the parts arrive with count, category and storage place', parts['1N4007'] === '136 Diodes Kutu 1' && parts.BC547 === '48 Transistors', JSON.stringify(parts));
});

finish('import');
