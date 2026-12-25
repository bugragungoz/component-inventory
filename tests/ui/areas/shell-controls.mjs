// Controls that did nothing, or undid themselves, without a word: dialogs, the sidebar, the settings.
import { check, confirmDialog, finish, openSettings, part, rowFor, scenario, toastText } from '../scenario.mjs';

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
  await page.keyboard.press('F1');
  await page.getByRole('dialog').waitFor();
  await page.mouse.click(5, 5);
  check('one press beside the dialog still closes it', await page.getByRole('dialog').count() === 0);
});

await scenario('Show opens the new part from every page', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  await page.locator('.nav').getByRole('button', { name: 'Projects' }).click();
  await page.keyboard.press('Control+n');
  await page.getByRole('dialog').getByLabel('Part code').fill('LM358');
  await page.keyboard.press('Control+Enter');
  await page.waitForTimeout(200);
  if (await page.getByRole('dialog').count()) await page.getByRole('dialog').locator('button[type=submit]').click();
  await page.locator('.snackbar-action', { hasText: 'Show' }).click();
  await page.waitForTimeout(200);
  const there = await page.locator('.detail-panel').filter({ hasText: 'LM358' }).count();
  check('the inventory opens with the part', there === 1 && await page.locator('.nav-item[aria-current=page]').innerText().then((s) => s.startsWith('Inventory')), `panels ${there}`);
});

await scenario('the arrow of the chosen category closes and opens it', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.call('save_component', { component: part('LM358', { category: 'ICs', subcategory: 'Op-Amp' }) });
  await h.call('save_component', { component: part('1N4148', { category: 'Diodes', subcategory: 'Signal' }) });
  await h.open();
  const node = page.locator('.tree > li', { has: page.locator('.tree-label', { hasText: /^ICs$/ }) });
  const subs = () => node.locator('.tree-sub').count();
  await node.locator('.tree-row').first().click();
  // The page may draw only every 33 ms.
  await node.locator('.tree-sub').waitFor({ timeout: 2000 }).catch(() => {});
  check('choosing a category opens it', await subs() === 1);
  await node.locator('.tree-toggle').click();
  check('the arrow closes it', await subs() === 0, String(await subs()));
  await node.locator('.tree-toggle').click();
  check('and opens it again', await subs() === 1);
  await node.locator('.tree-row').first().press('ArrowLeft');
  check('the left arrow key closes it too', await subs() === 0);
  check('the category stays chosen', await node.locator('.tree-row').first().getAttribute('aria-current') === 'true');
  await page.locator('#category-search').fill('op-amp');
  check('a search opens the group that it found something in', await subs() === 1);
  await node.locator('.tree-toggle').click();
  check('the arrow closes a found group as well', await subs() === 0, String(await subs()));
});

await scenario('a theme that cannot be stored is said', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  h.fail.set('update_settings', { code: 'database', detail: 'x' });
  await openSettings(h, 'appearance');
  await page.getByRole('radio', { name: 'Nord' }).click();
  await page.waitForTimeout(200);
  check('a notice says that it was not saved', /database/i.test(await toastText(h)), await toastText(h));
  check('the theme goes back', await page.evaluate(() => document.documentElement.dataset.palette) === 'bugra');
});

await scenario('the Drive file name cannot be emptied without a word', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  await openSettings(h, 'drive');
  const field = page.getByLabel('File name');
  const stored = async () => (await h.call('get_settings', {})).drive_base_name;
  const before = await stored();
  await page.waitForTimeout(300); // let the page settle before typing
  await field.fill('');
  await field.blur();
  await page.waitForTimeout(150);
  check('the empty name is refused at its field, which names the one in use', (await page.locator('.settings-main .bg-field-msg-error').allInnerTexts()).join(' ').includes(before),
    (await page.locator('.settings-main .bg-field-msg-error').allInnerTexts()).join(' '));
  check('the stored name stays', await stored() === before);
  await field.fill('my parts');
  await field.press('Enter');
  await page.waitForTimeout(300);
  check('Enter stores a name, and the field shows it as it is used', await stored() === 'my_parts' && await field.inputValue() === 'my_parts', `${await stored()} / ${await field.inputValue()}`);
  await field.fill('my parts');
  await field.blur();
  await page.waitForTimeout(300);
  check('also when the used name did not change', await field.inputValue() === 'my_parts', await field.inputValue());
});

