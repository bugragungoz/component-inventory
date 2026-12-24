// The inventory table: the order of its rows, its place and focus while the list changes, and what small windows show.
import { check, finish, part, scenario } from '../scenario.mjs';

const codes = (h) => h.page.locator('.tr .code-cell').allInnerTexts().then((l) => l.map((t) => t.trim()).join(', '));
const place = (h) => h.page.locator('.table').evaluate((el) => el.scrollTop);
const scrollTo = async (h, top) => { await h.page.locator('.table').evaluate((el, y) => { el.scrollTop = y; }, top); await h.page.waitForTimeout(150); };
/** The row that has the focus (its part code), or what else has it. */
const focus = (h) => h.page.evaluate(() => {
  const el = document.activeElement;
  return el?.closest('.tr')?.querySelector('.code-cell').textContent.trim() ?? (el?.id || el?.getAttribute('aria-label') || el?.textContent.trim().slice(0, 30) && `${el.tagName} ${el.textContent.trim().slice(0, 30)}` || el?.tagName);
});
const many = async (h, n) => { for (let i = 1; i <= n; i++) await h.call('save_component', { component: part(`P-${String(i).padStart(3, '0')}`, { category: 'ICs', location: 'Kutu 1' }) }); };
const sortBy = async (h, label) => { await h.page.locator('.th-sort', { hasText: label }).click(); await h.page.waitForTimeout(120); return codes(h); };

await scenario('columns with values are sorted by size', { locale: 'tr-TR' }, async (h) => {
  const { page } = h;
  const own = await h.call('save_custom_column', { column: { id: null, col_label: 'Ağırlık', col_type: 'number', is_visible: true, order_index: 0 } });
  const parts = [['220', '10', '0,7'], ['150k', '1,25', '0.55'], ['10k', '1,5', '1.1'], ['4k7', '0,5', '0,25'], ['5m', '0,25', '']];
  for (const [resistance, weight, vf] of parts) await h.call('save_component', { component: part(`R-${resistance}`, { category: 'Diodes', resistance, custom_fields: { [own.col_key]: weight }, attributes: { vf } }) });
  await h.call('update_settings', { patch: { table_columns: [{ key: 'part_code', visible: true }, { key: 'resistance', visible: true }, { key: own.col_key, visible: true }] } });
  await h.open();
  check('values: 5m, 220, 4k7, 10k, 150k', (await sortBy(h, 'Değer')) === 'R-5m, R-220, R-4k7, R-10k, R-150k', await codes(h));
  check('and the other way round', (await sortBy(h, 'Değer')) === 'R-150k, R-10k, R-4k7, R-220, R-5m', await codes(h));
  check('a number column of the owner: 0,25, 0,5, 1,25, 1,5, 10', (await sortBy(h, 'Ağırlık')) === 'R-5m, R-4k7, R-150k, R-10k, R-220', await codes(h));
  await page.locator('.tree-row', { hasText: 'Diyotlar' }).click();
  check('a parameter, with the part that has none at the end', (await sortBy(h, 'V_F')) === 'R-4k7, R-150k, R-220, R-10k, R-5m', await codes(h));
});

await scenario('small numbers are shown as they are stored', { locale: 'tr-TR' }, async (h) => {
  const { page } = h;
  await h.call('save_component', { component: part('RC0201', { power_rating: 0.0625, current_max: 0.0004, voltage_max: 0.7, unit_price: 0.00385 }) });
  await h.call('update_settings', { patch: { table_columns: ['part_code', 'power_rating', 'current_max', 'voltage_max', 'unit_price'].map((key) => ({ key, visible: true })) } });
  await h.open();
  const row = (await page.locator('.tr').first().innerText()).replace(/\s+/g, ' ');
  check('in the table', ['0,0625 W', '0,0004 A', '0,7 V', '0,00385'].every((v) => row.includes(v)), row);
  await page.locator('.tr .code-cell').first().click();
  const facts = (await page.locator('.detail-panel .kv-list').first().innerText()).replace(/\s+/g, ' ');
  check('and in the detail panel', ['0,0625 W', '0,0004 A', '0,7 V', '0,00385'].every((v) => facts.includes(v)), facts);
});

