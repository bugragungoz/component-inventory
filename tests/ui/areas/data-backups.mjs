// The backups page: what it says about a copy, and what changed since.
import { check, finish, part, scenario } from '../scenario.mjs';

const compare = (h, name) => h.page.getByRole('button', { name, exact: true }).first();

await scenario('the comparison with a backup speaks the language of the screen and knows every field', { locale: 'tr-TR' }, async (h) => {
  const { page } = h;
  await h.call('save_custom_column', { column: { id: null, col_label: 'Yükseklik', col_type: 'number', is_visible: true, order_index: 0 } });
  const own = (await h.call('list_custom_columns', {}))[0].col_key;
  await h.call('save_component', { component: part('IRFZ44N', { category: 'Diodes', subcategory: 'Fast Recovery' }) });
  await h.call('create_backup', { kind: 'manual' });
  await h.open('');
  await page.getByRole('button', { name: 'Yedekler', exact: true }).click();

  // What the core sends, with every kind of change at once.
  const real = h.bridge.call.bind(h.bridge);
  const answer = {
    added: [], removed: [],
    changed: [{ part_code: 'IRFZ44N', fields: [
      { field: 'category', before: 'Diodes', after: 'Transistors' }, { field: 'subcategory', before: 'Fast Recovery', after: 'MOSFET N-Channel' },
      { field: 'current_max', before: 0.0004, after: 49 }, { field: 'attributes.vgs_th', before: null, after: '2.5' },
      { field: `custom_fields.${own}`, before: '4.5', after: '12.75' }, { field: 'image_path', before: '', after: 'images/irfz44n.png' },
    ] }],
    projects: [
      { name: 'Amplifikatör', change: 'changed', fields: [{ field: 'bom.LM7805.2', before: 2, after: 4 }, { field: 'bom.BC547B', before: null, after: 1 }, { field: 'boards', before: 1, after: 5 }] },
      { name: 'Güç kaynağı', change: 'added', fields: [] }, { name: 'Eski radyo', change: 'removed', fields: [] },
      { name: 'Saat', change: 'changed', fields: ['parts_list', 'notes'] },
    ],
  };
  h.bridge.call = async (cmd, args) => (cmd === 'diff_backup' ? answer : real(cmd, args));
  await compare(h, 'Ne değişti').click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('table').waitFor({ timeout: 5000 });
  const rows = async () => (await dialog.locator('tbody tr').evaluateAll((l) => l.map((r) => [...r.cells].map((c) => c.innerText.trim()).join(' | '))));
  const changed = await rows();
  const has = (list, ...words) => list.some((r) => words.every((w) => r.includes(w)));
  check('categories by their names', has(changed, 'Kategori', 'Diyotlar', 'Transistörler') && has(changed, 'Alt kategori', 'Hızlı toparlanmalı'), changed.slice(0, 2).join(' ; '));
  check('numbers with their digits', has(changed, 'Maks. akım', '0,0004'), changed[2]);
  check('a parameter by its name and unit', has(changed, 'V_GS(th) (V)', '2,5'), changed[3]);
  check('a column of the owner by its label', has(changed, 'Yükseklik', '4,5', '12,75'), changed[4]);
  check('the picture', has(changed, 'Görsel', 'irfz44n.png') && !changed.some((r) => r.includes('images/')), changed[5]);
  await dialog.getByRole('tab', { name: /Projeler/ }).click({ timeout: 3000 }).catch(() => {});
  const projects = await rows();
  check('a line of a parts list with the pieces before and now', has(projects, 'Amplifikatör', 'LM7805.2', '2', '4') && has(projects, 'BC547B', '-', '1'), projects.join(' ; '));
  check('the number of boards', has(projects, 'Kart sayısı', '1', '5'));
  check('projects that came and went', has(projects, 'Güç kaynağı', 'Sonradan eklenen') && has(projects, 'Eski radyo', 'Sonradan silinen'));
  check('a change without its values is still named', has(projects, 'Saat', 'Parça listesi', 'Değişen') && has(projects, 'Notlar', 'Değişen'));
});

await scenario('a list of backups that cannot be read is not an empty one', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.call('save_component', { component: part('LM358') });
  await h.call('create_backup', { kind: 'manual' });
  await h.open();
  h.fail.set('list_backups', { code: 'io', detail: 'access denied' });
  await page.getByRole('button', { name: 'Backups', exact: true }).click();
  await page.waitForTimeout(400);
  check('the page does not say that there are none', (await page.getByText('No backups yet').count()) === 0);
  check('it says that the list could not be read', await page.getByRole('heading', { name: 'The list of backups could not be read' }).isVisible());
  h.fail.clear();
  await page.getByRole('button', { name: 'Try again' }).click({ timeout: 3000 }).catch(() => {});
  check('and tries again', await page.getByRole('button', { name: 'What changed' }).first().waitFor({ timeout: 3000 }).then(() => true, () => false));
  check('the page says what a backup does not hold', /[Pp]ictures and schematic files/.test(await page.locator('.backups-view').innerText()));
});

finish('data-backups');
