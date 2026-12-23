// What the owner types into the part form and the detail panel is stored as typed, or refused with a message.
import { check, finish, part, scenario, toastText } from '../scenario.mjs';

const all = async (h) => Object.fromEntries((await h.call('list_components', {})).map((c) => [c.part_code, c]));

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

finish('inventory-entry');
