// A parts list from a KiCad schematic, end to end: what is counted, what is named instead, and what stays.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../harness.mjs';
import { check, finish, part, scenario } from '../scenario.mjs';

const fixture = (name) => path.join(ROOT, 'test-fixtures', 'kicad', name);
const stock = [part('LM358', { category: 'ICs', quantity: 2 }), part('10K', { category: 'Resistors', quantity: 100 }), part('4.7K', { category: 'Resistors', quantity: 100 }),
  part('47K', { category: 'Resistors', quantity: 100 }), part('100NF', { category: 'Capacitors', quantity: 100 })];

async function openSchematic(h, file) {
  const { page } = h;
  for (const p of stock) await h.call('save_component', { component: p });
  const project = await h.call('create_project', { name: 'Mixer' });
  await h.open();
  await page.getByRole('button', { name: 'Projects' }).click();
  await page.getByRole('tab', { name: 'Schematic' }).click();
  h.state.nextSchematic = fixture(file);
  await page.getByRole('button', { name: 'Choose a file' }).click();
  const ids = Object.fromEntries((await h.call('list_components', {})).map((c) => [c.part_code, c.id]));
  const list = async () => Object.fromEntries((await h.call('list_bom', { id: project.id })).map((l) => [l.part_code, `${l.required_qty} ${l.note}`.trim()]));
  const openDialog = async () => {
    await page.getByRole('tab', { name: 'Schematic' }).click();
    await page.getByRole('button', { name: 'Build parts list from it' }).click();
    return page.getByRole('dialog', { name: 'Parts list from the schematic' });
  };
  return { project, ids, list, openDialog };
}

await scenario('a parts list counts what KiCad counts and names the rest', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const { list, openDialog } = await openSchematic(h, 'mixer.kicad_sch');
  await page.locator('.sch-symbols line').first().waitFor({ state: 'attached', timeout: 5000 }).catch(() => {});
  check('the view draws the symbols and the sheets', (await page.locator('.sch-symbols line').count()) > 100 && (await page.locator('.sch-sheets rect').count()) === 4);
  const dialog = await openDialog();
  let text = await dialog.innerText();
  check('it says how many symbols and how many parts', text.includes('18 symbols on the schematic, 14 pieces for one board.'), text.split('\n')[1]);
  check('sheets whose files are not there are named', text.includes('The parts of 3 sheets are not counted') && text.includes('Left channel (channel.kicad_sch), Right channel (channel.kicad_sch), Power (power.kicad_sch)'));
  check('not in stock and not counted are two things', /4 pieces are not in your inventory/.test(text) && /2 parts are not counted/.test(text) && text.includes('R6, R7'), text.split('\n').filter((l) => /not/.test(l)).join(' / '));
  await dialog.locator('input[type=file]').setInputFiles(['channel.kicad_sch', 'power.kicad_sch', 'option.kicad_sch'].map(fixture));
  await dialog.getByText('27 symbols on the schematic').waitFor({ timeout: 3000 }).catch(() => {});
  text = await dialog.innerText();
  check('with the sheet files the count is complete', /\d+ symbols on the schematic, 23 pieces for one board\./.test(text) && !text.includes('sheets are not counted') && /5 parts are not counted/.test(text), text.split('\n')[1]);
  await dialog.getByRole('button', { name: 'Add 5 lines' }).click();
  await dialog.waitFor({ state: 'detached' });
  const now = await list();
  check('4k7, 4.7k, 4700 and 4,7k are one value, 47k is another', now['4.7K'] === '6 R1-R4, R202, R302' && now['47K'] === '1 R8', JSON.stringify(now));
  check('an LM358 with three units is one part, and the sheet that is used twice counts twice', now.LM358 === '2 U1, U2' && now['10K'] === '3 R5, R201, R301' && now['100NF'] === '5 C1-C3, C201, C301', JSON.stringify(now));
});

