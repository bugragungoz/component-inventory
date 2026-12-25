// The projects screen when things go wrong or fast: texts that store themselves, refused numbers,
// a core that fails or is slow, notes of the lines, and adding a part without the mouse.
import { check, finish, part, rowFor, scenario, toastText } from '../scenario.mjs';

/** The Projects view with one project; `window.__fail` names the calls that fail, `__slow` the ones that take 300 ms. */
async function openProjects(h, { parts = [part('NE555P', { category: 'ICs', quantity: 7, description: 'Timer' })], lines = [], view = true } = {}) {
  const { page } = h;
  page.setDefaultTimeout(4000);
  for (const p of parts) await h.call('save_component', { component: p });
  const project = await h.call('create_project', { name: 'Weather station' });
  const ids = Object.fromEntries((await h.call('list_components', {})).map((c) => [c.part_code, c.id]));
  if (lines.length) await h.call('add_bom_lines', { lines: lines.map(([code, qty, note = '']) => ({ project_id: project.id, component_id: ids[code], required_qty: qty, note, add_to_existing: false })) });
  await h.open();
  await page.evaluate(() => {
    const real = window.__TAURI_INTERNALS__.invoke;
    window.__fail = [];
    window.__slow = [];
    window.__TAURI_INTERNALS__.invoke = async (cmd, args, options) => {
      if (window.__fail.includes(cmd)) throw { code: 'database', detail: 'the database is locked' };
      if (window.__slow.includes(cmd)) await new Promise((r) => setTimeout(r, 300));
      return real(cmd, args, options);
    };
  });
  if (view) {
    await page.getByRole('button', { name: 'Projects' }).click();
    await page.getByRole('tab', { name: 'Parts list' }).waitFor();
  }
  return {
    project, ids,
    fail: (...cmds) => page.evaluate((c) => { window.__fail = c; }, cmds),
    slow: (...cmds) => page.evaluate((c) => { window.__slow = c; }, cmds),
    stored: async () => (await h.call('list_projects', {})).find((p) => p.id === project.id),
    list: async () => (await h.call('list_bom', { id: project.id })).map((l) => `${l.part_code} ${l.required_qty}${l.note ? ` ${l.note}` : ''}`).join('; '),
  };
}
const undo = (page) => page.locator('.snackbars').getByRole('button', { name: 'Undo' }).last();
const retry = (page) => page.locator('.snackbars').getByRole('button', { name: 'Try again' }).last();
const visible = (locator) => locator.waitFor({ timeout: 2500 }).then(() => true, () => false);

await scenario('the texts of a project are stored while they are typed', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const { stored, fail } = await openProjects(h);
  await page.getByRole('tab', { name: 'Notes' }).click();
  await page.getByRole('textbox', { name: 'Notes' }).pressSequentially('solder U1 first');
  await page.waitForTimeout(1300);
  check('a moment after the last key, without leaving the field', (await stored()).notes === 'solder U1 first', JSON.stringify((await stored()).notes));
  await page.getByRole('textbox', { name: 'Description' }).pressSequentially('for the balcony');
  await h.emit('tauri://close-requested', null);
  await page.waitForTimeout(300);
  check('and before the window closes', (await stored()).description === 'for the balcony' && h.state.closed === true, JSON.stringify((await stored()).description));

  const name = page.getByRole('textbox', { name: 'Project name', exact: true });
  await name.fill('Balcony station');
  await name.press('Enter');
  await page.waitForTimeout(200);
  check('Enter stores the name, and the list on the left shows it', (await stored()).name === 'Balcony station' && await page.locator('.project-row').innerText().then((s) => s.includes('Balcony station')));
  await name.fill('');
  await page.getByRole('textbox', { name: 'Notes' }).click();
  check('an empty name is not stored and the old one comes back', (await name.inputValue()) === 'Balcony station' && (await stored()).name === 'Balcony station');

  await fail('update_project');
  await page.getByRole('textbox', { name: 'Notes' }).fill('solder U2 first');
  await page.getByRole('tab', { name: 'Schematic' }).click();
  check('a failure is said', await visible(page.getByText('What you typed is not saved yet: ')), await toastText(h));
  await fail();
  await retry(page).click().catch(() => {});
  await page.waitForTimeout(300);
  check('"Try again" stores it and takes the notice away', (await stored()).notes === 'solder U2 first' && (await page.getByText('What you typed is not saved yet').count()) === 0, JSON.stringify((await stored()).notes));
});

