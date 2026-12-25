// The window itself: the title bar, the command search, the settings, the themes and the update.
import { becomes, check, finish, openSettings, part, rowFor, scenario, toastText } from '../scenario.mjs';

const focused = (page) => page.evaluate(() => document.activeElement?.getAttribute('data-section') ?? document.activeElement?.className);
const NEW = {
  status: 'available', current: '1.0.0-beta.1', latest: '1.0.0-beta.2', url: 'https://github.com/bugragungoz/component-inventory/releases/tag/v1.0.0-beta.2',
  published_at: '2026-12-20T10:00:00Z', notes: '### Added\n\n- **Themes**\n', file: { name: 'setup.exe', size: 4_000_000 }, no_file: null, error: null,
};
const asked = (h, cmd) => h.state.calls.filter((c) => c === cmd).length;

await scenario('the title bar moves, sizes and closes the window', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  const bar = page.locator('.titlebar');
  for (const name of ['Minimize', 'Restore down', 'Close']) await bar.getByRole('button', { name, exact: true }).click();
  await page.waitForTimeout(100);
  check('its three buttons reach the window', h.state.window.join() === 'minimize,maximize,close', h.state.window.join());
  const corner = await page.locator('.win-close').evaluate((el) => { const r = el.getBoundingClientRect(); return [innerWidth - r.right, r.top]; });
  check('the close button fills the corner', corner[0] === 0 && corner[1] === 0, corner.join());
  await h.emit('window-state', { maximized: false, fullscreen: false, focused: true });
  check('the middle button follows the window', await bar.getByRole('button', { name: 'Maximize', exact: true }).isVisible());
  await h.emit('window-state', { maximized: false, fullscreen: false, focused: false });
  check('a window behind others is muted', await page.locator('.titlebar.is-behind').count() === 1);
  await h.emit('window-state', { maximized: false, fullscreen: true, focused: true });
  await page.waitForTimeout(100);
  check('the bar stays in full screen, and its middle button leads out', await bar.getByRole('button', { name: 'Restore down' }).isVisible());
  await h.emit('window-state', { maximized: true, fullscreen: false, focused: true });
  const drags = await page.locator('.titlebar-room').getAttribute('data-tauri-drag-region');
  check('the free room moves the window', drags !== null && drags !== 'false');
  // A dialog covers the page, not the way out.
  await openSettings(h, 'parts');
  h.state.window.length = 0;
  await page.locator('.win-minimize').click();
  check('the window buttons work over an open dialog', h.state.window.join() === 'minimize' && await page.locator('.settings').isVisible());
});

await scenario('without the own title bar the window buttons go and the menu stays', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.call('update_settings', { patch: { own_title_bar: false } });
  await h.open();
  check('Windows draws the buttons', await page.locator('.win-button').count() === 0);
  check('the menu and the pages are still there', await page.locator('button.titlebar-app').isVisible() && await page.locator('.nav-item').count() === 4);
  await openSettings(h, 'appearance');
  await page.getByRole('switch', { name: "The app's own title bar" }).click();
  await page.waitForTimeout(300);
  check('switched on, the window is told and the buttons come', h.state.window.includes('size 100, own bar true') && await page.locator('.win-button').count() === 3, h.state.window.join());
});

