// Backups, the old database, the Drive copy.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ROOT, startHarness } from '../harness.mjs';
import { check, confirmDialog, finish, openSettings, part, scenario, toastText } from '../scenario.mjs';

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

  await page.getByRole('button', { name: 'Restore', exact: true }).last().click();
  await confirmDialog(h).locator('[data-confirm]').click();
  await page.locator('.bg-snackbar', { hasText: 'Backup restored.' }).waitFor();
  await h.call('save_component', { component: part('NEWWORK') });
  await page.keyboard.press('Control+z');
  const refused = page.locator('.bg-snackbar', { hasText: 'cannot be undone here' });
  check('after new work the restore is not undone, and the backups are offered', await refused.waitFor({ timeout: 3000 }).then(() => true, () => false)
    && await refused.getByRole('button', { name: 'Backups' }).count() === 1, (await page.locator('.snackbars').innerText()).replace(/\s+/g, ' '));
  const now = (await h.call('list_components', {})).map((c) => c.part_code).sort().join(', ');
  check('the new work is still there', now === 'BC547, NEWWORK', now);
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
  check("the old app's settings are carried over once", s.legacy_imported && s.language === 'tr' && s.theme === 'bugra-light' && s.default_quantity === 5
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
  await openSettings(h, 'drive');
  const drive = page.locator('section[aria-labelledby="settings-drive"]');
  check('Drive cannot be turned on before a folder is chosen', await drive.getByRole('switch').isDisabled());
  h.state.nextFolder = folder;
  await drive.getByRole('button', { name: 'Choose folder' }).click();
  await drive.getByText(folder).waitFor({ timeout: 5000 });
  const beforeWrite = (await page.locator('.statusbar').innerText()).replace(/\s+/g, ' ');
  check('before the first copy the status bar does not claim one was written', !/Drive synced/.test(beforeWrite), beforeWrite);
  await drive.getByRole('switch').click();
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

await scenario('a new computer and the Drive folder of the old one', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const folder = fs.mkdtempSync(path.join(h.state.outDir, 'drive-'));
  // The old computer: its own data folder, the same Drive folder.
  const old = await startHarness({ locale: 'en-US' });
  for (const code of ['LM358', 'NE555', 'IRFZ44N']) await old.call('save_component', { component: part(code) });
  await old.call('set_folder_for_test', { kind: 'drive', path: folder });
  await old.call('update_settings', { patch: { drive_enabled: true } });
  await old.call('sync_now', {});
  await old.stop();
  const copy = path.join(folder, 'croxz.json');
  const inCopy = () => ['LM358', 'NE555', 'IRFZ44N', 'BC547'].filter((c) => fs.readFileSync(copy, 'utf8').includes(`"${c}"`)).join(', ');

  await h.call('save_component', { component: part('BC547') });
  await h.call('set_folder_for_test', { kind: 'drive', path: folder });
  await h.open();
  await openSettings(h, 'drive');
  const drive = page.locator('section[aria-labelledby="settings-drive"]');
  await drive.getByRole('switch').click();
  const note = drive.getByRole('alert');
  await note.waitFor({ timeout: 8000 });
  check('the app says whose copy lies there and asks', /already holds an inventory with 3 parts/.test(await note.innerText()), await note.innerText());
  check('the status bar says it too', /another inventory/.test(await page.locator('.statusbar').innerText()));
  await drive.getByRole('button', { name: 'Write now' }).click();
  await page.waitForTimeout(500);
  check('the copy of the old computer is untouched', inCopy() === 'LM358, NE555, IRFZ44N', inCopy());

  await note.getByRole('button', { name: 'Use that inventory' }).click();
  await confirmDialog(h).getByRole('button', { name: 'Use that inventory' }).click();
  await page.locator('.bg-snackbar', { hasText: 'Inventory loaded from the Drive folder: 3 parts.' }).waitFor({ timeout: 8000 });
  const codes = async () => (await h.call('list_components', {})).map((c) => c.part_code).sort().join(', ');
  check('its three parts are here now', await codes() === 'IRFZ44N, LM358, NE555', await codes());
  check('the question is gone and the copy is written again', await note.count() === 0 && /Drive synced \d/.test((await page.locator('.statusbar').innerText()).replace(/\s+/g, ' ')));
  await page.locator('.bg-snackbar', { hasText: 'Inventory loaded' }).getByRole('button', { name: 'Undo' }).click();
  await page.locator('.bg-snackbar', { hasText: 'Restore undone.' }).waitFor({ timeout: 8000 });
  check('Undo brings back what this computer had', await codes() === 'BC547', await codes());

  await h.call('save_component', { component: part('BEFORE') });
  await h.call('load_drive_copy', {}).then(async (done) => {
    await h.call('save_component', { component: part('NEWWORK') });
    const refused = await h.call('undo_bulk', { backup_file: done.safety_backup.file_name, generation: done.generation }).then(() => 'undone', (e) => e.code);
    check('a loaded copy is not undone over new work', refused === 'conflict' && (await codes()).includes('NEWWORK'), `${refused}: ${await codes()}`);
  });
});

