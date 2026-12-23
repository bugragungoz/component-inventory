// Backups, the old database, the Drive copy.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ROOT } from '../harness.mjs';
import { check, confirmDialog, finish, part, scenario, toastText } from '../scenario.mjs';

await scenario('backups: make, compare, restore with Cancel, undo the restore', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.call('save_component', { component: part('BC547', { quantity: 10 }) });
  await h.open();
  await page.getByRole('button', { name: 'Backups' }).click();
  await page.getByRole('button', { name: 'Back up now' }).first().click();
  await page.waitForSelector('.data-table tbody tr');
  const [c] = await h.call('list_components', {});
  await h.call('adjust_quantity', { id: c.id, delta: 5 });
  await page.getByRole('button', { name: 'What changed' }).first().click();
  check('the comparison shows the changed count', await page.getByRole('dialog').locator('ins', { hasText: '15' }).first().waitFor({ timeout: 5000 }).then(() => true, () => false));
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Restore', exact: true }).first().click();
  await confirmDialog(h).locator('[data-cancel]').click();
  await page.waitForTimeout(300);
  check('Cancel does not restore (B8)', (await h.call('list_components', {}))[0].quantity === 15);
  await page.getByRole('button', { name: 'Restore', exact: true }).first().click();
  await confirmDialog(h).locator('[data-confirm]').click();
  await page.waitForTimeout(800);
  check('Restore brings the backup back', (await h.call('list_components', {}))[0].quantity === 10);
  await page.locator('.snackbar-action', { hasText: 'Undo' }).click();
  await page.waitForTimeout(800);
  check('Undo of the restore brings the newer data back', (await h.call('list_components', {}))[0].quantity === 15);
});

await scenario('the owner\'s old database opens, migrated, with a copy kept', {
  locale: 'tr-TR',
  dataDir: (() => {
    const dir = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR || '/tmp'), 'cinv-v0-'));
    const db = new DatabaseSync(path.join(dir, 'component_inventory.db'));
    db.exec(fs.readFileSync(path.join(ROOT, 'test-fixtures/db/v0-schema.sql'), 'utf8'));
    db.close();
    return dir;
  })(),
}, async (h) => {
  const { page } = h;
  // The old app kept its settings in WebView storage, which the new app shares (same identifier).
  await page.context().addInitScript(() => {
    const old = { locale: 'tr', theme: 'light', defaultQty: '5', lowStockThreshold: '3', formMode: 'simple', driveSyncBaseName: 'Envanterim' };
    for (const [k, v] of Object.entries(old)) localStorage.setItem(k, v);
  });
  await h.open();
  const s = await h.call('get_settings', {});
  check("the old app's settings are carried over once", s.legacy_imported && s.language === 'tr' && s.theme === 'light' && s.default_quantity === 5
    && s.low_stock_threshold === 3 && s.form_mode === 'simple' && s.drive_base_name === 'Envanterim', JSON.stringify({ ...s, table_columns: undefined }));
  check('every old part is listed', await page.locator('.tr').count() === 10);
  check('the migration toast offers the backups', (await toastText(h)).includes('yeni biçime'));
  const backups = await h.call('list_backups', {});
  check('a pre-migration copy exists', backups.some((b) => b.kind === 'pre-migration'));
});

await scenario('a database from a newer app version shows the startup screen', {
  locale: 'en-US', startup: { ok: false, error: { code: 'newer_schema', detail: 'schema 9 > 1' }, data_dir: 'C:/Users/owner/AppData/Roaming/com.bugragungoz.component-inventory' },
}, async (h) => {
  const { page } = h;
  await h.open();
  check('the screen says nothing was changed', await page.getByText('Nothing was changed').isVisible());
  await page.getByRole('button', { name: 'Open the data folder' }).click();
  check('it offers the data folder', h.state.opened.includes('folder:data'));
});

await scenario('Google Drive copy: choose a folder, turn it on, write now', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.call('save_component', { component: part('NE555', { quantity: 3 }) });
  const folder = fs.mkdtempSync(path.join(h.state.outDir, 'drive-'));
  await h.open();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const drive = page.locator('section[aria-labelledby="settings-drive"]');
  check('Drive cannot be turned on before a folder is chosen', await drive.getByRole('switch').isDisabled());
  h.state.nextFolder = folder;
  await drive.getByRole('button', { name: 'Choose folder' }).click();
  await drive.getByText(folder).waitFor({ timeout: 5000 });
  await drive.getByRole('switch').click();
  await page.waitForTimeout(600);
  const beforeWrite = (await page.locator('.statusbar').innerText()).replace(/\s+/g, ' ');
  check('before the first copy the status bar does not claim one was written', !/Drive synced/.test(beforeWrite), beforeWrite);
  await drive.getByRole('button', { name: 'Write now' }).click();
  await drive.getByText(/Last written/).waitFor({ timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(400);
  const afterWrite = (await page.locator('.statusbar').innerText()).replace(/\s+/g, ' ');
  check('after a copy the status bar shows its time', /Drive synced \d/.test(afterWrite), afterWrite);
  const files = fs.readdirSync(folder).sort();
  check('the Excel, JSON and database copies are written', ['croxz.db', 'croxz.json', 'croxz.xlsx'].every((f) => files.includes(f)), files.join(', '));
  const json = JSON.parse(fs.readFileSync(path.join(folder, 'croxz.json'), 'utf8'));
  const list = Array.isArray(json) ? json : json.components ?? [];
  check('the JSON copy holds the inventory', JSON.stringify(list).includes('NE555'));
});

await scenario('Drive on at start: the status bar does not claim a copy before one is written', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const folder = fs.mkdtempSync(path.join(h.state.outDir, 'drive-'));
  await h.call('set_folder_for_test', { kind: 'drive', path: folder });
  await h.call('update_settings', { patch: { drive_enabled: true } });
  await h.open();
  await page.waitForTimeout(800);
  const text = (await page.locator('.statusbar').innerText()).replace(/\s+/g, ' ');
  check('the status bar says Drive is on, not "synced -"', /Drive sync on/.test(text) && !/Drive synced/.test(text), text);
});

finish('data');
