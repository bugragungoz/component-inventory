// Deleting and acting on many parts: what the notices and questions say, and that everything can be taken back.
import { check, confirmDialog, finish, part, rowFor, scenario } from '../scenario.mjs';

const list = async (h) => (await h.call('list_components', {})).map((c) => c.part_code).sort().join(', ');
const notices = (h) => h.page.locator('.bg-snackbar p').allInnerTexts();
const tick = (h, code) => rowFor(h, code).locator('input[type=checkbox]').click();

await scenario('several quick deletions can all be undone', { locale: 'tr-TR' }, async (h) => {
  const { page } = h;
  const codes = ['LM358', 'NE555', 'BC547B', 'IRF540N', 'LM7805', 'TL072'];
  for (const code of codes) await h.call('save_component', { component: part(code, { category: 'ICs' }) });
  await h.open();
  for (const code of codes) {
    await rowFor(h, code).locator('.code-cell').click();
    await rowFor(h, code).press('Delete');
    await rowFor(h, code).waitFor({ state: 'detached' });
  }
  const said = await notices(h);
  check('one notice, for the last part', said.length === 1 && said[0].includes('TL072 silindi.'), said.join(' '));
  for (const _ of codes) await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  check('and every part comes back', (await list(h)) === [...codes].sort().join(', '), await list(h));
});

await scenario('parts that were ticked under another search are named before anything happens to them', { locale: 'tr-TR' }, async (h) => {
  const { page } = h;
  for (const code of ['IRF540N', 'IRFZ44N', 'BC547B', 'BC557B', 'LM358', 'LM7805', 'NE555', 'TL072']) await h.call('save_component', { component: part(code) });
  await h.open();
  const bar = page.locator('.selection-bar');
  await page.fill('#inventory-search', 'irf');
  await page.waitForTimeout(150);
  await page.locator('.thead input[type=checkbox]').click();
  check('nothing to say while all of them are in the list', !(await bar.innerText()).includes('listede değil'), (await bar.innerText()).split('\n')[0]);
  await page.fill('#inventory-search', 'bc');
  await page.waitForTimeout(150);
  await tick(h, 'BC547B');
  check('the bar says how many are not in the list', (await bar.innerText()).includes('2 tanesi şu anki listede değil'), (await bar.innerText()).replace(/\s+/g, ' '));

  await bar.getByRole('button', { name: 'Saklama yerine taşı' }).click();
  const place = page.locator('.bg-dialog');
  check('so does the dialog for a storage place', (await place.innerText()).includes('2 tanesi şu anki listede değil: IRF540N ve IRFZ44N.'), (await place.innerText()).replace(/\s+/g, ' ').slice(0, 260));
  await page.keyboard.press('Escape');

  await bar.getByRole('button', { name: 'Sil' }).click();
  const question = (await confirmDialog(h).innerText()).replace(/\s+/g, ' ');
  check('the question names the parts, and the ones that are not in the list again', question.includes('BC547B') && question.includes('2 tanesi şu anki listede değil: IRF540N ve IRFZ44N.'), question);
  await page.keyboard.press('Escape');
  check('nothing was deleted', (await list(h)).split(', ').length === 8);

  await page.fill('#inventory-search', '');
  await page.waitForTimeout(150);
  await page.locator('.thead input[type=checkbox]').click();
  await bar.getByRole('button', { name: 'Sil' }).click();
  await page.waitForTimeout(300);
  check('no question when all of them are in the list', await confirmDialog(h).count() === 0);
  check('a long list ends with the number of the others', / ve \d+ parça daha\.$/.test((await notices(h))[0]) && (await notices(h))[0].startsWith('8 parça silindi: '), (await notices(h)).join(' '));
  await page.locator('.snackbar-action').click();
  await page.waitForTimeout(400);
  check('Undo brings all of them back', (await list(h)).split(', ').length === 8, await list(h));
});

