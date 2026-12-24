// Controls that did nothing, or undid themselves, without a word: dialogs, the sidebar, the settings.
import { check, confirmDialog, finish, part, rowFor, scenario, toastText } from '../scenario.mjs';

/** Two presses at the same spot, as a mouse sends them for a double click. */
async function pressTwice(page, target, gap = 200) {
  const b = await target.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down({ clickCount: 1 });
  await page.mouse.up({ clickCount: 1 });
  await page.waitForTimeout(gap);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  await page.waitForTimeout(150);
}

await scenario('a double click on a button leaves the dialog open that it opens', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.call('save_component', { component: part('LM358', { category: 'ICs' }) });
  await h.open();
  for (const name of ['Add part', 'Columns']) {
    await pressTwice(page, page.locator('.toolbar').getByRole('button', { name, exact: true }));
    check(`${name}: the dialog is open`, await page.getByRole('dialog').count() === 1, String(await page.getByRole('dialog').count()));
    await page.keyboard.press('Escape');
  }
  await rowFor(h, 'LM358').locator('.code-cell').click();
  await rowFor(h, 'LM358').press('Delete');
  await confirmDialog(h).waitFor();
  await page.mouse.click(5, 5);
  check('one press beside the dialog still closes it', await page.getByRole('dialog').count() === 0);
});

finish('shell-controls');
