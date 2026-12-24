// README screenshots from the real app UI on synthetic data (no personal data): npm run shots.
// Writes docs/screenshots/*.png at 1440 x 900, scale 1.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, startHarness } from './harness.mjs';
import { PARTS } from './sample.mjs';

const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const out = path.join(ROOT, 'docs', 'screenshots');
fs.mkdirSync(out, { recursive: true });

async function seeded(opts) {
  const h = await startHarness({ version, library: true, viewport: { width: 1440, height: 900 }, ...opts });
  for (const p of PARTS) await h.call('save_component', { component: p });
  await h.call('update_settings', { patch: { tips_seen: true } });
  return h;
}
const shot = (h, name) => h.page.screenshot({ path: path.join(out, `${name}.png`) });

for (const theme of ['dark', 'light']) {
  const h = await seeded({ locale: 'en-US', theme });
  await h.open();
  await h.page.waitForTimeout(500);
  await shot(h, `inventory-${theme}`);
  if (theme === 'dark') {
    await h.page.locator('.tree-row', { hasText: 'Transistors' }).click();
    await h.page.locator('.tr', { hasText: 'IRFZ44N' }).click();
    await h.page.waitForTimeout(500);
    await shot(h, 'detail-dark');
  }
  await h.stop();
}

{
  const h = await seeded({ locale: 'tr-TR', theme: 'dark' });
  await h.open();
  // An order from the extension (the PDF route is open: B17 in docs/FEEDBACK.md).
  const order = JSON.parse(fs.readFileSync(path.join(ROOT, 'test-fixtures/orders/expected.json'), 'utf8')).motorobit;
  const payload = { format: 'cinv', version: 1, source: { site: 'motorobit', kind: 'order', url: '' }, items: order.map((i) => ({ name: i.name, code: i.code, qty: i.qty })) };
  h.state.deepLinks.push(`component-inventory://import?d=${Buffer.from(JSON.stringify(payload)).toString('base64url')}`);
  await h.emit('deep-link-pending', null);
  await h.page.waitForSelector('.review');
  await h.page.waitForTimeout(400);
  await shot(h, 'import-review-tr');
  await h.stop();
}

{
  const h = await seeded({ locale: 'en-US', theme: 'dark' });
  const parts = await h.call('list_components', {});
  const id = (code) => parts.find((p) => p.part_code === code).id;
  const project = await h.call('create_project', { name: 'Bench power supply' });
  for (const [code, qty] of [['LM317', 2], ['IRFZ44N', 2], ['1N4007', 8], ['C-470U-25V', 4], ['R-10K-0603', 6], ['BC557B', 2], ['INA219', 1]]) {
    await h.call('upsert_bom_line', { line: { project_id: project.id, component_id: id(code), required_qty: qty, note: '', add_to_existing: false } });
  }
  await h.open();
  await h.page.getByRole('button', { name: 'Projects' }).click();
  await h.page.waitForSelector('.data-table td');
  await h.page.waitForTimeout(400);
  await shot(h, 'projects-dark');
  await h.page.locator('.titlebar-settings').click();
  await h.page.waitForTimeout(400);
  await shot(h, 'settings-dark');
  await h.stop();
}
console.log('screenshots ->', path.relative(ROOT, out));
