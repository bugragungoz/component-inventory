// The moving picture of the READMEs, from the real app on synthetic data: npm run demo (needs ffmpeg).
// Writes docs/demo-themes.gif: 1000 px wide, 10 pictures a second, under 2 MB.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, startHarness } from './harness.mjs';
import { PARTS } from './sample.mjs';

const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const frames = fs.mkdtempSync(path.join(os.tmpdir(), 'cinv-demo-'));
const h = await startHarness({ version, locale: 'en-US', theme: 'dark', viewport: { width: 1200, height: 750 } });
const { page } = h;
for (const component of PARTS) await h.call('save_component', { component });
await h.call('update_settings', { patch: { tips_seen: true } });
await h.open();
await page.waitForTimeout(500);

let n = 0;
/** One picture, shown for this many tenths of a second. */
async function hold(tenths) {
  const first = path.join(frames, `${String(n++).padStart(4, '0')}.png`);
  await page.screenshot({ path: first });
  for (let i = 1; i < tenths; i++) fs.copyFileSync(first, path.join(frames, `${String(n++).padStart(4, '0')}.png`));
}
async function type(word) {
  for (const c of word) {
    await page.keyboard.type(c);
    await hold(1);
  }
}

await hold(12);
for (const theme of ['ozalit', 'gruvbox a']) {
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(250);
  await hold(6);
  await type(theme);
  await hold(7);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(350);
  await hold(13);
}
await page.locator('.tr', { hasText: 'IRFZ44N' }).locator('.code-cell').click();
await page.waitForTimeout(350);
await hold(10);
await page.keyboard.press('Delete');
await page.waitForTimeout(350);
await hold(14);
await page.keyboard.press('Control+z');
await page.waitForTimeout(450);
await hold(15);
await h.stop();

const out = path.join(ROOT, 'docs', 'demo-themes.gif');
const done = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '10', '-i', path.join(frames, '%04d.png'), '-vf',
  'scale=1000:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=200:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', out], { stdio: 'inherit' });
fs.rmSync(frames, { recursive: true, force: true });
if (done.status !== 0) throw new Error('ffmpeg could not write the picture');
console.log(`${path.relative(ROOT, out)}: ${(n / 10).toFixed(1)} s, ${(fs.statSync(out).size / 1e6).toFixed(2)} MB`);