await scenario('the table keeps its place and the focus while parts go and come', { locale: 'tr-TR' }, async (h) => {
  const { page } = h;
  await many(h, 90);
  await h.open();
  const settle = () => page.waitForTimeout(350);
  await scrollTo(h, 1200);
  await page.locator('[data-row="40"]').focus();
  await page.keyboard.press('Delete');
  await page.locator('[data-confirm]').click();
  await settle();
  check('a deletion with the keyboard leaves the table where it was', (await place(h)) === 1200, `${await place(h)}`);
  check('and the focus goes to the part that took the place', (await focus(h)) === 'P-042', await focus(h));
  await page.locator('.snackbar-action').click();
  await settle();
  check('Undo leaves the table where it was', (await place(h)) === 1200 && (await h.call('list_components', {})).length === 90, `${await place(h)}`);
  check('and the focus goes back to the row', (await focus(h)) === 'P-042', await focus(h));

  const row = page.locator('.tr', { hasText: 'P-045' });
  await row.hover();
  await row.locator('.td-actions button').nth(1).click();
  await page.locator('[data-confirm]').click();
  await settle();
  check('the same after a deletion with the mouse', (await place(h)) === 1200 && (await focus(h)) === 'P-046', `${await place(h)}, ${await focus(h)}`);

  await page.keyboard.press('Control+n');
  await page.locator('#edit-form input').first().fill('P-000');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.bg-dialog', { state: 'detached' });
  await settle();
  check('a new part leaves the table where it was, with the focus', (await place(h)) === 1200 && (await focus(h)) === 'P-046', `${await place(h)}, ${await focus(h)}`);

  await page.locator('.tr', { hasText: 'P-043' }).locator('input[type=checkbox]').click();
  await page.locator('.selection-bar').getByRole('button', { name: 'Seçimi kaldır' }).click();
  await settle();
  check('the selection bar gives the focus back when it goes', /^P-/.test(await focus(h)), await focus(h));

  await page.fill('#inventory-search', 'P-0');
  await settle();
  check('a search starts at the top', (await place(h)) === 0, `${await place(h)}`);
  await scrollTo(h, 800);
  await page.locator('.tree-row', { hasText: 'Entegre' }).click();
  await settle();
  check('and so does a category, also when it has as many parts', (await place(h)) === 0, `${await place(h)}`);
});

await scenario('the detail panel gives the focus back to the table', { locale: 'tr-TR' }, async (h) => {
  const { page } = h;
  await many(h, 60);
  await h.open();
  const panel = page.locator('.detail-panel');
  const settle = () => page.waitForTimeout(300);
  await scrollTo(h, 700);
  await page.locator('.tr', { hasText: 'P-025' }).locator('.code-cell').click();
  await panel.getByRole('button', { name: 'Düzenle' }).click();
  await page.keyboard.press('Escape');
  check('Escape closes the form and not the panel under it', (await page.locator('.bg-dialog').count()) === 0 && await panel.isVisible());
  await page.keyboard.press('Escape');
  await settle();
  check('the next Escape closes the panel, and its part has the focus', !(await panel.isVisible()) && (await focus(h)) === 'P-025', await focus(h));
  await page.keyboard.press('Enter');
  await panel.getByRole('button', { name: 'Kapat' }).click();
  await settle();
  check('the same with the button', !(await panel.isVisible()) && (await focus(h)) === 'P-025' && (await place(h)) === 700, `${await focus(h)}, ${await place(h)}`);

  await page.keyboard.press('Enter');
  await panel.getByRole('button', { name: 'Sil', exact: true }).click();
  await page.locator('[data-confirm]').click();
  await settle();
  check('a deletion in the panel leads to the next part', (await focus(h)) === 'P-026' && (await place(h)) === 700, `${await focus(h)}, ${await place(h)}`);
});

