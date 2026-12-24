// The Columns dialog: what it ticks is what the table shows, and Cancel changes nothing.
import { check, finish, part, scenario } from '../scenario.mjs';

const heads = async (h) => (await h.page.locator('.thead [role=columnheader]').allInnerTexts()).map((s) => s.trim()).filter((s) => s && s !== 'Actions').join(', ');
const openColumns = (h) => h.page.locator('.toolbar').getByRole('button', { name: 'Columns', exact: true }).click();
const box = (h, name) => h.page.getByRole('dialog').getByRole('checkbox', { name, exact: true });
const press = async (h, name) => {
  await h.page.getByRole('dialog').getByRole('button', { name, exact: true }).last().click();
  await h.page.getByRole('dialog').waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
};
const columns = async (h) => (await h.call('list_custom_columns', {})).map((c) => c.col_label).join(', ');

await scenario('Cancel in the Columns dialog takes new columns back', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.call('save_component', { component: part('LM358', { category: 'ICs' }) });
  await h.open();
  const before = await heads(h);
  await openColumns(h);
  await page.getByLabel('New column of your own').fill('Shelf life');
  await press0(h);
  check('the new column is in the list, ticked', await box(h, 'Shelf life').isChecked());
  await press(h, 'Cancel');
  check('after Cancel there is no new column', await columns(h) === '' && await heads(h) === before, `${await columns(h)} / ${await heads(h)}`);

  await openColumns(h);
  await page.getByLabel('New column of your own').fill('Shelf life');
  await press0(h);
  await page.getByLabel('New column of your own').fill('Bought from');
  await press(h, 'Save');
  check('Save stores the new columns, also the name that was only typed', await columns(h) === 'Shelf life, Bought from', await columns(h));
  check('the table shows them', (await heads(h)).endsWith('Shelf life, Bought from'), await heads(h));
});

await scenario('a new column that cannot be stored keeps the Columns dialog open', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.call('save_component', { component: part('LM358', { category: 'ICs' }) });
  await h.open();
  await openColumns(h);
  await page.getByLabel('New column of your own').fill('Shelf life');
  await press0(h);
  h.fail.set('update_settings', { code: 'database', detail: 'x' });
  await press(h, 'Save');
  check('the dialog stays open after a failed save', await page.getByRole('dialog').count() === 1);
  h.fail.clear();
  await press(h, 'Save');
  check('a second Save does not make the column twice', await columns(h) === 'Shelf life', await columns(h));
  check('it is in the table once', (await heads(h)).split('Shelf life').length === 2, await heads(h));
});

await scenario('the storage place is ticked when the table shows it', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const stored = async () => (await h.call('get_settings', {})).show_storage_place;
  await h.call('save_component', { component: part('LM358', { category: 'ICs' }) });
  await h.open();
  await openColumns(h);
  check('no place in use: not ticked', !await box(h, 'Storage place').isChecked());
  await box(h, 'Manufacturer').click();
  await press(h, 'Save');
  check('another choice does not bring the empty column', !(await heads(h)).includes('Storage place') && (await heads(h)).includes('Manufacturer'), await heads(h));
  const lm = (await h.call('list_components', {}))[0];
  await h.call('save_component', { component: { ...lm, location: 'Box 1' } });
  await page.reload();
  await page.waitForSelector('.tr');
  check('the first place brings the column, as the settings say', (await heads(h)).includes('Storage place'), await heads(h));
  await h.call('save_component', { component: { ...lm, location: '' } });
  await page.reload();
  await page.waitForSelector('.tr');
  await openColumns(h);
  await box(h, 'Storage place').click();
  await press(h, 'Save');
  check('ticked on purpose it is shown, and the settings say so', (await heads(h)).includes('Storage place') && await stored() === 'show', `${await heads(h)} / ${await stored()}`);
  await openColumns(h);
  await box(h, 'Storage place').click();
  await press(h, 'Save');
  check('and it can be hidden again', !(await heads(h)).includes('Storage place'), await heads(h));
});

/** The button behind the name of a new column. */
async function press0(h) {
  await h.page.getByRole('dialog').getByRole('button', { name: 'Add column' }).click();
  await h.page.waitForTimeout(150);
}

finish('inventory-columns');