await scenario('an automatic backup that fails is said, and the status bar keeps saying it', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await h.open();
  const bar = async () => (await page.locator('.statusbar').innerText()).replace(/\s+/g, ' ');
  await h.emit('backup-failed', { code: 'file', detail: 'There is not enough space on the disk. (os error 112)' });
  await page.locator('.bg-snackbar', { hasText: 'The automatic backup could not be made.' }).waitFor({ timeout: 5000 });
  check('the status bar shows the failed backup', /Backup failed/.test(await bar()), await bar());
  await h.emit('backup-created', { file_name: 'backup_20261223_101500-auto.db', path: '', created_at: '2026-12-23 10:15:00', size_bytes: 1, kind: 'auto' });
  await page.waitForTimeout(200);
  check('and stops when the next one works', !/Backup failed/.test(await bar()) && /Backup \d/.test(await bar()), await bar());
});

const broken = (backups) => ({ ok: false, error: { code: 'database', detail: 'database error: file is not a database' }, data_dir: 'C:/data', backups });
const copyOf = (day, kind) => ({ file_name: `backup_202612${day}_101500-${kind}.db`, path: '', created_at: `2026-12-${day} 10:15:00`, size_bytes: 1, kind });

await scenario('a damaged database: try again, open the folder, go back to a backup', { locale: 'en-US', startup: broken([copyOf(23, 'auto'), copyOf(22, 'manual')]) }, async (h) => {
  const { page } = h;
  await h.open();
  const text = await page.locator('.startup-error').innerText();
  check('the screen says what is wrong in plain words', /could not be read or written/.test(text) && !/[{}]/.test(text), text.split('\n').slice(0, 3).join(' / '));
  await page.getByRole('button', { name: 'Open the data folder' }).click();
  check('the data folder opens without a database', h.state.opened.includes('folder:data'));
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.waitForTimeout(300);
  check('trying again asks the app to open the database again', h.state.calls.includes('retry_startup') && await page.locator('.startup-error').count() === 1);
  h.state.afterRestore = { ok: true, error: null, data_dir: 'C:/data', backups: [] };
  await h.call('update_settings', { patch: { own_title_bar: false, interface_size: 125 } });
  check('both backups are offered', await page.locator('.startup-backups li').count() === 2);
  await page.locator('.startup-backups li').nth(1).getByRole('button', { name: 'Restore' }).click();
  await page.waitForSelector('.app', { timeout: 8000 });
  check('the chosen backup is restored and the app opens', h.state.restoredAtStartup === 'backup_20261222_101500-manual.db', h.state.restoredAtStartup);
  check('the window takes the settings of that database', h.state.window.includes('size 125, own bar false'), h.state.window.join());
});

await scenario('many backups on the startup screen in the smallest window', { locale: 'en-US', viewport: { width: 960, height: 600 }, startup: broken([23, 22, 21, 20, 19].map((d) => copyOf(d, 'auto'))) }, async (h) => {
  const { page } = h;
  await h.open();
  const top = await page.locator('.startup-error h1').boundingBox();
  check('the top is in view', top.y >= 46, top.y);
  await page.mouse.move(480, 300);
  await page.mouse.wheel(0, 2000);
  await page.waitForTimeout(300);
  const last = await page.locator('.startup-backups li button').last().boundingBox();
  check('the wheel reaches the last backup', last.y + last.height <= 600, last.y + last.height);
});

finish('data');