await scenario('Escape closes only what lies on top', { locale: 'tr-TR' }, async (h) => {
  const { page } = h;
  await many(h, 3);
  await h.open();
  const panel = page.locator('.detail-panel');
  await page.locator('.tr .code-cell').first().click();
  await panel.waitFor();
  await page.locator('.toolbar').getByRole('button', { name: 'Diğer işlemler' }).click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check('a menu goes, the detail panel stays', (await page.locator('[role=menu]').count()) === 0 && await panel.isVisible() && (await focus(h)) === 'Diğer işlemler', await focus(h));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check('the next Escape closes the panel', !(await panel.isVisible()));
});

await scenario('Tab reaches the rows in view after scrolling with the mouse', { locale: 'tr-TR' }, async (h) => {
  const { page } = h;
  await many(h, 90);
  await h.open();
  await page.locator('.tr').first().hover();
  await page.mouse.wheel(0, 1300);
  await page.waitForTimeout(400);
  const top = await place(h);
  await page.locator('.th-sort').last().focus();
  await page.keyboard.press('Tab');
  await page.waitForTimeout(150);
  const at = await page.evaluate(() => ({ row: document.activeElement.matches('.tr'), i: Number(document.activeElement.dataset.row) }));
  check('the next stop after the header is a row in view', top > 1000 && at.row && at.i * 36 >= top && at.i * 36 < top + 300 && (await place(h)) === top, `scrolled to ${top} and ${await place(h)}, row ${at.i}, ${await focus(h)}`);
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(100);
  check('from where the arrows go on', (await page.evaluate(() => Number(document.activeElement.dataset.row))) === at.i + 1);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Tab');
  check('then comes the check box of this row', (await page.evaluate(() => document.activeElement.type)) === 'checkbox' && /^P-/.test(await focus(h)), await focus(h));
  await page.keyboard.press('Tab');
  check('and then what follows the table', !(await page.evaluate(() => !!document.activeElement.closest('.table'))), await focus(h));

  await page.locator('#inventory-search').focus();
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(100);
  check('the arrow down in the search box leads to a row in view', (await page.evaluate(() => Number(document.activeElement.dataset.row))) * 36 >= top && (await place(h)) === top, await focus(h));
});

const LONG = 'LM2596 Ayarlanabilir Voltaj Regülatör Kartı (1.25-30V) Ekranlı ve Soğutuculu Model';
for (const [size, width, height, panel] of [['960 x 600', 960, 600, false], ['1440 x 900 with the detail panel', 1440, 900, true], ['200 percent zoom', 720, 450, false]]) {
  await scenario(`a long part name at ${size}`, { locale: 'tr-TR', viewport: { width, height } }, async (h) => {
    const { page } = h;
    await h.call('save_component', { component: part(LONG, { category: 'Modules & Dev Boards', subcategory: 'Power Modules', quantity: 1250, package: 'Kart 43x21 mm', location: 'Çekmece 4', description: 'Ayarlanabilir düşürücü regülatör kartı, ekranlı' }) });
    await many(h, 40);
    await h.call('update_settings', { patch: { table_columns: ['part_code', 'category', 'subcategory', 'quantity', 'description', 'package', 'location', 'manufacturer', 'mpn'].map((key) => ({ key, visible: true })) } });
    await h.open();
    const row = page.locator('.tr', { hasText: 'LM2596' });
    if (panel) await row.locator('.code-cell').click();
    await row.hover();
    await page.waitForTimeout(250);
    const seen = () => row.evaluate((el) => {
      const table = el.closest('.table').getBoundingClientRect();
      const whole = (sel) => {
        const node = el.querySelector(sel);
        const r = node.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return r.left >= table.left && r.right <= table.right && node.contains(top) | top?.contains(node);
      };
      const cut = [...el.querySelectorAll('.td')].filter((td) => td.scrollWidth > td.clientWidth + 1).map((td) => td.textContent.trim());
      const silent = [...el.querySelectorAll('.truncate, .bg-badge')].filter((x) => x.scrollWidth > x.clientWidth && !x.title).map((x) => x.textContent.trim());
      return { code: whole('.code-cell .truncate'), count: whole('.qty'), buttons: whole('.td-actions button:last-child'), check: whole('.checkbox'), cut, silent };
    });
    const at = await seen();
    check('the check box, the code, the count and the buttons are in view', at.code && at.count && at.buttons && at.check, JSON.stringify(at));
    await page.locator('.table').evaluate((el) => { el.scrollLeft = 5000; });
    await page.waitForTimeout(150);
    const end = await seen();
    check('and stay there while the table scrolls sideways', end.code && end.count && end.buttons && end.check, JSON.stringify(end));
    check('what is cut ends with a sign and has a tooltip', !at.cut.length && !at.silent.length, [...at.cut, ...at.silent].join(' | '));
    if (process.env.CINV_SHOTS) await page.screenshot({ path: `${process.env.CINV_SHOTS}/table-${width}.png` });
  });
}

