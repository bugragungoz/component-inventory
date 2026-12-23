// What the owner types into the part form and the detail panel is stored as typed, or refused with a message.
import { check, finish, part, rowFor, scenario, toastText } from '../scenario.mjs';

const all = async (h) => Object.fromEntries((await h.call('list_components', {})).map((c) => [c.part_code, c]));
const invalid = (h) => h.page.locator('#edit-form [aria-invalid="true"]');
/** The label of the field that has the focus. */
const focused = (h) => h.page.evaluate(() => document.activeElement?.labels?.[0]?.textContent?.trim() ?? document.activeElement?.tagName);
const refusal = async (h) => { await invalid(h).first().waitFor({ timeout: 3000 }).catch(() => {}); return (await invalid(h).count()) === 1; };
const formClosed = (h) => h.page.waitForSelector('#edit-form', { state: 'detached', timeout: 3000 }).then(() => true, () => false);

await scenario('adding to an existing part that cannot be written says so and keeps the form', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.call('save_component', { component: part('LM358', { quantity: 10 }) });
  await h.open();
  await page.keyboard.press('Control+n');
  await page.fill('#edit-part-code', 'LM358');
  await page.getByLabel('Quantity', { exact: true }).fill('5');
  await page.getByRole('button', { name: 'Add part', exact: true }).last().click();
  h.fail.set('adjust_quantity', { code: 'database', detail: 'disk full' });
  await page.getByRole('button', { name: /Add to the existing part/ }).click();
  await page.locator('.bg-snackbar').first().waitFor({ timeout: 3000 });
  check('no notice says the pieces were added', !(await toastText(h)).includes('Added'), await toastText(h));
  check('the form with the typed count is still open', await page.locator('#edit-form').isVisible());
  h.fail.clear();
  await page.getByRole('button', { name: /Add to the existing part/ }).click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(300);
  check('a second try adds the five pieces', (await all(h)).LM358.quantity === 15, String((await all(h)).LM358.quantity));
});

await scenario('a field that the simple form hides cannot block saving without a word', { locale: 'tr-TR' }, async (h) => {
  const { page } = h;
  await h.open();
  await page.keyboard.press('Control+n');
  await page.getByRole('button', { name: 'Ayrıntılı', exact: true }).click();
  await page.fill('#edit-part-code', 'IRFZ44N');
  await page.getByLabel('Birim fiyat').fill('12 TL');
  await page.getByRole('button', { name: 'Basit', exact: true }).click();
  await page.getByLabel('Birim fiyat').waitFor({ state: 'detached', timeout: 3000 });
  const save = page.getByRole('button', { name: 'Parçayı ekle', exact: true });
  await save.click();
  check('the field comes into view with its message', await refusal(h) && await page.getByText('Birim fiyat bir sayı değil.').isVisible());
  check('and has the focus', (await focused(h)) === 'Birim fiyat', await focused(h));
  check('nothing was saved', !(await all(h)).IRFZ44N);
  await page.getByLabel('Birim fiyat').fill('12,5');
  await save.click();
  check('the corrected price is saved', await formClosed(h) && (await all(h)).IRFZ44N?.unit_price === 12.5);

  // A number field of another category: the voltage of a diode does not stand in a resistor's form.
  await page.keyboard.press('Control+n');
  await page.getByRole('button', { name: 'Ayrıntılı', exact: true }).click();
  await page.fill('#edit-part-code', '1N4007');
  await page.getByLabel('Maks. gerilim (V)').fill('bin');
  await page.getByLabel('Kategori', { exact: true }).selectOption({ label: 'Dirençler' });
  await save.click();
  check('so does a value that the new category has no field for', await refusal(h) && (await focused(h)).startsWith('Maks. gerilim'), await focused(h));
});

