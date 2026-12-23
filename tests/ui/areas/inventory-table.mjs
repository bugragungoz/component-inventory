// The inventory table: the order of its rows, its place and focus while the list changes, and what small windows show.
import { check, finish, part, scenario } from '../scenario.mjs';

const codes = (h) => h.page.locator('.tr .code-cell').allInnerTexts().then((l) => l.map((t) => t.trim()).join(', '));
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

finish('inventory-table');