await scenario('the panel of a part that a restored backup does not have closes', { locale: 'tr-TR' }, async (h) => {
  const { page } = h;
  await h.call('save_component', { component: part('ESKI-1') });
  await h.call('create_backup', { reason: 'manual', label: 'manual' });
  await h.call('save_component', { component: part('YENI-1') });
  await h.open();
  await page.locator('.tr', { hasText: 'YENI-1' }).click();
  await page.locator('.nav-item').nth(3).click();
  await page.locator('.row-actions button', { hasText: 'yükle' }).last().click();
  await page.locator('.bg-dialog-actions button').last().click();
  await page.waitForTimeout(500);
  await page.locator('.nav-item').nth(0).click();
  await page.locator('.tr').first().waitFor();
  const [room, table] = await page.evaluate(() => ['.inventory-body', '.table'].map((s) => document.querySelector(s).clientWidth));
  check('the table has the whole width again', room - table < 20, `${table} of ${room} px`);
});

await scenario('rows that scroll into view take over the elements of those that left, but not their state', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await many(h, 200);
  await h.open();
  await page.locator('.tr').first().waitFor();
  await page.locator('.td-check').nth(1).click();
  await page.locator('.tr').nth(2).focus();
  await page.evaluate(() => { for (const el of document.querySelectorAll('.tr')) el.old = true; });
  await scrollTo(h, 80 * 36);
  const rows = await page.locator('.tr').evaluateAll((l) => l.map((el) => ({
    old: !!el.old, code: el.querySelector('.code-cell').textContent.trim(), at: Number(el.dataset.row) + 1, ticked: el.querySelector('input').checked || el.classList.contains('is-selected'),
    named: el.querySelector('.td-actions button').getAttribute('aria-label'), focus: el.contains(document.activeElement) && document.activeElement !== el,
  })));
  check('most rows are not built again', rows.filter((r) => r.old).length > rows.length / 2, `${rows.filter((r) => r.old).length} of ${rows.length}`);
  check('every row shows its own part', rows.every((r) => Number(r.code.slice(2)) === r.at && r.named.includes(r.code)));
  check('no tick comes along', rows.every((r) => !r.ticked) && (await page.locator('.selection-bar').innerText()).includes('1 '));
  const f = await focus(h);
  check('the focus goes to the first row in view, not along with the elements', f === 'P-081', f);
  await scrollTo(h, 0);
  check('the ticked part is still ticked', await page.locator('.tr', { hasText: 'P-002' }).locator('input').isChecked());
});

await scenario('a part that moves away by its new code leaves the table and the focus in place', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await many(h, 60);
  await h.open();
  await page.locator('.td-actions button').first().click();
  await page.fill('#edit-part-code', 'Z-999');
  await page.locator('.bg-dialog-actions button[type="submit"]').click();
  await page.waitForSelector('#edit-form', { state: 'detached' });
  await page.waitForTimeout(200);
  check('the table does not scroll', (await place(h)) === 0, String(await place(h)));
  check('the focus is in the table', (await focus(h)) === 'P-002', await focus(h));
});

finish('inventory-table');
