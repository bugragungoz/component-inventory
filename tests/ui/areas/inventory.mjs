// Parts: the table, the forms, search, categories and storage places.
import { check, confirmDialog, finish, part, rowFor, scenario } from '../scenario.mjs';

await scenario('parts: add, find, edit, delete with Cancel, undo', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  check('an empty inventory says what to do', await page.getByRole('heading', { name: 'No parts yet' }).isVisible());

  await page.keyboard.press('Control+n');
  await page.fill('#edit-part-code', 'DİRENÇ-10K');
  await page.getByLabel('Quantity', { exact: true }).fill('1.250');
  await page.getByRole('button', { name: 'Add part', exact: true }).last().click();
  check('a count with a group mark is read in the UI language (1.250 is not 1250 in English)', await page.locator('#edit-form [aria-invalid="true"]').count() === 1);
  await page.getByLabel('Quantity', { exact: true }).fill('1,250');
  await page.getByRole('button', { name: 'Add part', exact: true }).last().click();
  await page.waitForSelector('.tr');
  const stored = (await h.call('list_components', {}))[0];
  check('the new part is in the database with 1250 pieces', stored?.part_code === 'DİRENÇ-10K' && stored?.quantity === 1250, JSON.stringify(stored?.quantity));

  await page.fill('#inventory-search', 'direnc');
  check('search folds Turkish letters (direnc finds DİRENÇ)', await page.locator('.tr').count() === 1);
  await page.fill('#inventory-search', 'IRF540');
  check('a search with no match shows the empty state', await page.getByRole('heading', { name: 'No parts match' }).isVisible());
  await page.fill('#inventory-search', '');

  // A code that exists already offers to add the pieces to it.
  await page.keyboard.press('Control+n');
  await page.fill('#edit-part-code', 'DİRENÇ-10K');
  await page.getByLabel('Quantity', { exact: true }).fill('5');
  await page.getByRole('button', { name: 'Add part', exact: true }).last().click();
  await page.getByRole('button', { name: /Add to the existing part/ }).click();
  check('adding an existing code adds to its stock', (await h.call('list_components', {}))[0]?.quantity === 1255);

  // Edit, then Escape with changes asks first; Cancel keeps the dialog.
  await rowFor(h, 'DİRENÇ-10K').click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Description').fill('Changed');
  await page.keyboard.press('Escape');
  check('closing an edited form asks first', await confirmDialog(h).isVisible());
  await confirmDialog(h).locator('[data-cancel]').click();
  check('Keep editing keeps the form open', await page.locator('#edit-form').isVisible());
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.waitForSelector('#edit-form', { state: 'detached' });
  check('the edit is saved', (await h.call('list_components', {}))[0]?.description === 'Changed');

  // The stepper logs a movement.
  await page.getByRole('button', { name: 'Add one' }).click();
  await page.waitForTimeout(200);
  const detail = await h.call('get_component', { id: stored.id });
  check('the stepper adds one and logs it', detail.component.quantity === 1256 && detail.movements[0]?.reason === 'adjust');

  // Delete: Cancel must keep the part (B7, B8), Delete removes it, Undo brings it back with its id.
  await page.getByRole('button', { name: 'Delete', exact: true }).first().click();
  check('delete asks in the app', await confirmDialog(h).isVisible());
  check('the question focuses Cancel', await page.waitForFunction(() => document.activeElement?.hasAttribute('data-cancel'), null, { timeout: 2000 }).then(() => true, () => false));
  await confirmDialog(h).locator('[data-cancel]').click();
  await page.waitForTimeout(300);
  check('Cancel keeps the part', (await h.call('list_components', {})).length === 1);
  await page.getByRole('button', { name: 'Delete', exact: true }).first().click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check('Escape keeps the part', (await h.call('list_components', {})).length === 1);
  await page.getByRole('button', { name: 'Delete', exact: true }).first().click();
  await confirmDialog(h).locator('[data-confirm]').click();
  await page.waitForTimeout(300);
  check('Delete removes it', (await h.call('list_components', {})).length === 0);
  await page.locator('.snackbar-action', { hasText: 'Undo' }).click();
  await page.waitForTimeout(400);
  const back = await h.call('list_components', {});
  check('Undo restores it with the same id and stock', back[0]?.id === stored.id && back[0]?.quantity === 1256);
  check('window.confirm, alert and prompt were never called', (await page.evaluate(() => window.__blockingDialogs ?? [])).length === 0);
});