await scenario('keys: command search, settings, size, full screen, undo', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.call('save_component', { component: part('LM358') });
  await h.open();
  await page.keyboard.press('Control+k');
  const field = page.getByRole('combobox', { name: 'Search commands' });
  check('Ctrl+K opens the search with the field focused', await field.evaluate((el) => el === document.activeElement));
  await field.fill('dark');
  const found = (await page.getByRole('option').allInnerTexts()).join(' | ');
  check('a word that is not in the name finds it', /Theme/.test(found), found);
  await field.fill('fill the scr');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  check('a setting opens its section with the setting in view', await page.getByRole('switch', { name: 'Fill the screen at the start' }).evaluate((el) => {
    const r = el.getBoundingClientRect();
    const box = el.closest('.settings-main').getBoundingClientRect();
    return r.top >= box.top && r.bottom <= box.bottom;
  }));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await field.fill('zzzz');
  check('no match says so', await page.locator('.commands-none').isVisible());
  await field.fill('nord');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  check('a theme is chosen by its name', await page.evaluate(() => document.documentElement.dataset.palette) === 'nord' && (await h.call('get_settings', {})).theme === 'nord');

  await page.keyboard.press('Control+,');
  check('Ctrl+, opens the settings on the first section', await focused(page) === 'appearance', await focused(page));
  await page.keyboard.press('Control+k');
  check('nothing opens over a dialog', await field.count() === 0);
  await page.keyboard.press('Control+=');
  await page.waitForTimeout(200);
  check('the interface grows, also over the settings', (await h.call('get_settings', {})).interface_size === 110 && h.state.window.includes('size 110, own bar true'), h.state.window.join());
  await page.keyboard.press('Control+0');
  await page.waitForTimeout(200);
  check('Ctrl+0 goes back', (await h.call('get_settings', {})).interface_size === 100);
  await page.keyboard.press('F11');
  await page.waitForTimeout(100);
  check('F11 asks for the full screen', h.state.window.includes('fullscreen'));
  await page.keyboard.press('Escape');

  await rowFor(h, 'LM358').locator('.code-cell').click();
  await rowFor(h, 'LM358').press('Delete');
  await rowFor(h, 'LM358').waitFor({ state: 'detached' });
  await page.locator('#inventory-search').click();
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(200);
  check('Ctrl+Z in a field belongs to its text', (await h.call('list_components', {})).length === 0);
  await page.locator('.bg-snackbar').waitFor({ state: 'detached', timeout: 9000 });
  await page.locator('#inventory-search').blur();
  await page.keyboard.press('Control+z');
  check('Ctrl+Z works after the notice is gone', await becomes(async () => (await h.call('list_components', {})).length === 1));
  await page.locator('.bg-snackbar', { hasText: 'LM358 restored' }).waitFor();
  await page.keyboard.press('Control+z');
  check('with nothing left it says so', await becomes(async () => (await toastText(h)).includes('nothing to undo')), await toastText(h));
});

await scenario('the settings: one size, each section from its top, the theme by keyboard', { locale: 'tr-TR' }, async (h) => {
  const { page } = h;
  await h.open();
  await openSettings(h, 'appearance');
  const size = () => page.locator('.settings').evaluate((el) => `${el.offsetWidth}x${el.offsetHeight}`);
  const first = await size();
  await page.locator('.settings-main').evaluate((el) => { el.scrollTop = 400; });
  const sizes = [];
  for (const s of ['parts', 'backups', 'drive', 'extension', 'about', 'appearance']) {
    await page.locator(`[data-section=${s}]`).click();
    sizes.push(await size());
    if (await page.locator('.settings-main').evaluate((el) => el.scrollTop) !== 0) sizes.push(`${s} is not at its top`);
  }
  check('the window keeps its size and every section opens at its top', sizes.every((x) => x === first), [first, ...sizes].join(' '));
  const palette = () => page.evaluate(() => document.documentElement.dataset.palette);
  await page.locator('.theme[data-id=bugra]').click();
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.documentElement.dataset.palette === 'bugra-light', null, { timeout: 5000 }).catch(() => {});
  check('the right arrow chooses the next theme', await palette() === 'bugra-light', await palette());
  await page.keyboard.press('End');
  await page.waitForFunction(() => document.documentElement.dataset.palette === [...document.querySelectorAll('.theme')].at(-1).dataset.id, null, { timeout: 5000 }).catch(() => {});
  const last = await palette();
  check('End chooses the last', last === await page.locator('.theme').last().getAttribute('data-id') && await page.locator('.theme[aria-checked=true]').count() === 1, last);
  check('one theme takes part in the Tab order', await page.locator('.theme[tabindex="0"]').count() === 1);
  await page.keyboard.press('Escape');
  check('Escape closes, and the focus goes back to the button', await page.locator('.settings').count() === 0 && (await focused(page)).includes('titlebar-settings'), await focused(page));
  await page.reload();
  await page.waitForSelector('#main');
  check('the theme is there after a new start', await palette() === last, await palette());
});

