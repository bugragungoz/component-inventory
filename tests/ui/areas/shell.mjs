// What belongs to no single page: accessibility, the update check.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../harness.mjs';
import { check, finish, part, scenario } from '../scenario.mjs';

await scenario('the update check only shows a toast (B6)', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  h.state.update = () => ({ status: 'available', current: '1.0.0-beta.1', latest: '1.0.0-beta.2', url: 'https://github.com/bugragungoz/component-inventory/releases/tag/v1.0.0-beta.2' });
  await h.open();
  await page.locator('.bg-snackbar', { hasText: '1.0.0-beta.2' }).waitFor({ timeout: 8000 });
  check('a new version shows a toast', true);
  check('Settings did not open by itself', await page.getByRole('button', { name: /^Inventory/ }).first().getAttribute('aria-current') === 'page');
  await page.locator('.snackbar-action', { hasText: 'Download' }).click();
  check('Download opens the release page in the browser', h.state.opened.some((u) => u.includes('/releases/tag/v1.0.0-beta.2')));
});

await scenario('accessibility (axe) in both themes', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.call('seed_components', { count: 40 });
  await h.open();
  const axe = fs.readFileSync(path.join(ROOT, 'node_modules/axe-core/axe.min.js'), 'utf8');
  await page.addScriptTag({ content: axe });
  const run = async (label) => {
    const r = await page.evaluate(async () => {
      const res = await window.axe.run(document, { resultTypes: ['violations'] });
      return res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id} (${v.nodes.length}): ${v.nodes[0]?.target}`);
    });
    check(`axe: no serious issues on ${label}`, r.length === 0, r.slice(0, 4).join(' ; '));
  };
  for (const theme of ['dark', 'light']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.waitForTimeout(400); // let color transitions finish before measuring contrast
    await run(`the inventory (${theme})`);
    await page.locator('.tr').first().click();
    await run(`the detail panel (${theme})`);
    await page.keyboard.press('Control+n');
    await page.waitForTimeout(400); // the dialog fades in
    await run(`the add dialog (${theme})`);
    await page.keyboard.press('Escape');
    for (const v of ['Projects', 'Import', 'Backups', 'Settings']) {
      await page.getByRole('button', { name: v, exact: true }).first().click();
      await page.waitForTimeout(400);
      await run(`${v} (${theme})`);
      if (v === 'Backups') {
        if (theme === 'dark') {
          await page.locator('.toolbar').getByRole('button', { name: 'Back up now' }).click();
          await page.getByRole('button', { name: 'What changed' }).first().waitFor();
          await h.call('save_component', { component: part('NEW-1') });
        }
        await page.getByRole('button', { name: 'What changed' }).first().click();
        await page.getByRole('dialog').getByRole('tab').first().waitFor();
        await page.waitForTimeout(400);
        await run(`the comparison with a backup (${theme})`);
        await page.keyboard.press('Escape');
      }
    }
    await page.getByRole('button', { name: /^Inventory/ }).first().click();
  }
});

await scenario('closing the window', { locale: 'en-US' }, async (h) => {
  await h.open();
  await h.emit('tauri://close-requested', null);
  await h.page.waitForTimeout(300);
  check('the window closes when nothing waits to be saved', h.state.closed === true);
});

finish('shell');