await scenario('keyboard: table navigation, shortcuts, focus', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.call('seed_components', { count: 50 });
  await h.open();
  await page.keyboard.press('/');
  // The search takes focus on the next animation frame.
  check('/ focuses the search', await page.waitForFunction(() => document.activeElement?.id === 'inventory-search', null, { timeout: 2000 }).then(() => true, () => false));
  const focusedRow = (n) => page.waitForFunction((r) => document.activeElement?.getAttribute('data-row') === r, String(n), { timeout: 2000 }).then(() => true, () => false);
  await page.keyboard.press('ArrowDown');
  check('ArrowDown from the search enters the table', await focusedRow(0));
  await page.keyboard.press('ArrowDown');
  await focusedRow(1);
  await page.keyboard.press('ArrowDown');
  check('arrows move between rows', await focusedRow(2));
  await page.keyboard.press('Enter');
  check('Enter opens the detail panel', await page.locator('.detail-panel h2', { hasText: 'PART-000002' }).waitFor({ timeout: 3000 }).then(() => true, () => false));
  await page.keyboard.press('?');
  check('? lists the shortcuts', await page.getByRole('dialog', { name: 'Keyboard shortcuts' }).waitFor({ timeout: 2000 }).then(() => true, () => false));
  await page.keyboard.press('Escape');
  check('Escape closes the dialog', await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 2000 }).then(() => true, () => false));
});

await scenario('a saved column order keeps the part code first and the count in view',{ locale: 'en-US', viewport: { width: 1440, height: 900 } }, async (h) => {
  const { page } = h;
  const long = 'LM2596 Ayarlanabilir Voltaj Regülatör Kartı (1.25-30V) ile uzun bir açıklama, gerçek envanterdeki gibi';
  await h.call('save_component', { component: part('LM2596-MODULE', { description: long, category: 'Modules' }) });
  // What the Columns dialog saves: the fixed columns (part code, quantity) are not in the list.
  await h.call('update_settings', { patch: { table_columns: [
    { key: 'category', visible: true }, { key: 'subcategory', visible: true }, { key: 'description', visible: true },
    { key: 'package', visible: true }, { key: 'voltage_max', visible: true },
  ] } });
  await h.open();
  const heads = await page.locator('.thead .th').allInnerTexts();
  check('the part code is the first column', heads.map((s) => s.trim()).filter(Boolean)[0] === 'Part code', heads.join(' | '));
  const fits = await page.evaluate(() => { const t = document.querySelector('.table'); return t.scrollWidth <= t.clientWidth + 1; });
  check('no sideways scrolling at 1440 px with a long description', fits);
  const qty = await page.locator('.thead .th', { hasText: 'Quantity' }).boundingBox();
  check('the quantity column is on screen', !!qty && qty.x + qty.width <= 1440, JSON.stringify(qty));
  // The sort chosen last time comes back at start.
  await h.call('save_component', { component: part('AAA-FIRST', { category: 'Resistors' }) });
  await h.call('update_settings', { patch: { table_sort: { column: 'category', direction: 'desc' } } });
  await h.open();
  const sortedBy = await page.locator('.th-sort .sort-icon.is-active').locator('xpath=..').innerText();
  check('the saved sort is restored at start', sortedBy.trim() === 'Category', sortedBy);
});

await scenario('storage places: put chosen parts in a box, then rename the box', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  for (const code of ['LM358', 'NE555', 'BC547']) await h.call('save_component', { component: part(code) });
  await h.open();
  await page.getByRole('checkbox', { name: 'Select LM358' }).check();
  await page.getByRole('checkbox', { name: 'Select NE555' }).check();
  await page.getByRole('button', { name: 'Move to storage place' }).click();
  await page.getByRole('dialog').getByLabel('Storage place').fill('Kutu 1');
  await page.getByRole('dialog').getByRole('button', { name: 'Move', exact: true }).click();
  await page.locator('.bg-snackbar', { hasText: 'are now in Kutu 1' }).waitFor({ timeout: 8000 });
  const places = async () => Object.fromEntries((await h.call('list_components', {})).map((c) => [c.part_code, c.location]));
  check('the two chosen parts are in Kutu 1, the third is not', JSON.stringify(await places()) === JSON.stringify({ BC547: '', LM358: 'Kutu 1', NE555: 'Kutu 1' }), JSON.stringify(await places()));
  check('the sidebar lists the new place with its count', (await page.locator('.tree-row', { hasText: 'Kutu 1' }).innerText()).includes('2'));
  await page.locator('.tree-line', { hasText: 'Kutu 1' }).hover();
  await page.getByRole('button', { name: 'Rename Kutu 1' }).click();
  await page.getByRole('dialog').getByLabel('New name').fill('Raf A / Kutu 1');
  await page.getByRole('dialog').getByRole('button', { name: 'Rename', exact: true }).click();
  await page.locator('.tree-row', { hasText: 'Raf A / Kutu 1' }).waitFor({ timeout: 8000 });
  const after = await places();
  check('renaming the box moves every part in it', after.LM358 === 'Raf A / Kutu 1' && after.NE555 === 'Raf A / Kutu 1' && after.BC547 === '', JSON.stringify(after));

  // Undo takes the owner back to where he was, not to a place that is gone.
  const undo = async (name) => {
    await page.locator('.bg-snackbar', { hasText: name }).getByRole('button', { name: 'Undo' }).click();
    await page.locator('.bg-snackbar', { hasText: 'undone' }).waitFor({ timeout: 5000 });
    await page.waitForTimeout(100);
  };
  await page.locator('.tree-row', { hasText: 'Raf A / Kutu 1' }).click();
  await page.getByRole('button', { name: 'Rename Raf A / Kutu 1' }).click();
  await page.getByRole('dialog').getByLabel('New name').fill('Raf B');
  await page.getByRole('dialog').getByRole('button', { name: 'Rename', exact: true }).click();
  await page.locator('.tree-row', { hasText: 'Raf B' }).waitFor({ timeout: 8000 });
  await undo('Raf B');
  const back = await places();
  check('Undo of a renamed box puts its parts back', back.LM358 === 'Raf A / Kutu 1' && back.NE555 === 'Raf A / Kutu 1', JSON.stringify(back));
  check('and the list still shows them', await page.locator('.tr').count() === 2, String(await page.locator('.tr').count()));
});