await scenario('a needed count that is not stored does not stay in the field', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const { fail, list } = await openProjects(h, { lines: [['NE555P', 2]] });
  const field = page.getByRole('textbox', { name: 'Pieces of NE555P needed' });
  for (const typed of ['0', '1.5', 'two']) {
    await field.fill(typed);
    await field.press('Tab');
    check(`"${typed}" is refused, the stored count comes back and the message fits`, (await field.inputValue()) === '2' && (await list()) === 'NE555P 2' && await visible(page.getByText('a whole number from 1 up').last()), `${await field.inputValue()} / ${await toastText(h)}`);
    await page.locator('.snackbars').getByRole('button', { name: 'Close' }).last().click().catch(() => {});
  }
  await fail('update_bom_line');
  await field.fill('30');
  await field.press('Tab');
  await page.waitForTimeout(200);
  check('the same when it could not be written', (await field.inputValue()) === '2', await field.inputValue());
  await fail();
  await field.fill('30');
  await field.press('Tab');
  await page.waitForTimeout(300);
  check('a good count is stored and the shortage follows', (await list()) === 'NE555P 30' && await page.locator('.bom-table').getByText('23 missing').isVisible());
});

await scenario('the note of a line can be read and written', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const { list } = await openProjects(h, { lines: [['NE555P', 2, 'in a socket, U3']] });
  const note = page.getByRole('textbox', { name: 'Note for NE555P' });
  check('it is on the parts list', (await note.inputValue().catch(() => '')) === 'in a socket, U3');
  await note.fill('in a socket, U3, U4').catch(() => {});
  await note.press('Tab').catch(() => {});
  await page.waitForTimeout(200);
  check('and what is typed there is stored', (await list()) === 'NE555P 2 in a socket, U3, U4', await list());
  await note.fill('').catch(() => {});
  await page.waitForTimeout(1200);
  check('an emptied note is empty', (await list()) === 'NE555P 2', await list());
});

await scenario('an Undo that fails is said and can be tried again', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const { fail, list } = await openProjects(h, { lines: [['NE555P', 2, 'U3']] });
  await page.getByRole('button', { name: 'Remove NE555P from the list' }).click();
  await undo(page).waitFor();
  await fail('restore_bom_line');
  await undo(page).click();
  check('a removed line', await visible(page.getByText('It could not be undone: ')), await toastText(h));
  await fail();
  await retry(page).click().catch(() => {});
  await page.waitForTimeout(300);
  check('comes back with its note on the second try', (await list()) === 'NE555P 2 U3', await list());

  await page.getByRole('button', { name: 'Delete project' }).click();
  await undo(page).waitFor();
  await fail('restore_project');
  await undo(page).click();
  check('a deleted project', await visible(page.getByText('It could not be undone: ')), await toastText(h));
  await fail();
  await retry(page).click().catch(() => {});
  await page.waitForTimeout(300);
  check('comes back with its line on the second try', await page.locator('.bom-table').getByText('NE555P').isVisible());
});

await scenario('the undo of a removed line leaves a line alone that was added since', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const { project, ids, list } = await openProjects(h, { lines: [['NE555P', 10]] });
  await page.getByRole('button', { name: 'Remove NE555P from the list' }).click();
  await undo(page).waitFor();
  await h.call('upsert_bom_line', { line: { project_id: project.id, component_id: ids.NE555P, required_qty: 4, note: '', add_to_existing: false } });
  await page.keyboard.press('Control+z');
  check('it says so', await visible(page.getByText('NE555P is on the list again. That line was left as it is.')), await toastText(h));
  check('the count is the new one', (await list()) === 'NE555P 4', await list());
});

await scenario('projects that cannot be read say so', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const { fail } = await openProjects(h, { lines: [['NE555P', 2]], view: false });
  await fail('list_projects');
  await page.getByRole('button', { name: 'Projects' }).click();
  check('instead of a spinner that never ends', await visible(page.getByText('The projects could not be read')) && !(await page.locator('.projects-view .spinner').isVisible()));
  await fail('list_bom');
  await page.locator('.projects-view').getByRole('button', { name: 'Try again' }).click().catch(() => {});
  check('the same for a parts list', await visible(page.getByText('The parts list could not be read')));
  await fail();
  await page.locator('.projects-view').getByRole('button', { name: 'Try again' }).click().catch(() => {});
  check('and "Try again" shows it', await visible(page.locator('.bom-table').getByText('NE555P')));
});