await scenario('a question asked from the settings stands in front of them', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.call('save_custom_column', { column: { id: null, col_label: 'Shelf', col_type: 'text', is_visible: true, order_index: 0 } });
  await h.open();
  await openSettings(h, 'appearance');
  await page.locator('.settings-main .plain-list button').first().click();
  const cancel = page.locator('.bg-dialog-question [data-cancel]');
  await cancel.click({ timeout: 3000 });
  check('it can be answered, and the settings stay open', await page.locator('.bg-dialog-question').count() === 0 && await page.locator('.settings').isVisible());
});

await scenario('an update: seen in the status bar, loaded and installed from About', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  h.state.update = () => NEW;
  let finishLoad;
  h.state.download = () => new Promise((done) => { finishLoad = () => done({ version: '1.0.0-beta.2' }); });
  await h.open();
  const said = page.locator('.status-update');
  await said.waitFor({ timeout: 8000 });
  check('the status bar names it, and no notice does', (await said.innerText()) === '1.0.0-beta.2 is available' && await page.locator('.bg-snackbar').count() === 0);
  await said.click();
  const box = page.locator('.update');
  check('it opens About with the notes', (await box.innerText()).includes('December 20, 2026') && await box.locator('li', { hasText: 'Themes' }).isVisible(), await box.innerText());
  await box.getByRole('button', { name: 'Download the update' }).click();
  await h.emit('update-progress', { done: 1_000_000, total: 4_000_000 });
  await page.waitForTimeout(100);
  check('the progress is shown', (await box.innerText()).includes('1.0 MB of 4.0 MB') && await box.getByRole('progressbar').getAttribute('aria-valuenow') === '25', await box.innerText());
  finishLoad();
  await box.getByRole('button', { name: 'Close and update' }).click();
  await page.waitForTimeout(200);
  check('the installer is started only by the second click', h.state.installed === true);
});

await scenario('an update that fails says why and can be tried again', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  h.state.update = () => NEW;
  h.state.download = () => { throw { code: 'checksum', detail: '' }; };
  await h.open();
  await page.locator('.status-update').click({ timeout: 8000 });
  const box = page.locator('.update');
  await box.getByRole('button', { name: 'Download the update' }).click();
  await box.getByRole('alert').waitFor();
  check('a broken file is named', (await box.innerText()).includes('did not arrive whole'), await box.innerText());
  h.state.download = () => ({ version: '1.0.0-beta.2' });
  await box.getByRole('button', { name: 'Try again' }).click();
  check('the second try gets it', await box.getByRole('button', { name: 'Close and update' }).waitFor({ timeout: 3000 }).then(() => true, () => false));
});

for (const locale of ['tr-TR', 'ar-SA']) {
  await scenario(`the author's name in About, ${locale}`, { locale }, async (h) => {
    await h.open();
    await h.page.keyboard.press('Control+,');
    check(`${locale}: only About names the author`, await h.page.locator('.settings-author').count() === 0);
    await h.page.locator('[data-section=about]').click();
    check(`${locale}: the name is the same in every language`, await h.page.locator('.settings-author').innerText() === 'bugra');
    await h.page.screenshot({ path: `test-results/about-${locale}.png` });
  });
}

