// Time budgets. run.mjs runs this file alone, after the others, so nothing else takes the processor.
import fs from 'node:fs';
import path from 'node:path';
import { check, finish, part, scenario } from '../scenario.mjs';

await scenario('import: 2,000 lines from file to inventory in under 3 s', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  const csv = path.join(h.state.outDir, 'big.csv');
  const lines = ['Part Code;Description;Quantity'];
  for (let i = 0; i < 2000; i++) lines.push(`BULK-${String(i).padStart(4, '0')};Resistor ${i} ohm 0805;${(i % 50) + 1}`);
  fs.writeFileSync(csv, `${lines.join('\n')}\n`);
  await h.open();
  await page.getByRole('button', { name: 'Import', exact: true }).first().click();
  const start = Date.now();
  await page.setInputFiles('input[type=file]', csv);
  await page.waitForSelector('.review');
  const toReview = Date.now() - start;
  const drawn = await page.locator('.review-table tbody tr:not(.review-more)').count();
  await page.locator('.review-table-wrap').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  const more = await page.waitForFunction((n) => document.querySelectorAll('.review-table tbody tr:not(.review-more)').length > n, drawn, { timeout: 3000 }).then(() => true, () => false);
  check('a long review is drawn in steps and scrolling draws more', drawn < 2000 && more, `${drawn} drawn first`);
  // Timed inside the page, from the click to the result screen, so the locator's own search through
  // the long list is not counted.
  const button = page.getByRole('button', { name: /Import 2,000 lines/ });
  await button.waitFor();
  const toApply = Math.round(await button.evaluate((btn) => new Promise((resolve) => {
    const t0 = performance.now();
    const done = () => [...document.querySelectorAll('h2')].some((el) => el.textContent?.trim() === 'Imported');
    const obs = new MutationObserver(() => {
      if (done()) {
        obs.disconnect();
        resolve(performance.now() - t0);
      }
    });
    obs.observe(document.body, { childList: true, subtree: true });
    btn.click();
  })));
  check('2,000 lines: file to review and review to inventory together under 3 s', toReview + toApply < 3000, `review ${toReview} ms, apply ${toApply} ms`);
  check('every line reached the inventory', (await h.call('list_components', {})).length === 2000);
});

await scenario('performance with 100,000 parts', { locale: 'en-US' }, async (h) => {
  // The load time here includes the harness transport (the bridge and Playwright's binding), which
  // is far slower than Tauri's IPC, so it is reported, not judged. Rendering, scrolling and search
  // run in the page and are judged.
  const { page } = h;
  await h.call('seed_components', { count: 100_000 });
  const t0 = Date.now();
  await h.open('', 240_000);
  await page.waitForSelector('.tr', { timeout: 240_000 });
  console.log(`     load through the harness: ${Date.now() - t0} ms`);
  check('only the rows in view are in the DOM', (await page.locator('.tr').count()) < 80, `${await page.locator('.tr').count()} rows`);
  // Each jump scrolls 80 rows and waits two frames (about 33 ms at 60 Hz when the render fits in
  // a frame). Smooth means the typical jump stays near that and none stalls.
  const scroll = await page.evaluate(async () => {
    const el = document.querySelector('.table');
    const times = [];
    for (let i = 0; i < 60; i++) {
      const s = performance.now();
      el.scrollTop += 2900;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      times.push(performance.now() - s);
    }
    times.sort((a, b) => a - b);
    return { median: times[30], p95: times[57] };
  });
  check('scrolling 100,000 rows: a jump takes under 50 ms (median) and none stalls over 120 ms (95th percentile)', scroll.median < 50 && scroll.p95 < 120,
    `median ${scroll.median.toFixed(1)} ms, p95 ${scroll.p95.toFixed(1)} ms`);
  const s0 = Date.now();
  await page.fill('#inventory-search', 'part 099999');
  await page.waitForFunction(() => document.querySelectorAll('.tr').length === 1, null, { timeout: 10_000 });
  const search = Date.now() - s0;
  check('a search over 100,000 parts answers in under 1.5 s', search < 1500, `${search} ms`);
  // A word that no part has is compared with every code, to offer what it may have meant.
  for (const [what, text] of [['a value', '4,7k'], ['a mistyped code', 'aprt 099999']]) {
    const v0 = Date.now();
    await page.fill('#inventory-search', text);
    await page.waitForFunction(() => document.querySelector('.empty-state') || document.querySelectorAll('.tr').length !== 1, null, { timeout: 10_000 });
    const took = Date.now() - v0;
    check(`a search for ${what} over 100,000 parts answers in under 1.5 s`, took < 1500, `${took} ms`);
  }
  const sortStart = Date.now();
  await page.fill('#inventory-search', '');
  await page.locator('.th-sort', { hasText: 'Quantity' }).click();
  await page.waitForTimeout(50);
  check('sorting 100,000 parts takes under 2 s', Date.now() - sortStart < 2000, `${Date.now() - sortStart} ms`);
  const box = page.locator('.thead input[type=checkbox]');
  await box.click();
  await page.waitForSelector('.selection-bar');
  const clearStart = Date.now();
  await box.click({ noWaitAfter: true });
  const cleared = await page.waitForSelector('.selection-bar', { state: 'detached', timeout: 8000 }).then(() => true, () => false);
  check('unticking 100,000 parts takes under 2 s', cleared && Date.now() - clearStart < 2000, `${Date.now() - clearStart} ms`);
});

finish('performance');
