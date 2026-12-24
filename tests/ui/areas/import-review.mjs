// The review of an import: what it promises before the button is pressed, what is written, and what is left afterwards.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../harness.mjs';
import { check, confirmDialog, finish, part, scenario } from '../scenario.mjs';

const counts = async (h) => Object.fromEntries((await h.call('list_components', {})).map((c) => [c.part_code, c.quantity]));
const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
const openImport = (h) => h.page.locator('.nav-item', { hasText: 'Import' }).click();
const line = (h, code) => h.page.locator('.review-table tbody tr', { has: h.page.getByLabel(`Import ${code}`, { exact: true }) });
const units = (h, code) => line(h, code).locator('.col-units input');
const mode = (h, name) => h.page.locator('.mode-choice .choice', { hasText: name }).locator('input').check();
const apply = (h) => h.page.locator('.review-apply .bg-btn');
const summary = async (h) => (await h.page.locator('.review-head p').innerText()).trim();

function file(h, name, text) {
  const f = path.join(h.state.outDir, name);
  fs.writeFileSync(f, text);
  return f;
}

async function review(h, ...files) {
  await openImport(h);
  await h.page.setInputFiles('input[type=file]', files);
  await h.page.waitForSelector('.review');
}

const link = (name, code, qty) => `component-inventory://import?d=${Buffer.from(JSON.stringify({ format: 'cinv', version: 1, source: { site: 'motorobit', kind: 'order', url: '' }, items: [{ name, code, qty }] })).toString('base64url')}`;

await scenario('import: a written list cannot be booked again, and the next one opens', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.call('save_component', { component: part('BC547B', { quantity: 48 }) });
  await h.open();
  await review(h, file(h, 'order.csv', 'Part Code;Quantity\nBC547B;50\nLM7805;10\n'));
  await apply(h).click();
  await page.getByRole('heading', { name: 'Imported' }).waitFor();
  await page.locator('.nav-item', { hasText: 'Inventory' }).click();
  await openImport(h);
  check('after another page there is the result, not the review', await page.locator('.review').count() === 0 && await page.getByRole('heading', { name: 'Imported' }).count() === 1);
  check('the stock was added once', same(await counts(h), { BC547B: 98, LM7805: 10 }), JSON.stringify(await counts(h)));
  await page.locator('.nav-item', { hasText: 'Inventory' }).click();
  h.state.deepLinks.push(link('NE555 Timer', 'NE555', 3));
  await h.emit('deep-link-pending', null);
  await page.locator('.review-head h2', { hasText: 'Motorobit' }).waitFor({ timeout: 5000 });
  check('the next list opens at once, with the last result above it', await page.locator('.done-strip', { hasText: 'order.csv' }).count() === 1);
});

await scenario('import: corrections, the mode and left out lines survive another page', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  await review(h, file(h, 'order.csv', 'Part Code;Description;Quantity;Link\nIRFZ44N;Mosfet;8;a\nKARGO;Shipping;1;b\n'));
  await units(h, 'IRFZ44N').fill('3');
  await units(h, 'IRFZ44N').press('Enter');
  await page.getByLabel('Import KARGO').uncheck();
  await mode(h, 'Set counts');
  await page.locator('.nav-item', { hasText: 'Inventory' }).click();
  await openImport(h);
  const state = async () => [await units(h, 'IRFZ44N').inputValue(), await page.getByLabel('Import KARGO').isChecked(), await page.locator('.mode-choice input').nth(1).isChecked()].join();
  check('they are there after a visit to the inventory', await state() === '3,false,true', await state());
  await page.locator('.mapper summary').click();
  await page.getByLabel('Field for column Link').selectOption('notes');
  await page.waitForTimeout(300);
  check('and after another column got a field', await state() === '3,false,true', await state());
  await page.locator('.review-head').getByRole('button', { name: 'Cancel' }).click();
  check('Cancel asks before they are dropped', (await confirmDialog(h).innerText()).includes('2 lines'));
  await confirmDialog(h).locator('[data-cancel]').click();
  check('and keeps the review when the answer is no', await page.locator('.review').count() === 1);
});

