// The Projects page where there is little room: the smallest window, and that window enlarged to 200 percent.
import path from 'node:path';
import { ROOT } from '../harness.mjs';
import { check, finish, part, scenario } from '../scenario.mjs';

const NAME = 'Balkon hava istasyonu ve otomatik sulama kontrol kartı revizyon 3';
const schematic = path.join(ROOT, 'test-fixtures', 'kicad', 'mixer.kicad_sch');

for (const [locale, width, height] of [['ru-RU', 960, 600], ['tr-TR', 480, 300]]) {
  await scenario(`a project at ${width} x ${height} (${locale})`, { locale, viewport: { width, height } }, async (h) => {
    const { page } = h;
    await h.call('save_component', { component: part('ACS712ELCTR-05B-T', { quantity: 3 }) });
    const [c] = await h.call('list_components', {});
    const p = await h.call('create_project', { name: NAME });
    await h.call('add_bom_lines', { lines: [{ project_id: p.id, component_id: c.id, required_qty: 5, note: '', add_to_existing: false }] });
    await h.open();
    await page.locator('.nav-item, nav button').nth(1).click();
    await page.locator('.bom-table').waitFor();

    const title = await page.locator('.title-input').evaluate((e) => ({ value: e.value, cut: e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1 }));
    check('the whole name of the project can be read', title.value === NAME && !title.cut, JSON.stringify(title));
    const code = await page.locator('.bom-table .link-btn').evaluate((e) => ({ detail: e.closest('.project-detail').clientWidth, lines: Math.round(e.getBoundingClientRect().height / 20) }));
    check('the parts list has room for a part code', code.detail >= 240 && code.lines <= 2, JSON.stringify(code));

    h.state.nextSchematic = schematic;
    await page.locator('.project-detail [role=tab]').nth(1).click();
    await page.locator('.project-detail .empty-state button').click();
    const head = page.locator('.schematic-head');
    await head.waitFor();
    const file = await head.locator('.mono').evaluate((e) => e.getBoundingClientRect().height);
    check('the name of the file stands in one line, not letter below letter', file < 30, `${file} px high`);
    const wide = await head.evaluate((e) => e.scrollWidth - e.clientWidth);
    check('the buttons beside it stay on the page', wide <= 1, `${wide} px too wide`);
    const drawing = await page.locator('.viewer-stage').evaluate((e) => e.clientHeight);
    check('the drawing is large enough to be seen', drawing >= 200, `${drawing} px high`);
    await head.locator('button').first().click();
    const body = await page.getByRole('dialog').locator('p').first().innerText();
    check('the count of the schematic ends with one full stop at most', !/\.\.$/.test(body), body);
  });
}

await scenario('the name of a project is one line of text', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const p = await h.call('create_project', { name: 'Clock' });
  await h.open();
  await page.getByRole('button', { name: 'Projects' }).click();
  const name = page.getByRole('textbox', { name: 'Project name', exact: true });
  await name.fill('Clock\nwith alarm');
  await name.press('Enter');
  await page.waitForTimeout(300);
  const stored = (await h.call('list_projects', {})).find((x) => x.id === p.id).name;
  check('Enter stores it and adds no line', stored === 'Clock with alarm' && (await name.inputValue()) === 'Clock with alarm', JSON.stringify(stored));
});

finish('projects-narrow');