await scenario('a part is added with the keyboard alone', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const parts = [part('NE555P', { category: 'ICs', quantity: 7 }), part('NE5532', { category: 'ICs', quantity: 3 }), ...Array.from({ length: 12 }, (_, i) => part(`CR${2032 + i}`, { category: 'Other', quantity: 1 }))];
  const { list } = await openProjects(h, { parts });
  const field = page.getByLabel('Add a part');
  await field.fill('ne555p');
  await field.press('Enter');
  await page.waitForTimeout(100);
  check('a whole code and Enter take the part and go to the count', await page.evaluate(() => document.activeElement?.getAttribute('name')) === 'count');
  await page.keyboard.type('4');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  check('Enter there adds the line and goes back to the search', (await list()) === 'NE555P 4' && await page.evaluate(() => document.activeElement?.getAttribute('name')) === 'part', await list());

  await field.fill('ne55');
  await field.press('ArrowDown');
  await field.press('ArrowDown');
  const active = await field.getAttribute('aria-activedescendant');
  check('the arrow keys choose from the list, and a screen reader hears which', active !== null && (await page.locator(`[id="${active}"]`).getAttribute('aria-selected')) === 'true');
  await field.press('Escape');
  check('Escape closes the list and keeps what was typed', !(await page.locator('.popover-list').isVisible()) && (await field.inputValue()) === 'ne55');
  await field.press('ArrowUp');
  await field.press('Enter');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  check('the chosen one is added', /NE5532 1/.test(await list()), await list());

  await field.fill('cr');
  check('it says how many more there are', await visible(page.getByText('4 more parts match.')));
  await field.fill('xyz');
  check('and when there are none', await visible(page.getByText('No part in your inventory matches.')));
});

await scenario('pressing twice while the core is busy does it once', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const { list, slow } = await openProjects(h);
  await slow('upsert_bom_line', 'create_project');
  await page.getByLabel('Add a part').fill('NE555P');
  await page.locator('.popover-list').getByText('NE555P').click();
  await page.getByRole('button', { name: 'Add', exact: true }).dblclick();
  await page.waitForTimeout(900);
  check('one line with the typed count', (await list()) === 'NE555P 1', await list());
  await page.getByLabel('New project name').fill('Robot arm');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
  check('one project', (await h.call('list_projects', {})).filter((p) => p.name === 'Robot arm').length === 1);
});

await scenario('"Add to project" when something fails or is missing', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const { fail, list } = await openProjects(h, { view: false });
  await rowFor(h, 'NE555P').locator('.code-cell').click();
  const open = async () => {
    await page.getByRole('button', { name: 'Add to project' }).last().click();
    return page.getByRole('dialog');
  };
  const add = (dialog) => dialog.getByRole('button', { name: 'Add', exact: true });
  await fail('list_projects');
  let dialog = await open();
  check('projects that cannot be read are said, and there is nothing to press', await visible(dialog.getByText('The projects could not be read')) && await add(dialog).isDisabled());
  await fail();
  await dialog.getByRole('button', { name: 'Try again' }).click().catch(() => {});
  check('"Try again" shows them', await visible(dialog.getByLabel('Project')));

  await dialog.getByLabel('Project').selectOption({ label: 'New project...' });
  await add(dialog).click();
  const name = dialog.getByLabel('Project name');
  const count = dialog.getByLabel('Pieces needed per part');
  check('a missing name is said at the name, not at the count', (await name.getAttribute('aria-invalid')) === 'true' && (await count.getAttribute('aria-invalid')) === null);
  await name.fill('Robot arm');
  await count.fill('0');
  await add(dialog).click();
  check('a wrong count at the count', (await name.getAttribute('aria-invalid')) === null && (await count.getAttribute('aria-invalid')) === 'true' && await dialog.getByText('a whole number from 1 up').isVisible().catch(() => false));

  await count.fill('3');
  await fail('add_bom_lines');
  await add(dialog).click();
  await page.waitForTimeout(300);
  await fail();
  await add(dialog).click();
  await dialog.waitFor({ state: 'detached' }).catch(() => {});
  const arms = (await h.call('list_projects', {})).filter((p) => p.name === 'Robot arm');
  check('when the parts could not be added, the next try fills the same project', arms.length === 1 && arms[0].line_count === 1, JSON.stringify(arms.map((p) => p.line_count)));

  await h.call('update_project', { patch: { id: (await h.call('list_projects', {})).find((p) => p.name === 'Weather station').id, boards: 4 } });
  dialog = await open();
  await dialog.getByLabel('Project').selectOption({ label: 'Weather station' });
  check('for a project with several boards it says that the count is for one', await visible(dialog.getByText('For one board.')));
  await add(dialog).click();
  await dialog.waitFor({ state: 'detached' }).catch(() => {});
  check('and the count goes on the list as typed', (await list()) === 'NE555P 1', await list());
});

finish('projects-list');