await scenario('typed counts and notes stay when a parts list is built again', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const { project, ids, list, openDialog } = await openSchematic(h, 'channel.kicad_sch');
  await h.call('add_bom_lines', { lines: [
    { project_id: project.id, component_id: ids.LM358, required_qty: 10, note: 'spare ones in the box', add_to_existing: false },
    { project_id: project.id, component_id: ids['10K'], required_qty: 7, note: '', add_to_existing: false },
  ] });
  await page.getByRole('button', { name: 'Inventory' }).first().click();
  await page.getByRole('button', { name: 'Projects' }).click();
  const before = JSON.stringify(await list());
  let dialog = await openDialog();
  const row = await dialog.locator('tr', { hasText: 'LM358' }).innerText();
  check('the count on the list stands next to the one of the schematic', /LM358\s+1\s+10\s+10\s+U2/.test(row), row.replace(/\s+/g, ' '));
  await dialog.getByRole('button', { name: 'Add 2 lines' }).click();
  await dialog.waitFor({ state: 'detached' });
  let now = await list();
  check('lines that were typed are kept, missing ones are added', now.LM358 === '10 spare ones in the box' && now['10K'] === '7' && now['4.7K'] === '1 R202' && now['100NF'] === '1 C201', JSON.stringify(now));
  await page.locator('.snackbars').getByRole('button', { name: 'Undo' }).click();
  await page.waitForTimeout(400);
  check('one Undo takes the added lines away again', JSON.stringify(await list()) === before, JSON.stringify(await list()));

  dialog = await openDialog();
  await dialog.getByLabel('Lines that are on the list already').selectOption({ label: 'Take the counts of the schematic; notes stay' });
  await dialog.getByRole('button', { name: 'Add 2 lines, change 2' }).click();
  await dialog.waitFor({ state: 'detached' });
  now = await list();
  check('when the owner says so the counts come from the schematic, and a typed note still stays', now.LM358 === '1 spare ones in the box' && now['10K'] === '1 R201', JSON.stringify(now));
  await page.locator('.snackbars').getByRole('button', { name: 'Undo' }).last().click();
  await page.waitForTimeout(400);
  check('one Undo puts counts and notes back', JSON.stringify(await list()) === before, JSON.stringify(await list()));

  dialog = await openDialog();
  await dialog.getByLabel('Lines that are on the list already').selectOption({ label: 'Take the counts of the schematic; notes stay' });
  await dialog.getByRole('button', { name: 'Add 2 lines, change 2' }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.getByRole('tab', { name: 'Parts list' }).click();
  await page.getByRole('button', { name: 'Remove 10K from the list' }).click();
  await page.locator('.bg-snackbar', { hasText: '10K removed' }).waitFor();
  await page.keyboard.press('Control+z');
  await page.getByRole('button', { name: 'Remove 10K from the list' }).waitFor();
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(500);
  check('it still does after a line was removed and brought back', JSON.stringify(await list()) === before, `${JSON.stringify(await list())} ${await page.locator('.snackbars').innerText()}`);
});

await scenario('a picture as schematic can be zoomed and moved', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const picture = path.join(h.state.outDir, 'panel.svg');
  fs.writeFileSync(picture, '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><rect width="800" height="400" fill="#446"/><circle cx="600" cy="200" r="50" fill="#fff"/></svg>');
  const broken = path.join(h.state.outDir, 'scan.png');
  fs.writeFileSync(broken, 'not a picture');
  await h.call('create_project', { name: 'Panel' });
  await h.open();
  await page.getByRole('button', { name: 'Projects' }).click();
  await page.getByRole('tab', { name: 'Schematic' }).click();
  h.state.nextSchematic = picture;
  await page.getByRole('button', { name: 'Choose a file' }).click();
  await page.getByText('panel.svg').waitFor();
  await page.waitForTimeout(300);
  const width = async () => (await page.locator('.viewer image').boundingBox({ timeout: 1000 }).catch(() => null))?.width ?? 0;
  const left = async () => (await page.locator('.viewer image').boundingBox({ timeout: 1000 }).catch(() => null))?.x ?? 0;
  const [w0, x0] = [await width(), await left()];
  await page.getByRole('button', { name: 'Zoom in' }).click({ timeout: 2000 }).catch(() => {});
  const w1 = await width();
  check('the picture fits first and the button makes it bigger', w0 > 300 && w1 > w0 * 1.1, `${w0} -> ${w1}`);
  await page.locator('.viewer svg[role=img]').focus({ timeout: 1000 }).catch(() => {});
  await page.keyboard.press('ArrowRight');
  const x1 = await left();
  await page.keyboard.press('ArrowRight');
  check('the arrow keys move it', (await left()) < x1 - 20, `${x1} -> ${await left()}`);
  await page.getByRole('button', { name: 'Fit to view' }).click({ timeout: 2000 }).catch(() => {});
  check('"Fit to view" shows all of it again', w0 > 0 && Math.abs((await width()) - w0) < 1 && Math.abs((await left()) - x0) < 1);
  h.state.nextSchematic = broken;
  await page.getByRole('button', { name: 'Change file' }).click();
  await page.getByText('scan.png').waitFor();
  check('a file that is no picture is said', await page.getByText('This picture could not be opened.').waitFor({ timeout: 3000 }).then(() => true, () => false));
});

finish('projects-kicad');