await scenario('a new category needs a name, and a name in the language of the screen is the category it stands for', { locale: 'tr-TR' }, async (h) => {
  const { page } = h;
  await h.call('save_component', { component: part('BAT54S', { category: 'Diodes' }) });
  await h.open();
  await rowFor(h, 'BAT54S').click();
  await page.getByRole('button', { name: 'Düzenle', exact: true }).click();
  await page.getByLabel('Kategori', { exact: true }).selectOption({ label: 'Yeni kategori...' });
  await page.getByRole('button', { name: 'Değişiklikleri kaydet' }).click();
  check('an empty name is refused at its field', await refusal(h) && (await focused(h)) === 'Yeni kategorinin adı', await focused(h));
  check('the part keeps its category', (await all(h)).BAT54S.category === 'Diodes', (await all(h)).BAT54S.category);
  await page.getByLabel('Yeni kategorinin adı').fill('entegreler', { timeout: 3000 });
  await page.getByRole('button', { name: 'Değişiklikleri kaydet' }).click({ timeout: 3000 });
  await formClosed(h);
  check('a name that exists in Turkish makes no second category', (await all(h)).BAT54S.category === 'ICs', (await all(h)).BAT54S.category);
});

await scenario('the detail panel never carries something over from the part before', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const a = await h.call('save_component', { component: part('BC547B', { quantity: 5 }) });
  await h.call('save_component', { component: part('BC557B', { quantity: 7 }) });
  const project = await h.call('create_project', { name: 'Amplifier' });
  await h.call('upsert_bom_line', { line: { project_id: project.id, component_id: a.id, required_qty: 2, note: '', add_to_existing: false } });
  await h.call('update_project', { patch: { id: project.id, boards: 5 } });
  await h.open();
  const panel = page.locator('.detail-panel');
  await rowFor(h, 'BC547B').click();
  await panel.getByText('Amplifier').waitFor({ timeout: 5000 });
  check('a project says what all its boards need', await panel.getByText('needs 10', { exact: true }).isVisible(), await panel.locator('.plain-list').innerText());
  await panel.getByLabel('Set to').fill('40');
  h.fail.set('get_component', { code: 'database', detail: 'locked' });
  await rowFor(h, 'BC557B').click();
  await page.locator('.detail-panel h2', { hasText: 'BC557B' }).waitFor();
  check('a count typed for one part is not there for the next', (await panel.getByLabel('Set to').inputValue()) === '', await panel.getByLabel('Set to').inputValue());
  await page.waitForTimeout(300);
  check('the projects of the other part are not shown', (await panel.getByText('Amplifier').count()) === 0);
  check('the panel says that it could not load them', (await panel.getByRole('button', { name: 'Try again' }).count()) === 1);
  h.fail.clear();
  await panel.getByRole('button', { name: 'Try again' }).click({ timeout: 3000 }).catch(() => {});
  check('Try again loads them', await panel.getByText('Not on any project parts list.').waitFor({ timeout: 3000 }).then(() => true, () => false));

  h.fail.set('adjust_quantity', { code: 'database', detail: 'locked' });
  await panel.getByLabel('Set to').fill('25');
  await panel.getByRole('button', { name: 'Set', exact: true }).click();
  await page.locator('.bg-snackbar').first().waitFor({ timeout: 3000 });
  check('a count that could not be written stays in its field', (await panel.getByLabel('Set to').inputValue()) === '25' && (await all(h)).BC557B.quantity === 7);
});

await scenario('Fill empty fields leaves the subcategory of another category alone', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  await page.keyboard.press('Control+n');
  await page.fill('#edit-part-code', 'BC547B');
  await page.getByLabel('Category', { exact: true }).selectOption({ label: 'Diodes' });
  await page.getByRole('button', { name: 'Fill empty fields' }).first().click();
  check('a diode gets no transistor subcategory', (await page.getByLabel('Subcategory').inputValue()) === '', await page.getByLabel('Subcategory').inputValue());
  check('the package is filled in', (await page.getByLabel('Package').inputValue()) !== '');
  await page.getByLabel('Category', { exact: true }).selectOption({ label: 'Transistors' });
  await page.getByRole('button', { name: 'Fill empty fields' }).first().click();
  check('in the right category it does', (await page.getByLabel('Subcategory').inputValue()) !== '');
});