await scenario('an update that was not installed is told once', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  h.state.updateFailure = { version: '1.0.0-beta.2', code: 'cancelled', detail: '' };
  await h.open();
  const said = page.locator('.bg-snackbar', { hasText: 'Version 1.0.0-beta.2 was not installed. The installation was cancelled.' });
  await said.waitFor({ timeout: 5000 });
  await said.getByRole('button', { name: 'About' }).click();
  check('it leads to About', await page.locator('.settings .update').isVisible());
});

await scenario('a copy without an installer is sent to the page, a silent failure stays silent', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  h.fail.set('check_update', { code: 'network', detail: '' });
  await h.open();
  await page.waitForTimeout(1000);
  check('no word about a failed question at the start', await page.locator('.bg-snackbar, .status-update').count() === 0);
  await openSettings(h, 'about');
  const box = page.locator('.update');
  const look = box.getByRole('button', { name: 'Look for a new version' });
  await look.click();
  await box.getByRole('alert').waitFor();
  check('a question that was asked for says that it failed', (await box.innerText()).includes('could not be reached'));
  h.fail.delete('check_update');
  h.state.update = () => ({ ...NEW, file: null });
  await box.getByRole('button', { name: 'Try again' }).click();
  await box.getByRole('button', { name: 'Its page' }).click();
  await page.waitForTimeout(100);
  check('there is no download, only the page', await box.getByRole('button', { name: 'Download the update' }).count() === 0 && h.state.opened.some((u) => u.includes('v1.0.0-beta.2')));
});

await scenario('an installed copy is not told that it was not installed', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  let reason = 'no_installer';
  h.state.update = () => ({ ...NEW, file: null, no_file: reason });
  await h.open();
  await page.locator('.status-update').click({ timeout: 8000 });
  const box = page.locator('.update');
  check('the version has no installer for it', (await box.innerText()).includes('found no installer for this copy') && !(await box.innerText()).includes('not set up by an installer'), await box.innerText());
  reason = 'not_installed';
  await page.reload();
  await page.locator('.status-update').click({ timeout: 8000 });
  check('a copy that no installer made is told so', (await box.innerText()).includes('not set up by an installer'), await box.innerText());
});

await scenario('"Try again" repeats the step that failed', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  h.state.update = () => NEW;
  await h.open();
  await page.locator('.status-update').waitFor({ timeout: 8000 });
  const box = page.locator('.update');
  const again = box.getByRole('button', { name: 'Try again' });
  const look = async () => {
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Search commands' }).fill('look for a new version');
    await page.keyboard.press('Enter');
  };

  h.fail.set('check_update', { code: 'network', detail: '' });
  await look();
  await box.getByRole('alert').waitFor();
  h.fail.delete('check_update');
  await again.click();
  await box.getByRole('button', { name: 'Download the update' }).waitFor({ timeout: 3000 }).catch(() => null);
  check('a failed question is asked again, and nothing is downloaded', asked(h, 'check_update') === 3 && asked(h, 'download_update') === 0, h.state.calls.filter((c) => /update$/.test(c)).join());

});

await scenario('an installer that is gone from GitHub is looked up anew', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  h.state.update = () => NEW;
  h.fail.set('download_update', { code: 'not_found', detail: '' });
  await h.open();
  await page.locator('.status-update').click({ timeout: 8000 });
  const box = page.locator('.update');
  await box.getByRole('button', { name: 'Download the update' }).click();
  await box.getByRole('alert').waitFor();
  check('a missing installer is named, with the way to its page', (await box.innerText()).includes('no longer there') && await box.getByRole('button', { name: 'Its page' }).isVisible(), await box.innerText());
  h.fail.delete('download_update');
  await box.getByRole('button', { name: 'Try again' }).click();
  await box.getByRole('button', { name: 'Close and update' }).waitFor({ timeout: 3000 });
  check('the same address is not tried for ever', asked(h, 'check_update') === 2 && asked(h, 'download_update') === 2, `${asked(h, 'check_update')}, ${asked(h, 'download_update')}`);

});

