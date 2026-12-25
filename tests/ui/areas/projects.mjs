// Projects and their parts lists, schematics, labels, export and auto-categorize.
import fs from 'node:fs';
import path from 'node:path';
import XLSX from 'xlsx';
import { ROOT } from '../harness.mjs';
import { becomes, check, confirmDialog, finish, part, scenario } from '../scenario.mjs';

await scenario('projects: parts list, shortage, delete and Undo', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const c = await h.call('save_component', { component: part('NE555', { quantity: 2 }) });
  await h.open();
  await page.getByRole('button', { name: 'Projects' }).click();
  await page.getByPlaceholder('New project name').fill('Clock');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByPlaceholder('Search your parts').fill('ne5');
  await page.getByRole('option').first().click();
  await page.getByLabel('Needed', { exact: true }).fill('3');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.waitForSelector('.data-table td');
  check('a line short on stock says how many are missing', await page.locator('.data-table', { hasText: '1 missing' }).isVisible());
  const [proj] = await h.call('list_projects', {});
  await page.getByRole('button', { name: 'Delete project' }).click();
  await page.waitForTimeout(300);
  check('Delete removes it', (await h.call('list_projects', {})).length === 0);
  await page.locator('.snackbar-action', { hasText: 'Undo' }).click();
  await becomes(async () => { const [p] = await h.call('list_projects', {}); return !!p && (await h.call('list_bom', { id: p.id })).length === 1; });
  const restored = await h.call('list_projects', {});
  const bom = restored[0] ? await h.call('list_bom', { id: restored[0].id }) : [];
  check('Undo brings the project and its line back', restored[0]?.name === 'Clock' && bom[0]?.component_id === c.id && bom[0]?.required_qty === 3, `${proj.id} -> ${restored[0]?.id}`);
});

// The schematic tab draws a PDF with pdf.js in the page: the first page is painted on the canvas.
await scenario('projects: a PDF schematic is drawn', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  await page.getByRole('button', { name: 'Projects' }).click();
  await page.getByPlaceholder('New project name').fill('Board');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('tab', { name: 'Schematic' }).click();
  h.state.nextSchematic = path.join(ROOT, 'test-fixtures/orders/pdf/ozdisan-order.pdf');
  await page.getByRole('button', { name: 'Choose a file' }).click();
  await page.waitForSelector('.viewer canvas', { timeout: 30_000 });
  await page.waitForTimeout(1500);
  const painted = await page.locator('.viewer canvas').evaluate((c) => {
    const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 0 && data[i] < 128) dark++;
    return { w: c.width, h: c.height, dark };
  });
  check('the first page of the PDF is painted', painted.w > 100 && painted.h > 100 && painted.dark > 1000, JSON.stringify(painted));
  check('the page count is shown', /Page 1 of \d+/.test(await page.locator('.viewer-bar').innerText()), await page.locator('.viewer-bar').innerText());
});

