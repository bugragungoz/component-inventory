// Auto-categorize: only the open list is applied, duplicates are never ticked in advance, the library is asked.
import { becomes, check, finish, part, scenario } from '../scenario.mjs';

async function openBulk(h, parts) {
  const { page } = h;
  page.setDefaultTimeout(5000);
  for (const [code, over] of parts) await h.call('save_component', { component: part(code, { category: '', quantity: 1, ...over }) });
  await h.open();
  const dialog = page.getByRole('dialog', { name: 'Auto-categorize' });
  const again = async () => {
    await page.getByRole('button', { name: 'More' }).first().click();
    await page.getByRole('menuitem', { name: 'Auto-categorize' }).click();
    await dialog.locator('.bulk-list, .empty').first().waitFor();
  };
  await again();
  const tab = async (name) => { await dialog.getByRole('tab', { name }).click(); };
  const stock = async () => (await h.call('list_components', {})).map((c) => `${c.part_code} x${c.quantity} ${c.category}/${c.subcategory}`).sort();
  return { page, dialog, again, tab, stock };
}
const APPLY = { name: /^Apply/ };

await scenario('auto-categorize applies the open list only and joins nothing by itself', { locale: 'en-US' }, async (h) => {
  const { page, dialog, again, tab, stock } = await openBulk(h, [
    ['NE555D', { quantity: 6, package: 'SOIC-8' }], ['NE555P', { quantity: 15, package: 'DIP-8' }], ['LM35', {}], ['LM350T', {}],
    ['LM-7805', { quantity: 2, category: 'ICs', subcategory: 'Linear Regulator', location: 'Box 1' }], ['lm7805', { quantity: 3, category: 'ICs', subcategory: 'Linear Regulator', location: 'Box 2' }],
  ]);
  const before = await stock();
  await dialog.getByRole('button', APPLY).click();
  await dialog.waitFor({ state: 'detached' });
  const after = await stock();
  check('all six parts are still there', after.length === 6 && after.includes('NE555D x6 ICs/Timer') && after.includes('NE555P x15 ICs/Timer'), after.join('; '));
  check('LM350T is a regulator, no temperature sensor', after.includes('LM350T x1 ICs/Linear Regulator'), after.join('; '));
  const filled = (await h.call('list_components', {})).filter((c) => c.part_code === 'LM35')[0];
  check('a list that was not open changed nothing', filled.description === '', filled.description);
  await page.locator('.snackbars').getByRole('button', { name: 'Undo' }).click();
  check('one Undo takes it back', await becomes(async () => (await stock()).join() === before.join()), (await stock()).join('; '));

  await again();
  await tab(/^Duplicates/);
  const row = dialog.locator('.bulk-row');
  check('only the same code is offered as a duplicate, with its drawers, and not ticked', (await row.count()) === 1 && !(await row.locator('input').isChecked()) && /Box 1/.test(await row.innerText()) && /Box 2/.test(await row.innerText()), await row.allInnerTexts().then((x) => x.join(' | ')));
  check('nothing to apply before a tick', await dialog.getByRole('button', APPLY).isDisabled());
  await row.locator('input').check();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/bulk-merge.png` });
  await dialog.getByRole('button', APPLY).click();
  await dialog.waitFor({ state: 'detached' });
  check('a ticked duplicate becomes one part with all pieces', (await stock()).some((s) => /^lm7805 x5 /.test(s)) && (await stock()).length === 5, (await stock()).join('; '));
});

await scenario('auto-categorize asks the parts library', { locale: 'en-US', library: true }, async (h) => {
  const { dialog, tab } = await openBulk(h, [['AD620ANZ', {}], ['LM358DR', {}]]);
  const row = dialog.locator('.bulk-row', { hasText: 'AD620ANZ' });
  check('a part only the library knows is filed from there', /from the parts library/.test(await row.innerText().catch(() => '')), await dialog.locator('.bulk-list').innerText());
  await tab(/^Empty fields/);
  check('the values are shown before they are written', /Package: DIP-8/.test(await dialog.locator('.bulk-list').innerText()), await dialog.locator('.bulk-list').innerText());
});

finish('projects-bulk');