await scenario('an installation that did not start is started again', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  h.state.update = () => NEW;
  h.fail.set('install_update', { code: 'not_started', detail: '' });
  await h.open();
  await page.locator('.status-update').click({ timeout: 8000 });
  const box = page.locator('.update');
  await box.getByRole('button', { name: 'Download the update' }).click();
  await box.getByRole('button', { name: 'Close and update' }).click();
  await box.getByRole('alert').waitFor();
  check('the reason is not the disk', (await box.innerText()).includes('could not start') && !(await box.innerText()).includes('disk'), await box.innerText());
  h.fail.delete('install_update');
  await box.getByRole('button', { name: 'Try again' }).click();
  await page.waitForTimeout(200);
  check('the second try needs no second download', h.state.installed === true && asked(h, 'download_update') === 1, `${asked(h, 'install_update')}, ${asked(h, 'download_update')}`);
});

await scenario('a downloaded file that is gone is downloaded again', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  h.state.update = () => NEW;
  await h.open();
  await page.locator('.status-update').click({ timeout: 8000 });
  const box = page.locator('.update');
  await box.getByRole('button', { name: 'Download the update' }).click();
  h.fail.set('install_update', { code: 'not_found', detail: '' });
  await box.getByRole('button', { name: 'Close and update' }).click();
  await box.getByRole('alert').waitFor();
  await box.getByRole('button', { name: 'Try again' }).click();
  await box.getByRole('button', { name: 'Close and update' }).waitFor({ timeout: 3000 }).catch(() => null);
  check('it is ready once more', asked(h, 'download_update') === 2 && asked(h, 'install_update') === 1, `${asked(h, 'download_update')}, ${asked(h, 'install_update')}`);
});

await scenario('a click during the question of the start gets its answer', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  h.fail.set('check_update', { code: 'network', detail: '' });
  h.delay.set('check_update', 2500);
  await h.open();
  while (asked(h, 'check_update') === 0) await page.waitForTimeout(100);
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Search commands' }).fill('look for a new version');
  await page.keyboard.press('Enter');
  const said = await page.locator('.update').getByRole('alert').waitFor({ timeout: 5000 }).then(() => true, () => false);
  check('it says that it failed, and asked only once', said && asked(h, 'check_update') === 1, String(asked(h, 'check_update')));
});

await scenario('an answer from before the question of the start stays', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  h.state.update = () => NEW;
  await h.open();
  await openSettings(h, 'about');
  await page.locator('.update').getByRole('button', { name: 'Look for a new version' }).click();
  await page.locator('.update').getByRole('button', { name: 'Download the update' }).waitFor();
  const early = asked(h, 'check_update');
  await page.waitForTimeout(5000);
  check('it is not asked a second time', early === 1 && asked(h, 'check_update') === 1, `${early}, ${asked(h, 'check_update')}`);
});

await scenario('the tips are shown once, on the empty inventory', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  check('three tips on the first day', await page.locator('.tips li').count() === 3);
  await page.getByRole('button', { name: 'Got it' }).click();
  await page.locator('.tips').waitFor({ state: 'detached' });
  await page.reload();
  await page.waitForSelector('#main');
  await page.waitForTimeout(200);
  check('closed, they do not come back', await page.locator('.tips').count() === 0);
});

/** Asks the window to close, as its X, Quit, Alt+F4 and the taskbar all do. */
const askToClose = async (h) => {
  h.state.closed = false;
  await h.emit('tauri://close-requested', null);
  await h.page.waitForTimeout(400);
};
const question = (h) => h.page.locator('.bg-dialog-question');
const LIST = 'Part,Qty\nNE555,10\nLM358,5\n';
const openReview = async (h) => {
  await h.page.keyboard.press('Control+i');
  await h.page.locator('input[type=file]').first().setInputFiles({ name: 'order.csv', mimeType: 'text/csv', buffer: Buffer.from(LIST) });
  await h.page.locator('.review').waitFor();
};

