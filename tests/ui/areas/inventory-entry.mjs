// What the owner types into the part form and the detail panel is stored as typed, or refused with a message.
import { check, finish, part, scenario, toastText } from '../scenario.mjs';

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

finish('inventory-entry');