await scenario('a held Delete key takes one part, and every single delete can be undone', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const codes = Array.from({ length: 24 }, (_, i) => `P${String(i + 10)}`);
  for (const code of codes) await h.call('save_component', { component: part(code) });
  const left = async () => (await h.call('list_components', {})).length;
  await h.open();
  await rowFor(h, 'P10').locator('.code-cell').click();
  await page.locator('.tr:focus').waitFor();
  for (let i = 0; i < 12; i += 1) await page.keyboard.down('Delete');
  await page.keyboard.up('Delete');
  await page.waitForTimeout(400);
  check('a held key deletes the one part it was pressed on', await left() === 23, `${await left()} left`);
  for (let n = 22; n >= 0; n -= 1) {
    await page.locator('.tr:focus').press('Delete');
    await page.waitForFunction((rows) => document.querySelectorAll('.tr .code-cell').length === rows, n);
  }
  check('pressed again and again it deletes them all', await left() === 0, `${await left()} left`);
  for (const _ of codes) await page.keyboard.press('Control+z');
  await page.waitForTimeout(1500);
  check('and Ctrl+Z brings all 24 back', await left() === 24, `${await left()} back`);
});

await scenario('one ticked part that is not in the list is asked about', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  for (const code of ['LM358', 'NE555', 'TL072']) await h.call('save_component', { component: part(code) });
  const lm = (await h.call('list_components', {})).find((c) => c.part_code === 'LM358');
  const project = await h.call('create_project', { name: 'Mixer' });
  await h.call('upsert_bom_line', { line: { project_id: project.id, component_id: lm.id, required_qty: 1, note: '', add_to_existing: false } });
  await h.open();
  await tick(h, 'LM358');
  await page.fill('#inventory-search', 'NE555');
  await page.waitForTimeout(200);
  await page.locator('.selection-bar').getByRole('button', { name: 'Delete' }).click();
  const asked = await confirmDialog(h).waitFor({ timeout: 2000 }).then(() => true, () => false);
  const question = asked ? (await confirmDialog(h).innerText()).replace(/\s+/g, ' ') : '';
  check('the question names it and its project', question.includes('LM358 and its stock history will be removed. It is not in the current list.') && question.includes('It is on a project parts list; that goes too.'), question);
  await page.keyboard.press('Escape');
  check('nothing was deleted', (await list(h)) === 'LM358, NE555, TL072', await list(h));
  await rowFor(h, 'NE555').locator('.code-cell').click();
  await rowFor(h, 'NE555').press('Delete');
  await page.waitForTimeout(400);
  check('a row in the list goes without a question about the ticked part', await confirmDialog(h).count() === 0 && (await list(h)) === 'LM358, TL072', await list(h));
});

await scenario('an undo that fails stays, and a step before it can still be undone', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  for (const code of ['A1', 'B2', 'C3']) await h.call('save_component', { component: part(code) });
  const place = async () => (await h.call('list_components', {})).find((c) => c.part_code === 'A1')?.location;
  await h.open();
  await tick(h, 'A1');
  await page.locator('.selection-bar').getByRole('button', { name: 'Move to storage place' }).click();
  await page.getByRole('dialog').getByLabel('Storage place').fill('BOX');
  await page.getByRole('dialog').locator('.bg-dialog-actions button').last().click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  check('A1 is in the box', await place() === 'BOX', await place());
  await rowFor(h, 'C3').locator('.code-cell').click();
  await rowFor(h, 'C3').press('Delete');
  await rowFor(h, 'C3').waitFor({ state: 'detached' });

  h.fail.set('restore_components', { code: 'database', detail: 'locked' });
  await tick(h, 'B2');
  check('a checkbox has the focus', await page.evaluate(() => document.activeElement?.getAttribute('type')) === 'checkbox');
  await page.keyboard.press('Control+z');
  const again = page.locator('.bg-snackbar', { hasText: 'It could not be undone' });
  check('Ctrl+Z works from there, and its failure is said', await again.waitFor({ timeout: 2000 }).then(() => true, () => false), (await notices(h)).join(' '));
  h.fail.clear();
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(500);
  check('the next Ctrl+Z brings the part back', (await list(h)) === 'A1, B2, C3', await list(h));
  check('and the notice of the failure is gone', await again.count() === 0);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(700);
  check('the change before the delete can be undone too', await place() === '', (await notices(h)).join(' '));
});

finish('inventory-selection');