await scenario('import: another field for a column keeps the packs of the shop', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  await review(h, path.join(ROOT, 'test-fixtures', 'orders', 'pdf', 'motorobit-order.pdf'));
  const column = page.locator('.mapper-row select').last();
  if (!await column.isVisible()) await page.locator('.mapper summary').click();
  await column.selectOption('notes');
  await page.waitForTimeout(300);
  check('13 lines are still 635 pieces', (await summary(h)).startsWith('13 lines · 635 pieces'), await summary(h));
});

await scenario('import: zero is a count, an empty cell is not', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  for (const [c, q] of [['BC547B', 48], ['LM7805', 7], ['NE555P', 15], ['OTHER', 4]]) await h.call('save_component', { component: part(c, { quantity: q }) });
  await h.open();
  await review(h, file(h, 'count.csv', 'Part Code;Quantity\nBC547B;0\nLM7805;3\nNE555P;\n'));
  check('"Add to stock" does not count a line that adds nothing', (await summary(h)).startsWith('1 line · 3 pieces'), await summary(h));
  check('it says why', (await line(h, 'BC547B').innerText()).includes('nothing is added'));
  check('an empty count is said to be empty', (await line(h, 'NE555P').innerText()).includes('The count is empty'));
  await mode(h, 'Set counts');
  check('the stock now and afterwards is on the line', (await line(h, 'BC547B').locator('.col-stock').innerText()).trim() === '48' && (await line(h, 'BC547B').locator('.col-after').innerText()).trim() === '0');
  await mode(h, 'Replace everything');
  const removed = (await page.locator('.review-removed li').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
  check('"Replace everything" lists the parts that go, before the button', removed.length === 2 && removed[0].startsWith('NE555P') && removed[1].startsWith('OTHER'), removed.join(' / '));
  await mode(h, 'Set counts');
  await apply(h).click();
  await page.getByRole('heading', { name: 'Imported' }).waitFor();
  check('"Set counts" sets a part to 0 and leaves the empty line alone', same(await counts(h), { BC547B: 0, LM7805: 3, NE555P: 15, OTHER: 4 }), JSON.stringify(await counts(h)));
});

await scenario("import: the app's own exports come back complete", { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const { col_key: key } = await h.call('save_custom_column', { column: { id: null, col_label: 'Box colour', col_type: 'text', is_visible: true, order_index: 0 } });
  const mine = [
    part('10K', { quantity: 200, mpn: 'RC0805FR-0710KL', category: 'Resistors', subcategory: 'SMD', location: 'Drawer A', resistance: '10k', tolerance: '1%', power_rating: 0.25, unit_price: 0.0125, custom_fields: { [key]: 'red' } }),
    part('-12V modul', { quantity: 4, category: 'Modules', description: 'my own words', manufacturer: 'Mean Well', attributes: { v_out: '12' } }),
    part('8681234567890', { quantity: 100, category: 'LEDs' }),
    part('BC547', { quantity: 0, category: 'Transistors', package: 'SOT-23', manufacturer: 'Nexperia', datasheet_url: 'https://example.org/mine.pdf' }),
  ];
  for (const c of mine) await h.call('save_component', { component: c });
  /** What the owner wrote and does not find again. A suggestion may fill a field that is empty. */
  const lost = async () => {
    const now = Object.fromEntries((await h.call('list_components', {})).map((c) => [c.part_code, c]));
    return [
      ...mine.flatMap((c) => Object.entries(c).filter(([k, v]) => v !== '' && v !== null && JSON.stringify(now[c.part_code]?.[k]) !== JSON.stringify(v)).map(([k]) => `${c.part_code}.${k}`)),
      ...Object.keys(now).filter((code) => !mine.some((c) => c.part_code === code)),
    ];
  };
  await h.open();
  for (const format of ['csv', 'xlsx', 'json']) {
    await h.call('export_to_path', { format, path: path.join(h.state.outDir, `own.${format}`) });
    for (const m of ['Set counts', 'Replace everything']) {
      await review(h, path.join(h.state.outDir, `own.${format}`));
      await mode(h, m);
      const head = await summary(h);
      await apply(h).click();
      if (m === 'Replace everything') await confirmDialog(h).locator('[data-confirm]').click();
      await page.getByRole('heading', { name: 'Imported' }).waitFor();
      const changed = await lost();
      check(`${format}, ${m}: 4 lines, 304 pieces, and nothing is lost or new`, head.startsWith('4 lines · 304 pieces') && !changed.length, `${head} ${changed.join(', ')}`);
      await page.getByRole('button', { name: 'Import another file' }).click();
    }
  }
});