await scenario('parameters and own number columns take numbers in the notation of the language', { locale: 'tr-TR' }, async (h) => {
  const { page } = h;
  await h.call('save_custom_column', { column: { id: null, col_label: 'Yükseklik', col_type: 'number', is_visible: true, order_index: 0 } });
  const key = (await h.call('list_custom_columns', {}))[0].col_key;
  await h.call('save_component', { component: part('IRFZ44N', { category: 'Transistors', subcategory: 'MOSFET N-Channel', attributes: { rds_on: '17.5', qg: '63 nC' }, custom_fields: { [key]: '4.5' } }) });
  await h.open();
  const save = page.getByRole('button', { name: 'Değişiklikleri kaydet' });
  const edit = async () => { await rowFor(h, 'IRFZ44N').click(); await page.getByRole('button', { name: 'Düzenle', exact: true }).click(); };
  const panel = page.locator('.detail-panel');
  await rowFor(h, 'IRFZ44N').click();
  check('the panel shows them in Turkish notation', /17,5/.test(await panel.innerText()) && /4,5/.test(await panel.innerText()));
  await edit();
  check('and so does the form', (await page.getByLabel('R_DS(on)').inputValue()) === '17,5' && (await page.getByLabel('Yükseklik').inputValue()) === '4,5',
    `${await page.getByLabel('R_DS(on)').inputValue()} ${await page.getByLabel('Yükseklik').inputValue()}`);
  await page.getByLabel('V_GS(th)').fill('abc');
  await save.click();
  check('a word is refused at its field', await refusal(h) && (await focused(h)).startsWith('V_GS(th)'), await focused(h));
  await page.getByLabel('V_GS(th)').fill('2,5', { timeout: 3000 }).catch(() => {});
  await page.getByLabel('Yükseklik').fill('çok', { timeout: 3000 }).catch(() => {});
  await save.click({ timeout: 3000 }).catch(() => {});
  check('also in a column of the owner', await refusal(h) && (await focused(h)) === 'Yükseklik', await focused(h));
  await page.getByLabel('Yükseklik').fill('12,75', { timeout: 3000 }).catch(() => {});
  await save.click({ timeout: 3000 }).catch(() => {});
  await formClosed(h);
  const c = (await all(h)).IRFZ44N;
  check('typed numbers are stored in one notation', c.attributes.vgs_th === '2.5' && c.custom_fields[key] === '12.75', JSON.stringify([c.attributes, c.custom_fields]));
  check('what nobody touched stays as it was, also when it is no number', c.attributes.rds_on === '17.5' && c.attributes.qg === '63 nC', JSON.stringify(c.attributes));
});

await scenario('a mark that can mean two things is never read as something else without a word', { locale: 'tr-TR' }, async (h) => {
  const { page } = h;
  await h.call('save_component', { component: part('RC0402-10K', { quantity: 3 }) });
  await h.open();
  const panel = page.locator('.detail-panel');
  await rowFor(h, 'RC0402-10K').click();
  for (const [typed, expected] of [['1,000', 3], ['10,000', 3], ['1.250', 1250]]) {
    await panel.getByLabel('Yeni adet').fill(typed);
    await panel.getByRole('button', { name: 'Ayarla', exact: true }).click();
    await page.waitForTimeout(250);
    const n = (await all(h))['RC0402-10K'].quantity;
    const refused = (await panel.getByLabel('Yeni adet').getAttribute('aria-invalid')) === 'true';
    check(`"${typed}" pieces in the panel: ${expected === 3 ? 'refused at the field' : expected}`, n === expected && refused === (expected === 3), String(n));
  }
  await page.keyboard.press('Control+n');
  await page.getByRole('button', { name: 'Ayrıntılı', exact: true }).click();
  await page.fill('#edit-part-code', 'RC0603-1K');
  const pieces = page.locator('#edit-form').getByLabel('Adet', { exact: true });
  await pieces.fill('1,000');
  await page.getByRole('button', { name: 'Parçayı ekle', exact: true }).click();
  check('"1,000" pieces in the form are refused', await refusal(h) && !(await all(h))['RC0603-1K']);
  await pieces.fill('1.000');
  const volts = page.getByLabel('Maks. gerilim (V)');
  await volts.fill('1.250');
  check('a voltage of 1.250 is said to be 1250', await page.getByText('1250 olarak okunur.').isVisible());
  await volts.fill('1,250');
  check('and 1,250 to be 1,25', await page.getByText('1,25 olarak okunur.').isVisible());
  await page.getByRole('button', { name: 'Parçayı ekle', exact: true }).click();
  await formClosed(h);
  const c = (await all(h))['RC0603-1K'];
  check('and that is what is stored', c?.quantity === 1000 && c?.voltage_max === 1.25, JSON.stringify([c?.quantity, c?.voltage_max]));
});

finish('inventory-entry');