await scenario('closing with a half-filled part form asks once', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  await page.keyboard.press('Control+n');
  await askToClose(h);
  check('an empty form does not hold the window', h.state.closed && h.state.asksBeforeClosing === false && await question(h).count() === 0);
  await page.locator('#edit-part-code').fill('LM317');
  await askToClose(h);
  check('a typed one asks first, and the shell brings the window to the front', !h.state.closed && h.state.asksBeforeClosing === true && (await question(h).innerText()).includes('part form'));
  await askToClose(h);
  check('a second X does not ask twice', !h.state.closed && await question(h).count() === 1);
  await page.locator('[data-cancel]').click();
  await page.waitForTimeout(100);
  check('no keeps the window, the text and the focus', !h.state.closed && await question(h).count() === 0
    && await page.locator('#edit-part-code').evaluate((el) => el.value === 'LM317' && el === document.activeElement));
  await page.keyboard.press('Escape');
  await askToClose(h);
  check('it takes the place of the question of the form', await question(h).count() === 1 && (await question(h).innerText()).includes('Close and lose'));
  await page.locator('[data-confirm]').click();
  await page.waitForTimeout(200);
  check('yes closes', h.state.closed === true);
});

await scenario('closing with a corrected import review asks, from any page', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  await openReview(h);
  await askToClose(h);
  check('a review without corrections does not hold the window', h.state.closed === true);
  await page.locator('.col-pack input').first().fill('4');
  await askToClose(h);
  check('a number still being typed counts', !h.state.closed && (await question(h).innerText()).includes('1 line in the import review'));
  await page.locator('[data-cancel]').click();
  await page.locator('.nav-item').first().click();
  await askToClose(h);
  check('another page does not hide it', !h.state.closed && await question(h).count() === 1);
  // A page that cannot show the question must not keep the window.
  await page.locator('[data-cancel]').click();
  await page.evaluate(() => { document.getElementById('app').remove(); });
  await askToClose(h);
  await page.waitForTimeout(1200);
  check('a broken page closes', h.state.closed === true);
});

await scenario('"Close and update" asks before the installer starts', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  h.state.update = () => NEW;
  await h.open();
  await openReview(h);
  await page.locator('.col-pack input').first().fill('4');
  await page.locator('.status-update').click({ timeout: 8000 });
  await page.getByRole('button', { name: 'Download the update' }).click();
  const install = page.getByRole('button', { name: 'Close and update' });
  await install.click();
  await question(h).waitFor({ timeout: 3000 });
  check('the installer waits for the answer', !h.state.installed);
  await page.locator('[data-cancel]').click();
  await page.waitForTimeout(200);
  check('no leaves everything as it was', !h.state.installed && await install.isEnabled());
  await install.click();
  await page.locator('[data-confirm]').click();
  await page.waitForTimeout(200);
  check('yes starts it', h.state.installed === true);
  await askToClose(h);
  check('the closing that follows does not ask again', h.state.closed === true && await question(h).count() === 0);
});

await scenario('a settings field keeps what was typed, or says that it did not', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  await openSettings(h, 'parts');
  const low = page.getByLabel('Low stock', { exact: false }).first();
  h.delay.set('update_settings', 500);
  await low.fill('77');
  await h.emit('tauri://close-requested', null);
  await page.waitForTimeout(200);
  check('the window waits for the number', !h.state.closed);
  await page.waitForTimeout(700);
  check('and closes when it is stored', h.state.closed === true && (await h.call('get_settings', {})).low_stock_threshold === 77);
  h.delay.clear();
  await low.fill('9999999');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check('closed with a number out of range, a notice says what stayed', /77 stays/.test(await toastText(h)) && (await h.call('get_settings', {})).low_stock_threshold === 77, await toastText(h));
  await openSettings(h, 'drive');
  const name = page.getByLabel('File name', { exact: false }).first();
  const stored = (await h.call('get_settings', {})).drive_base_name;
  await name.fill('');
  await page.locator('[data-section=parts]').click();
  await page.waitForTimeout(200);
  check('so does the empty file name when the section changes', (await toastText(h)).includes(`${stored} stays`), await toastText(h));
});

