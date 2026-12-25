// What every file in tests/ui/areas uses: a scenario starts the built app on the real Rust core in its own
// data folder and browser, so scenarios and areas do not depend on each other.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, startHarness } from './harness.mjs';

const only = process.argv[2] ? new RegExp(process.argv[2], 'i') : null;
const results = [];

/** One checked fact: prints ok or FAIL; the run fails if any failed. */
export const check = (name, cond, extra = '') => {
  results.push({ name, ok: !!cond });
  console.log(cond ? 'ok  ' : 'FAIL', '|', name, extra ? `| ${extra}` : '');
};

/** Runs `fn` on a fresh app. Fails when it throws, when the page threw, or when it tried another origin. */
export async function scenario(name, opts, fn) {
  if (only && !only.test(name)) return;
  console.log(`\n# ${name}`);
  const h = await startHarness(opts);
  try {
    await fn(h);
  } catch (e) {
    const shot = path.join(ROOT, 'test-results', `${name.replace(/[^\w]+/g, '-').slice(0, 60)}.png`);
    fs.mkdirSync(path.dirname(shot), { recursive: true });
    await h.page.screenshot({ path: shot }).catch(() => {});
    check(`${name}: finished without an exception`, false, `${String(e?.stack ?? e).split('\n').slice(0, 4).join(' / ')} (screenshot ${path.relative(ROOT, shot)})`);
  } finally {
    check(`${name}: no page errors`, h.state.errors.length === 0, h.state.errors.slice(0, 3).join(' ; '));
    check(`${name}: no requests to other origins`, h.state.external.length === 0, h.state.external.slice(0, 3).join(' '));
    await h.stop();
  }
}

/** Ends an area: writes its results for run.mjs and exits with 1 if a check failed. */
export function finish(area) {
  const dir = path.join(ROOT, 'test-results', 'ui');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${area}.json`), JSON.stringify(results, null, 2));
  const failed = results.filter((r) => !r.ok).length;
  if (results.length) console.log(`\n${area}: ${results.length - failed} of ${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
}

/** A part as the save command takes it, with every field. */
export const part = (code, extra = {}) => ({
  id: null, part_code: code, category: '', subcategory: '', quantity: 5, package: '', manufacturer: '', mpn: '', location: '', preferred_supplier: '',
  voltage_max: null, current_max: null, resistance: '', tolerance: '', power_rating: null, description: '', datasheet_url: '', unit_price: null, notes: '',
  image_path: '', attributes: {}, custom_fields: {}, ...extra,
});
/** Waits until something is so, as long as a slow runner may need; false when it never is. */
export async function becomes(test, ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => { setTimeout(r, 50); })) if (await test()) return true;
  return !!(await test());
}
export const rowFor = (h, code) => h.page.locator('.tr', { has: h.page.locator('.code-cell', { hasText: code }) });
/** Opens the settings at one section. */
export async function openSettings(h, section) {
  await h.page.locator('.titlebar-settings').click();
  await h.page.locator(`.settings-tab[data-section="${section}"]`).click();
}
export const confirmDialog = (h) => h.page.locator('.bg-dialog-question');
export const toastText = (h) => h.page.locator('.snackbars').innerText();