await scenario('import: a stock count leaves the fields of a part alone, and a corrected code takes nothing from the wrong one', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const own = { quantity: 5, category: 'Mechanical', package: 'SOT-23', manufacturer: 'Nexperia', description: 'my own words' };
  await h.call('save_component', { component: part('BC547', own) });
  await h.open();
  await review(h, file(h, 'count.csv', 'Part Code,Quantity\nBC547,50\nIRFZ44N,2\n'));
  await line(h, 'IRFZ44N').locator('.col-code input').fill('ZX-CUSTOM-99');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(300);
  await mode(h, 'Set counts');
  await apply(h).click();
  await page.getByRole('heading', { name: 'Imported' }).waitFor();
  const parts = Object.fromEntries((await h.call('list_components', {})).map((c) => [c.part_code, c]));
  check('only the count of the known part changed', Object.entries({ ...own, quantity: 50 }).every(([k, v]) => parts.BC547[k] === v), JSON.stringify(parts.BC547).slice(0, 300));
  const z = parts['ZX-CUSTOM-99'];
  check('the new code has nothing of the old one', z && !z.mpn && !z.datasheet_url && z.category !== 'Transistors', JSON.stringify(z)?.slice(0, 300));
});

await scenario('import: a line that the database would refuse is marked before', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  const refs = Array.from({ length: 48 }, (_, i) => `C${i + 100}`).join(' ');
  await review(h, file(h, 'bom.csv', `Part Code;Quantity\n${refs};48\nNE555;1500000\nLM358;2\n`));
  check('a code or a count over the limit is not imported', (await summary(h)).startsWith('1 line · 2 pieces') && (await summary(h)).includes('2 lines cannot be imported'), await summary(h));
  const said = await page.locator('.review-table').innerText();
  check('both lines say why', said.includes('at most 128 characters') && said.includes('at most 999,999 pieces'));
  await apply(h).click();
  await page.getByRole('heading', { name: 'Imported' }).waitFor();
  check('the good line is written', same(await counts(h), { LM358: 2 }), JSON.stringify(await counts(h)));
});

await scenario('import: the box above the list changes only the lines that are shown', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  await review(h, file(h, 'a.csv', 'Part Code;Quantity\nNE555;10\nLM358;5\nBC547;iki\nTL072;2,5\n'));
  await page.getByLabel('Import NE555').uncheck();
  await page.getByRole('tab', { name: /To check/ }).click();
  const box = page.locator('.review-table thead input[type=checkbox]');
  await box.click();
  await page.getByRole('tab', { name: /^All/ }).click();
  const on = await page.locator('.review-table tbody input[type=checkbox]').evaluateAll((els) => els.map((e) => e.checked).join());
  check('the lines of the other tab keep their state', on === 'false,true,false,false', on);
  await page.getByRole('tab', { name: /To check/ }).click();
  await units(h, 'TL072').focus();
  await page.keyboard.press('Tab');
  check('leaving a count unchanged keeps its question', (await line(h, 'TL072').innerText()).includes('not a whole number'));
});

for (const [width, height] of [[1440, 900], [960, 600]]) {
  await scenario(`import: with 30 lines the button is in view at ${width} x ${height}`, { locale: 'de-DE', viewport: { width, height } }, async (h) => {
    await h.open();
    await h.page.locator('.nav-item').nth(2).click();
    await h.page.setInputFiles('input[type=file]', file(h, 'a.csv', `Teilecode;Menge;Beschreibung\n${Array.from({ length: 30 }, (_, i) => `R-${i};${i + 1};Widerstand`).join('\n')}\n`));
    await h.page.waitForSelector('.review');
    const box = await apply(h).boundingBox();
    check('without scrolling', box && box.y >= 0 && box.y + box.height <= height && box.x + box.width <= width, JSON.stringify(box));
    const wide = await h.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('and nothing is wider than the window', wide <= 0, `${wide} px`);
  });
}