await scenario('labels, export, a KiCad parts list and auto-categorize', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  for (const p of [part('NE555', { category: 'ICs', quantity: 4, description: 'Timer DIP-8' }), part('LM7805', { category: 'ICs', quantity: 2, description: 'Regulator' }),
    part('BC547', { quantity: 30, description: 'NPN transistor TO-92' })]) {
    await h.call('save_component', { component: p });
  }
  await h.open();
  const menu = async (name) => {
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name }).click();
  };
  const pdfPages = (file) => (fs.readFileSync(file, 'latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;

  // Labels: a sheet PDF for the shown parts.
  await menu('Print labels for the shown parts');
  await page.getByRole('dialog', { name: /Labels for 3 parts/ }).waitFor();
  await page.getByRole('button', { name: 'Save PDF' }).click();
  await page.waitForFunction(() => !document.querySelector('.bg-dialog'), null, { timeout: 10_000 }).catch(() => {});
  const labels = h.state.saved.find((f) => f.endsWith('.pdf'));
  check('labels: a PDF with one page is saved', !!labels && fs.readFileSync(labels).subarray(0, 4).toString() === '%PDF' && pdfPages(labels) === 1, labels ? `${pdfPages(labels)} page(s)` : 'nothing saved');

  // Export: Excel, CSV and JSON through the core, the PDF list drawn in the page.
  const exportAs = async (title) => {
    await menu('Export');
    await page.getByRole('dialog', { name: 'Export the inventory' }).waitFor();
    await page.getByRole('radio', { name: new RegExp(title) }).check();
    const before = h.state.saved.length;
    await page.getByRole('dialog').getByRole('button', { name: 'Export', exact: true }).click();
    for (let i = 0; i < 40 && h.state.saved.length === before; i++) await page.waitForTimeout(250);
    await page.keyboard.press('Escape');
    return h.state.saved[before] ?? null;
  };
  const csv = await exportAs('CSV');
  const csvLines = csv ? fs.readFileSync(csv, 'utf8').trim().split(/\r?\n/) : [];
  check('export: CSV has a header and every part', csvLines.length === 4 && csvLines.some((l) => l.includes('NE555')), `${csvLines.length} lines`);
  const json = await exportAs('JSON');
  const parsed = json ? JSON.parse(fs.readFileSync(json, 'utf8')) : null;
  const items = Array.isArray(parsed) ? parsed : parsed?.components ?? [];
  check('export: JSON holds every part with its count', items.length === 3 && items.find((c) => c.part_code === 'BC547')?.quantity === 30, `${items.length} parts`);
  const xlsx = await exportAs('Excel workbook');
  const wb = xlsx ? XLSX.read(fs.readFileSync(xlsx)) : null;
  const summaryRows = wb ? XLSX.utils.sheet_to_json(wb.Sheets.Summary ?? {}) : [];
  check('export: the Excel workbook has a summary and a sheet per category', !!wb && wb.SheetNames.join(',') === 'Summary,ICs,Uncategorized' && summaryRows.length === 3,
    wb ? wb.SheetNames.join(', ') : 'nothing saved');
  const pdf = await exportAs('PDF list');
  check('export: the PDF list is saved', !!pdf && pdf.endsWith('.pdf') && pdfPages(pdf) >= 1, pdf ?? 'nothing saved');

  const info = pdf ? fs.readFileSync(pdf, 'latin1') : '';
  check('export: the file says what made it', info.includes('/Author (bugra)') && info.includes('/Creator (Component Inventory'), info.match(/\/Creator[^\n]*/)?.[0] ?? 'no creator');

  // A KiCad schematic builds the project's parts list: two NE555 and one LM7805 match, R1 does not.
  const sym = (ref, value, x) => `  (symbol (lib_id "Device:U") (at ${x} 20 0) (unit 1)
    (property "Reference" "${ref}" (at ${x} 19 0))
    (property "Value" "${value}" (at ${x} 21 0)))`;
  const sch = path.join(h.state.outDir, 'amp.kicad_sch');
  fs.writeFileSync(sch, `(kicad_sch (version 20231120) (generator eeschema)\n${sym('U1', 'NE555', 10)}\n${sym('U2', 'NE555', 30)}\n${sym('U3', 'LM7805', 50)}\n${sym('R1', '4.7K', 70)}\n)\n`);
  await page.getByRole('button', { name: 'Projects' }).click();
  await page.getByPlaceholder('New project name').fill('Amp');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('tab', { name: 'Schematic' }).click();
  h.state.nextSchematic = sch;
  await page.getByRole('button', { name: 'Choose a file' }).click();
  await page.getByRole('button', { name: 'Build parts list from it' }).click();
  const bomDialog = page.getByRole('dialog', { name: 'Parts list from the schematic' });
  check('the schematic matches two parts and reports one it cannot match', await bomDialog.getByText('4 symbols on the schematic, 4 pieces for one board.').isVisible() && await bomDialog.getByText('1 piece is not in your inventory').isVisible());
  await bomDialog.getByRole('button', { name: 'Add 2 lines' }).click();
  await page.waitForTimeout(500);
  const [project] = await h.call('list_projects', {});
  const bom = await h.call('list_bom', { id: project.id });
  const need = Object.fromEntries(bom.map((l) => [l.part_code, l.required_qty]));
  check('the parts list needs 2 x NE555 and 1 x LM7805', need.NE555 === 2 && need.LM7805 === 1, JSON.stringify(need));

  // Auto-categorize: BC547 has no category; the suggestion files it, and a backup is taken first.
  await page.locator('.nav-item').first().click();
  await menu('Auto-categorize');
  const bulk = page.getByRole('dialog', { name: 'Auto-categorize' });
  await bulk.waitFor();
  const backupsBefore = (await h.call('list_backups', {})).length;
  await bulk.getByRole('button', { name: /^Apply [1-9]/ }).click();
  await page.waitForTimeout(600);
  const bc = (await h.call('list_components', {})).find((c) => c.part_code === 'BC547');
  check('auto-categorize files BC547 under Transistors', bc?.category === 'Transistors', `${bc?.category} / ${bc?.subcategory}`);
  check('auto-categorize takes a backup first', (await h.call('list_backups', {})).length === backupsBefore + 1);
});

finish('projects');
