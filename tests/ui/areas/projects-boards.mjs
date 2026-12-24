// Building several boards at once: what all of them need, and taking the parts out of stock.
import { check, finish, part, scenario } from '../scenario.mjs';

async function openProject(h, { stock, lines, boards = 1 }) {
  const { page } = h;
  page.setDefaultTimeout(4000);
  for (const [code, quantity] of Object.entries(stock)) await h.call('save_component', { component: part(code, { category: 'ICs', quantity }) });
  const ids = Object.fromEntries((await h.call('list_components', {})).map((c) => [c.part_code, c.id]));
  const project = await h.call('create_project', { name: 'Dice' });
  await h.call('add_bom_lines', { lines: Object.entries(lines).map(([code, qty]) => ({ project_id: project.id, component_id: ids[code], required_qty: qty, note: '', add_to_existing: false })) });
  if (boards > 1) await h.call('update_project', { patch: { id: project.id, boards } });
  await h.open();
  await page.getByRole('button', { name: 'Projects' }).click();
  await page.locator('.bom-table').waitFor();
  const counts = async () => (await h.call('list_components', {})).map((c) => `${c.part_code} ${c.quantity}`).sort().join('; ');
  const openTake = async () => {
    await page.getByRole('button', { name: 'Take the parts out of stock' }).click();
    const dialog = page.getByRole('dialog', { name: 'Take the parts out of stock' });
    await dialog.locator('table').waitFor();
    return dialog;
  };
  const row = async (root, code) => (await root.locator('tr', { hasText: code }).innerText()).replace(/\s+/g, ' ').trim();
  return { page, ids, project, counts, openTake, row };
}

await scenario('the parts list is for one board, the need and the shortage for all of them', { locale: 'en-US' }, async (h) => {
  const { page, project, row } = await openProject(h, { stock: { ATTINY85: 4, LED5: 100 }, lines: { ATTINY85: 1, LED5: 7 } });
  const boards = page.getByRole('textbox', { name: 'Boards' });
  check('one board to begin with', (await boards.inputValue()) === '1' && await page.getByText('2 lines, 8 pieces needed.').isVisible());
  await boards.fill('10');
  await boards.press('Enter');
  await page.getByText('2 lines, 80 pieces needed for 10 boards.').waitFor().catch(() => {});
  check('ten boards need ten times as much', await page.getByText('2 lines, 80 pieces needed for 10 boards.').isVisible() && /4 10 6 missing$/.test(await row(page.locator('.bom-table'), 'ATTINY85')) && /100 70 Enough$/.test(await row(page.locator('.bom-table'), 'LED5')), await row(page.locator('.bom-table'), 'ATTINY85'));
  check('the count for one board stays as typed', (await page.getByRole('textbox', { name: 'Pieces of LED5 needed' }).inputValue()) === '7');
  check('the list on the left counts the same', await page.locator('.project-row').getByText('6 missing').isVisible());
  for (const typed of ['0', '100001', '2,5']) {
    await boards.fill(typed);
    await boards.press('Enter');
    await page.waitForTimeout(150);
    check(`"${typed}" boards are refused with a message`, (await boards.inputValue()) === '10' && await page.getByText('a whole number from 1 to 100,000').last().isVisible(), await boards.inputValue());
    await page.locator('.snackbars').getByRole('button', { name: 'Close' }).last().click().catch(() => {});
  }
  check('and nothing was stored', (await h.call('list_projects', {})).find((p) => p.id === project.id).boards === 10);
});

await scenario('the parts of all boards are taken out of stock at once, and one Undo puts them back', { locale: 'en-US' }, async (h) => {
  const { page, ids, counts, openTake, row } = await openProject(h, { stock: { ATTINY85: 5, LED5: 100, UNUSED: 9 }, lines: { ATTINY85: 1, LED5: 7 }, boards: 5 });
  const dialog = await openTake();
  check('the dialog shows needed, in stock, taken and left', /^LED5 35 100 35 65 Enough$/.test(await row(dialog, 'LED5')) && /^ATTINY85 5 5 5 0 Enough$/.test(await row(dialog, 'ATTINY85')), await row(dialog, 'LED5'));
  await dialog.getByRole('button', { name: 'Take 40 pieces' }).click();
  await dialog.waitFor({ state: 'detached' });
  check('exactly those are gone', (await counts()) === 'ATTINY85 0; LED5 65; UNUSED 9', await counts());
  await page.waitForTimeout(300);
  check('the list follows', / 65 35 Enough$/.test(await row(page.locator('.bom-table'), 'LED5')) && / 0 5 5 missing$/.test(await row(page.locator('.bom-table'), 'ATTINY85')), await row(page.locator('.bom-table'), 'LED5'));
  const log = await h.call('list_movements', { component_id: ids.LED5, limit: 1 });
  check('the history says why', log[0]?.delta === -35 && log[0]?.reason === 'project-build', JSON.stringify(log[0]));
  await page.locator('.snackbars').getByRole('button', { name: 'Undo' }).click();
  await page.getByText('Undone').first().waitFor().catch(() => {});
  check('one Undo puts all of them back', (await counts()) === 'ATTINY85 5; LED5 100; UNUSED 9', await counts());
  await page.waitForTimeout(300);
  check('and the open list shows it', / 100 35 Enough$/.test(await row(page.locator('.bom-table'), 'LED5')), await row(page.locator('.bom-table'), 'LED5'));
});

await scenario('parts that are short', { locale: 'en-US' }, async (h) => {
  const { ids, counts, openTake, row } = await openProject(h, { stock: { ATTINY85: 3, LED5: 100, BUZZER: 0 }, lines: { ATTINY85: 1, LED5: 7, BUZZER: 1 }, boards: 5 });
  let dialog = await openTake();
  check('are named and left alone', await dialog.getByText('2 parts are short').isVisible() && /^ATTINY85 5 3 0 3 2 missing$/.test(await row(dialog, 'ATTINY85')), await row(dialog, 'ATTINY85'));
  await dialog.getByRole('switch', { name: 'Take what is there of the short parts too' }).click();
  check('or taken as far as there are any, never below 0', /^ATTINY85 5 3 3 0 2 missing$/.test(await row(dialog, 'ATTINY85')) && /^BUZZER 5 0 0 0 5 missing$/.test(await row(dialog, 'BUZZER')), await row(dialog, 'ATTINY85'));

  // Someone takes LEDs out while the dialog is open (the browser extension, another window of the app).
  await h.call('adjust_quantity', { id: ids.LED5, delta: -80 });
  await dialog.getByRole('button', { name: 'Take 38 pieces' }).click();
  await dialog.getByText('It changed in the meantime.').waitFor().catch(() => {});
  check('a count that changed in the meantime is not taken below 0; nothing is taken and the dialog shows the new count',
    (await counts()) === 'ATTINY85 3; BUZZER 0; LED5 20' && await dialog.getByText('It changed in the meantime.').isVisible() && /^LED5 35 20 20 0 15 missing$/.test(await row(dialog, 'LED5')), `${await counts()} / ${await row(dialog, 'LED5')}`);
  await dialog.getByRole('switch').click();
  check('nothing to take, nothing to press', await dialog.getByRole('button', { name: 'Take 0 pieces' }).isDisabled());
  await dialog.getByRole('switch').click();
  await dialog.getByRole('button', { name: 'Take 23 pieces' }).click();
  await dialog.waitFor({ state: 'detached' });
  check('the owner decides, and what was there is taken', (await counts()) === 'ATTINY85 0; BUZZER 0; LED5 0', await counts());
});

finish('projects-boards');