await scenario('a window button leaves the focus alone, and Tab stays in the dialog', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  await openSettings(h, 'parts');
  await page.locator('.win-maximize').click();
  check('the focus stays in the dialog', await focused(page) === 'parts', await focused(page));
  const inside = () => page.evaluate(() => !!document.activeElement.closest('.settings'));
  await page.locator('.win-maximize').evaluate((el) => el.focus());
  await page.keyboard.press('Tab');
  check('Tab from outside comes back in', await inside(), await focused(page));
  await page.locator('.win-maximize').evaluate((el) => el.focus());
  await page.keyboard.press('Shift+Tab');
  check('and Shift+Tab as well', await inside(), await focused(page));
});

await scenario('full screen: the bar does not move the window, and a double click leaves', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  const regions = () => page.locator('[data-tauri-drag-region]').count();
  check('in a window the bar moves it', await regions() > 0);
  await page.locator('.titlebar-room').dblclick();
  check('a double click there is left to the shell', h.state.window.length === 0, h.state.window.join());
  await h.emit('window-state', { maximized: false, fullscreen: true, focused: true });
  await page.waitForTimeout(100);
  check('in full screen nothing does', await regions() === 0);
  await page.locator('.titlebar-room').dblclick();
  await page.waitForTimeout(100);
  check('a double click leaves full screen', h.state.window.join() === 'maximize', h.state.window.join());
});

await scenario('with the bar of Windows no own buttons flash at the start', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.call('update_settings', { patch: { own_title_bar: false } });
  // What the shell's first script leaves on the page.
  await page.addInitScript(() => {
    new MutationObserver((_, o) => { if (document.documentElement) { document.documentElement.dataset.titleBar = 'system'; o.disconnect(); } }).observe(document, { childList: true });
  });
  h.delay.set('get_settings', 600);
  await page.goto(`${h.origin}/`);
  await page.locator('.boot').waitFor();
  check('none while the inventory loads', await page.locator('.win-button').count() === 0);
  await page.waitForSelector('#main');
  check('and none after', await page.locator('.win-button').count() === 0);
});

for (const locale of ['tr-TR', 'de-DE', 'ru-RU', 'ar', 'en-US', 'zh-CN']) {
  await scenario(`the way to a new version fits the smallest window (${locale})`, { locale, viewport: { width: 640, height: 400 } }, async (h) => {
    const { page } = h;
    h.state.update = () => NEW;
    for (let i = 0; i < 30; i++) await h.call('save_component', { component: part(`P${i}`, { quantity: 0 }) });
    await h.open();
    await h.emit('backup-created', { file_name: 'x.db', kind: 'auto', size: 1, created_at: '2026-12-22 10:15:00', parts: 30 });
    const said = page.locator('.status-update');
    await said.waitFor({ timeout: 8000 });
    const fits = () => said.evaluate((el) => { const r = el.getBoundingClientRect(); return { ok: r.left >= 0 && r.right <= innerWidth && el.scrollWidth <= el.clientWidth, at: `${r.left} to ${r.right}` }; });
    let at = await fits();
    check('it is whole', at.ok, at.at);
    await h.emit('sync-status', { state: 'error', last_error: 'The folder of the Drive copy cannot be reached at the moment, because the drive is gone', last_sync_at: null, folder: 'G:/x', files: [], other: null });
    await page.waitForTimeout(100);
    at = await fits();
    check('also beside a long Drive error', at.ok, at.at);
    if (locale === 'ar') check('the version is in its order', (await said.innerText()).includes('\u20661.0.0-beta.2\u2069'), await said.innerText());
  });
}

finish('window');