await scenario('a setting takes a number as the screen writes it', { locale: 'tr-TR' }, async (h) => {
  const { page } = h;
  await h.open();
  await openSettings(h, 'parts');
  const count = page.locator('.settings-main input.num').first();
  await count.fill('1.000');
  await count.press('Enter');
  await page.waitForTimeout(300);
  check('1.000 is a thousand', (await h.call('get_settings', {})).default_quantity === 1000, `${(await h.call('get_settings', {})).default_quantity} ${(await page.locator('.bg-field-msg-error').allInnerTexts()).join('')}`);
  await count.fill('1,5');
  await count.press('Enter');
  check('one and a half is refused', (await page.locator('.bg-field-msg-error').count()) === 1 && (await h.call('get_settings', {})).default_quantity === 1000);
});

await scenario('the window frame follows the theme', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  await page.waitForTimeout(200);
  const before = h.state.frame;
  const shown = () => page.evaluate(() => document.documentElement.dataset.palette);
  check('it has the theme of the page', before === await shown(), `${before} / ${await shown()}`);
  await openSettings(h, 'appearance');
  await page.getByRole('radio', { name: 'Nord' }).click();
  await page.waitForTimeout(300);
  check('and changes with it', h.state.frame !== before && h.state.frame === await shown(), `${h.state.frame} / ${await shown()}`);
});

await scenario('the browser extension is set up from the settings', { locale: 'tr-TR' }, async (h) => {
  const { page } = h;
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await h.open();
  await page.locator('.nav-item').nth(2).click();
  await page.getByRole('button', { name: 'Eklentiyi kur' }).click();
  const section = page.locator('.settings-section', { has: page.locator('#settings-extension') });
  await section.getByText('Program Files').waitFor();
  check('the import page leads to its section', await section.locator('h2').evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }));
  await section.getByRole('button', { name: 'Yolu kopyala' }).click();
  await page.waitForTimeout(200);
  check('the path is copied', (await page.evaluate(() => navigator.clipboard.readText())).endsWith('extension'));
  await section.getByRole('button', { name: 'Klasörü aç' }).click();
  await page.waitForTimeout(200);
  check('the folder opens', h.state.opened.includes('folder:extension'), h.state.opened.join());
  await section.getByRole('switch').click();
  await page.waitForTimeout(300);
  check('lists from it can be switched off', (await h.call('get_settings', {})).browser_links === false);
});

await scenario('the shortcuts work on a Russian and an Arabic keyboard', { locale: 'ru-RU' }, async (h) => {
  const { page } = h;
  await h.open();
  const press = (key, code) => page.evaluate(([k, c]) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: c, ctrlKey: true, bubbles: true, cancelable: true })), [key, code]);
  for (const [name, key, code] of [['Russian Ctrl+K', 'л', 'KeyK'], ['Russian Ctrl+comma', 'б', 'Comma'], ['Arabic Ctrl+K', 'ن', 'KeyK'], ['Arabic Ctrl+comma', 'و', 'Comma']]) {
    await press(key, code);
    check(`${name} opens its window`, await page.locator('.bg-scrim').waitFor({ timeout: 2000 }).then(() => true, () => false));
    await page.keyboard.press('Escape');
    await page.locator('.bg-scrim').waitFor({ state: 'detached' });
  }
  await press('а', 'KeyF');
  check('Russian Ctrl+F goes to the search', await page.locator('#inventory-search:focus').waitFor({ timeout: 2000 }).then(() => true, () => false));
});

await scenario('an open menu closes when something else is used', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  // What Tauri does on a drag region, set up before the app: the press goes no further than the document.
  await page.addInitScript(() => document.addEventListener('mousedown', (e) => {
    if (!e.target.hasAttribute?.('data-tauri-drag-region')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }));
  await h.open();
  const menu = page.getByRole('menu');
  const gone = () => menu.waitFor({ state: 'detached', timeout: 1500 }).then(() => true, () => false);
  await page.locator('.titlebar-app').click();
  await menu.waitFor();
  const bar = await page.locator('.titlebar').boundingBox();
  const free = await page.evaluate(({ y, width }) => {
    for (let x = 200; x < width; x += 10) if (document.elementFromPoint(x, y)?.hasAttribute('data-tauri-drag-region')) return x;
    return null;
  }, { y: bar.y + bar.height / 2, width: bar.width });
  await page.mouse.click(free, bar.y + bar.height / 2);
  check('a press on the free room of the title bar', await gone(), `x ${free}`);
  await page.locator('.titlebar-app').click();
  if (!(await menu.count())) await page.locator('.titlebar-app').click();
  await menu.waitFor();
  await page.keyboard.press('Control+k');
  await page.locator('.bg-scrim').waitFor();
  check('the command search', await gone());
});

finish('shell-controls');