await scenario('import: several files open one after another', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  await review(h, file(h, 'order-1.csv', 'Part Code;Quantity\nLM358;5\n'), file(h, 'order-2.csv', 'Part Code;Quantity\nNE555;7\n'));
  check('the first says that one more waits', (await page.locator('.review').innerText()).includes('1 more list is waiting'));
  await apply(h).click();
  await page.locator('.review-head h2', { hasText: 'order-2.csv' }).waitFor({ timeout: 5000 });
  await apply(h).click();
  await page.getByRole('heading', { name: 'Imported' }).waitFor();
  check('both are written', same(await counts(h), { LM358: 5, NE555: 7 }), JSON.stringify(await counts(h)));
  await page.getByRole('button', { name: 'Import another file' }).click();
  await review(h, path.join(h.state.outDir, 'order-1.csv'));
  await page.locator('.review', { hasText: 'already came in' }).waitFor({ timeout: 5000 });
  check('the same list again is pointed out', true);
});

await scenario('import: undo says what it will do, and names every part it kept', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  const codes = Array.from({ length: 8 }, (_, i) => `ZX-${i}`);
  await review(h, file(h, 'a.csv', `Part Code;Quantity\n${codes.map((c) => `${c};5`).join('\n')}\nGONE-1;2\n`));
  await apply(h).click();
  await page.getByRole('heading', { name: 'Imported' }).waitFor();
  for (const c of (await h.call('list_components', {})).filter((x) => x.part_code.startsWith('ZX-'))) await h.call('save_component', { component: { ...c, notes: 'mine' } });
  await page.getByRole('button', { name: 'Undo import' }).click();
  await page.locator('.undo-text').waitFor();
  const asked = await page.locator('.undo-text').innerText();
  check('the question names what goes and all 8 parts that stay', asked.includes('New parts removed: 1') && codes.every((c) => asked.includes(c)), asked);
  check('nothing has happened yet', Object.keys(await counts(h)).length === 9);
  await confirmDialog(h).locator('[data-confirm]').click();
  await page.getByRole('heading', { name: 'Import undone' }).waitFor();
  const said = await page.locator('.view-body').innerText();
  check('the page says the same, not that all is as before', codes.every((c) => said.includes(c)) && !said.includes('back to how it was'), said.slice(0, 200));
  check('and it is what happened', Object.keys(await counts(h)).sort().join() === codes.join(), JSON.stringify(await counts(h)));
});

/** A PDF of one picture without a text layer, as a scanner makes it, or of some HTML around the picture. */
async function scan(h, html = (picture) => picture) {
  const paper = await h.page.context().newPage();
  await paper.setContent('<canvas width="600" height="800"></canvas>');
  const picture = await paper.evaluate(() => {
    const c = document.querySelector('canvas');
    const g = c.getContext('2d');
    g.fillText('LM358DR', 40, 120);
    return c.toDataURL('image/png');
  });
  await paper.setContent(html(`<img src="${picture}">`));
  const f = path.join(h.state.outDir, 'scan.pdf');
  await paper.pdf({ path: f });
  await paper.close();
  return f;
}

await scenario('import: a scanned page is read by the system, and every line has to be checked', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  const f = await scan(h);
  await openImport(h);
  await page.setInputFiles('input[type=file]', f);
  await page.getByText('no text could be recognized').waitFor({ timeout: 15_000 });
  check('without text recognition it says that the PDF is a picture', true);
  const word = (text, x, y) => [{ text, x, y, w: text.length * 24, h: 34 }];
  h.state.recognized = {
    width: 2480, height: 3500, angle: 0,
    lines: [word('Code', 100, 400), word('Quantity', 1200, 400), word('LM358DR', 100, 500), word('5', 1200, 500), word('NE555P', 100, 600), word('12', 1200, 600)],
  };
  await review(h, f);
  check('the picture of the page went to the system as PNG', h.state.scannedPage?.subarray(1, 4).toString() === 'PNG');
  check('the lines are read', await units(h, 'LM358DR').inputValue() === '5' && await units(h, 'NE555P').inputValue() === '12');
  const said = await page.locator('.review').innerText();
  check('the review says that lines may be missing', said.includes('Lines may be missing'));
  check('every line is to be checked', (await page.getByRole('tab', { name: /check/i }).innerText()).includes('2'), await page.getByRole('tab', { name: /check/i }).innerText());
});

