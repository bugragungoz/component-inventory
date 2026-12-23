// A parts list from a KiCad schematic, end to end: what is counted, what is named instead, and what stays.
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
  await page.locator('.kicad .sch-symbols line').first().waitFor({ state: 'attached', timeout: 5000 }).catch(() => {});
  check('the view draws the symbols and the sheets', (await page.locator('.kicad .sch-symbols line').count()) > 100 && (await page.locator('.kicad .sch-sheets rect').count()) === 4);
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
});

finish('projects-kicad');
