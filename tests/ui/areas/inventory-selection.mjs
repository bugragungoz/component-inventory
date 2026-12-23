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
    await page.locator('[data-confirm]').click();
    await confirmDialog(h).waitFor({ state: 'detached' });
  }
  await page.waitForTimeout(200);
  const said = await notices(h);
  check('each notice names its part, and none is pushed out', codes.every((c) => said.includes(`${c} silindi.`)), said.join(' '));
  for (const code of codes) {
    const notice = page.locator('.bg-snackbar', { hasText: `${code} silindi.` });
    if (await notice.count()) await notice.locator('.snackbar-action').click();
    await page.waitForTimeout(60);
  }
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
  const all = (await confirmDialog(h).innerText()).replace(/\s+/g, ' ');
  check('a long list ends with the number of the others', / ve \d+ parça daha\./.test(all) && !all.includes('listede değil'), all);
  await page.locator('[data-confirm]').click();
  await page.waitForTimeout(300);
  check('and so does the notice', / ve \d+ parça daha\.$/.test((await notices(h))[0]) && (await notices(h))[0].startsWith('8 parça silindi: '), (await notices(h)).join(' '));
  await page.locator('.snackbar-action').click();
  await page.waitForTimeout(400);
  check('Undo brings all of them back', (await list(h)).split(', ').length === 8, await list(h));
});

finish('inventory-selection');