await scenario('import: a count typed right after another one is not lost', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  const f = path.join(h.state.outDir, 'quick.csv');
  fs.writeFileSync(f, 'Part Code,Quantity\nLM358,9\n');
  await review(h, f);
  for (const field of ['units', 'pack']) {
    await page.locator(`.col-${field} input`).evaluate(async (el) => {
      for (const v of ['3', '4']) {
        el.value = v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        // Only the drawing of the new line lies between this and the next key.
        await new Promise((done) => { setTimeout(done, 0); });
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await new Promise((done) => { setTimeout(done, 0); });
      }
    });
  }
  await page.waitForTimeout(200);
  check('the last count and pack stand', (await summary(h)).startsWith('1 line · 16 pieces'), await summary(h));
});

await scenario('import: reading a scan can be stopped, and the next file opens', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  const f = await scan(h);
  h.state.recognized = new Promise(() => {});
  const next = path.join(h.state.outDir, 'next.csv');
  fs.writeFileSync(next, 'Part Code,Quantity\nLM358,9\n');
  await page.locator('.nav-item', { hasText: 'Import' }).click();
  await page.setInputFiles('input[type=file]', [f, next]);
  await page.getByText('Reading scan.pdf').waitFor();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('heading', { name: 'Review: next.csv' }).waitFor();
  check('a stopped file is no error', !(await page.locator('.review').innerText()).includes('scan.pdf'));
});

await scenario('import: a page that is a picture between pages of text is read or named', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  const table = '<table width="600"><tr><th>Part Code</th><th>Quantity</th></tr><tr><td>LM358DR</td><td>5</td></tr><tr><td>BC547B</td><td>7</td></tr></table>';
  const f = await scan(h, (picture) => `${table}<div style="break-before: page">${picture}</div><div style="break-before: page; height: 10px"></div>`);
  await review(h, f);
  const notes = async () => (await page.locator('.review').innerText()).split('\n').filter((l) => /^Pages/.test(l)).join(' ');
  const checks = async () => (await page.getByRole('tab', { name: /check/i }).innerText()).replace(/\D/g, '');
  check('without text recognition the page is named, and the empty one is not', /could not be read.*: 2\./.test(await notes()), await notes());
  check('the lines of the other page are there', (await summary(h)).startsWith('2 lines · 12 pieces') && await checks() === '0', await summary(h));
  await page.getByRole('button', { name: 'Cancel' }).click();
  const word = (text, x, y) => [{ text, x, y, w: text.length * 24, h: 34 }];
  h.state.recognized = {
    width: 2480, height: 3500, angle: 0,
    lines: [word('Part Code', 100, 400), word('Quantity', 1200, 400), word('NE555P', 100, 500), word('12', 1200, 500)],
  };
  await review(h, f);
  check('with it the lines of the picture are there and only they are to be checked', (await summary(h)).startsWith('3 lines · 24 pieces') && await checks() === '1', await summary(h));
  check('the review says which page was a picture', /pictures: 2\. Their text/.test(await notes()), await notes());
});

await scenario('import: a history that cannot be loaded says so', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const { call } = h.state.bridge;
  let broken = true;
  h.state.bridge.call = (cmd, args) => (cmd === 'list_imports' && broken ? Promise.reject({ code: 'database', detail: 'locked' }) : call(cmd, args));
  await h.open();
  await openImport(h);
  const history = page.locator('.import-history');
  await history.getByRole('button', { name: 'Try again' }).waitFor({ timeout: 5000 });
  check('it does not say that there are none', !(await history.innerText()).includes('No imports yet'));
  broken = false;
  await history.getByRole('button', { name: 'Try again' }).click();
  await history.getByText('No imports yet').waitFor({ timeout: 5000 });
  check('"Try again" loads it', true);
});

finish('import-review');