await scenario('editing a part in Turkish keeps every number nobody touched', { locale: 'tr-TR' }, async (h) => {
  const { page } = h;
  const numbers = { power_rating: 0.0625, unit_price: 0.0014, current_max: 0.00000002, voltage_max: 1000 };
  await h.call('save_component', { component: part('RC0402-10K', { category: 'Resistors', quantity: 1250, resistance: '10k', ...numbers }) });
  await h.open();
  const save = async (fill) => {
    await rowFor(h, 'RC0402-10K').click();
    await page.getByRole('button', { name: 'Düzenle', exact: true }).click();
    await fill();
    await page.getByRole('button', { name: 'Değişiklikleri kaydet' }).click();
    await page.waitForSelector('#edit-form', { state: 'detached' });
    return (await h.call('list_components', {}))[0];
  };
  const kept = (c) => Object.entries(numbers).filter(([k, v]) => c[k] !== v).map(([k, v]) => `${k} ${v} became ${c[k]}`);
  const noted = await save(() => page.locator('#edit-form textarea').last().fill('çekmece 3'));
  check('saving only a note changes no number (0,0625 W is not 625 W)', noted.notes === 'çekmece 3' && noted.quantity === 1250 && !kept(noted).length, kept(noted).join(', '));
  const priced = await save(() => page.getByLabel('Birim fiyat').fill('0,0725'));
  check('a price typed with a decimal comma is read as one', priced.unit_price === 0.0725, String(priced.unit_price));
});

await scenario('a category renamed into another one is taken apart again by Undo', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.call('save_component', { component: part('1N4148', { category: 'Diodes' }) });
  await h.call('save_component', { component: part('LED-RED', { category: 'LEDs' }) });
  await h.open();
  const categories = async () => (await h.call('list_components', {})).map((c) => `${c.part_code} ${c.category}`).sort().join(', ');
  const join = async () => {
    await page.locator('.tree-line', { hasText: 'Diodes' }).hover();
    await page.getByRole('button', { name: 'Rename Diodes' }).click();
    await page.getByRole('dialog').getByLabel('New name').fill('LEDs');
    await page.getByRole('dialog').getByRole('button', { name: 'Rename', exact: true }).click();
    await page.locator('.bg-snackbar', { hasText: '1 part moved to LEDs' }).waitFor({ timeout: 8000 });
  };
  const undo = () => page.locator('.bg-snackbar', { hasText: '1 part moved to LEDs' }).getByRole('button', { name: 'Undo' }).click();
  await join();
  check('both parts are LEDs after the rename', await categories() === '1N4148 LEDs, LED-RED LEDs', await categories());
  await undo();
  await page.locator('.tree-row', { hasText: 'Diodes' }).waitFor({ timeout: 8000 });
  check('Undo brings the two categories back', await categories() === '1N4148 Diodes, LED-RED LEDs', await categories());
  await page.locator('.tree-row', { hasText: 'Diodes' }).click();
  await join();
  await undo();
  await page.locator('.tree-row', { hasText: 'Diodes' }).waitFor({ timeout: 8000 });
  await page.waitForTimeout(100);
  check('the list goes back to the category that was chosen', await rowFor(h, '1N4148').count() === 1 && await rowFor(h, 'LED-RED').count() === 0);
  await page.locator('.tree-row', { hasText: 'All parts' }).click();
  await join();
  const led = (await h.call('list_components', {})).find((c) => c.part_code === 'LED-RED');
  await h.call('adjust_quantity', { id: led.id, delta: 10 });
  await undo();
  await page.locator('.bg-snackbar', { hasText: 'Something else was changed after this step' }).waitFor({ timeout: 8000 });
  const now = (await h.call('list_components', {})).find((c) => c.part_code === 'LED-RED');
  check('Undo does not throw away what was counted afterwards', now.quantity === 15 && await categories() === '1N4148 LEDs, LED-RED LEDs', `${now.quantity}, ${await categories()}`);
});

finish('inventory');
