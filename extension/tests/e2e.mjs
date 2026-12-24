// The built extension in a real Chromium, loaded as an unpacked extension (npm run test:ext builds
// first). The shop pages are served at their real host names from test-fixtures (no network):
// the panel must find every order line, save a .cinv.json the app accepts, and keep the "save as
// file" fallback after sending by link. Every request to a real host is answered locally or aborted.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { chromiumPath, ROOT } from '../../tests/ui/harness.mjs';

// The app's own validator, bundled from packages/cinv for this Node script.
const cinvJs = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cinv-core-')), 'cinv.mjs');
await build({ entryPoints: [path.join(ROOT, 'packages/cinv/src/index.ts')], bundle: true, format: 'esm', platform: 'node', outfile: cinvJs, logLevel: 'warning' });
const { parseCinvPayload } = await import(pathToFileURL(cinvJs).href);

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const fixtures = path.join(ROOT, 'test-fixtures', 'orders');
const expected = JSON.parse(fs.readFileSync(path.join(fixtures, 'expected.json'), 'utf8'));
const PAGES = {
  'https://www.ozdisan.com/kontrol-paneli/siparis-durum-gecmisi/siparis-detay/1/ozet': ['ozdisan', 'ozdisan-order-detail.html'],
  'https://www.motorobit.com/uye-siparisleri#/detail/1': ['motorobit', 'motorobit-order-detail.html'],
  'https://www.robocombo.com/Hesabim.aspx#/Siparislerim': ['robocombo', 'robocombo-order-detail.html'],
};
const cart = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Sepet</title>
<script>window.dataLayer=[{event:'page_view'},{event:'view_cart',ecommerce:{items:[
 {item_id:'48213',item_name:"10K Direnç 1/4W 10'lu Paket",quantity:2},{item_id:'LM7805',item_name:'LM7805 Regülatör TO-220',quantity:3}]}}];</script></head><body><h1>Sepetim</h1></body></html>`;

// The cart is listed when the page opens; after that one line was taken out and one count went up.
const changedCart = cart.replace('}]}}];', `}]}},{event:'remove_from_cart',ecommerce:{items:[{item_id:'48213',item_name:'10K Direnç',quantity:2}]}},
 {event:'add_to_cart',ecommerce:{items:[{item_id:'NE555P',item_name:'NE555 Timer',quantity:1}]}}];`);
const oldCart = `<script>window.dataLayer=[{event:'view_cart',ecommerce:{items:[{item_name:'Lehim teli',quantity:3}]}}];</script>`;

// The key in the manifest gives the extension the same id wherever its folder lies, so its switches stay.
const { key } = JSON.parse(fs.readFileSync(path.join(dist, 'manifest.json'), 'utf8'));
const EXTENSION_ID = [...createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex').slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');

let failed = 0;
const check = (name, cond, extra = '') => {
  if (!cond) failed++;
  console.log(cond ? 'ok  ' : 'FAIL', '|', name, extra ? `| ${extra}` : '');
};

fs.mkdirSync(path.join(ROOT, 'test-results'), { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cinv-ext-'));
const ctx = await chromium.launchPersistentContext(profile, {
  // Extensions need full Chromium; Playwright's default headless build (the "headless shell")
  // cannot load them, so the chromium channel is asked for when no browser path is configured.
  ...(chromiumPath() ? { executablePath: chromiumPath() } : { channel: 'chromium' }),
  headless: true,
  acceptDownloads: true,
  locale: 'tr-TR',
  // chrome.i18n follows the browser's UI language, which Chromium on Linux takes from LANGUAGE.
  env: { ...process.env, LANGUAGE: 'tr', LANG: 'tr_TR.UTF-8' },
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--headless=new', '--lang=tr-TR'],
});
const external = [];
await ctx.route('**/*', (r) => {
  const url = r.request().url();
  const page = Object.entries(PAGES).find(([u]) => url === u.split('#')[0]);
  if (page) return r.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(fixtures, page[1][1]), 'utf8') });
  if (url === 'https://www.robotistan.com/sepet') return r.fulfill({ contentType: 'text/html; charset=utf-8', body: cart });
  if (url === 'https://www.robotistan.com/sepet?degisen') return r.fulfill({ contentType: 'text/html; charset=utf-8', body: changedCart });
  if (url === 'https://www.motorobit.com/uye-siparisleri?yeni') return r.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><title>x</title>${oldCart}<h1>Sipariş</h1>` });
  if (url.startsWith('chrome-extension://') || url.startsWith('data:') || url.startsWith('blob:')) return r.continue();
  external.push(url);
  return r.abort();
});
const errors = [];

async function panelOf(page) {
  // The panel is in an open shadow root, which Playwright's locators pierce.
  await page.waitForFunction(() => !!document.querySelector('[data-cinv]'), null, { timeout: 15000 });
  return page.locator('[data-cinv]');
}

async function saveFrom(page) {
  const dl = page.waitForEvent('download', { timeout: 10000 }).catch(() => null);
  await page.getByRole('button', { name: /Dosya olarak kaydet/ }).first().click();
  const d = await dl;
  return d ? JSON.parse(fs.readFileSync(await d.path(), 'utf8')) : null;
}

for (const [url, [shop]] of Object.entries(PAGES)) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${shop}: ${e.message}`));
  await page.goto(url);
  await panelOf(page);
  await page.getByRole('status').filter({ hasText: /kalem bulundu/ }).waitFor({ timeout: 15000 });
  const status = await page.getByRole('status').filter({ hasText: /kalem bulundu/ }).textContent();
  const want = expected[shop];
  check(`${shop}: the panel finds ${want.length} lines`, status.includes(`${want.length} kalem`), status);
  const payload = await saveFrom(page);
  const parsed = payload ? parseCinvPayload(payload) : null;
  check(`${shop}: the saved file passes the app's validator`, parsed?.ok === true);
  if (parsed?.ok) {
    const pieces = parsed.payload.items.reduce((a, i) => a + i.qty * i.packSize, 0);
    check(`${shop}: pieces match expected.json`, pieces === want.reduce((a, i) => a + i.pieces, 0), `${pieces}`);
  }
  await page.close();
}

// A cart from the dataLayer, sent by link; the fallback stays one click away.
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(`cart: ${e.message}`));
await page.goto('https://www.robotistan.com/sepet');
await panelOf(page);
await page.getByRole('status').filter({ hasText: /2 kalem bulundu/ }).waitFor({ timeout: 15000 });
await page.getByRole('button', { name: /Uygulamaya aktar/ }).click().catch(() => {});
await page.getByRole('alert').filter({ hasText: /gönderildi/ }).waitFor({ timeout: 5000 }).catch(() => {});
check('after sending, the fallback is offered', await page.getByRole('button', { name: /Açılmadı mı/ }).count() === 1);
const dl = page.waitForEvent('download', { timeout: 10000 }).catch(() => null);
// The browser's "open component-inventory?" prompt swallows real mouse input in automation; a
// person answers it first. The click is dispatched to the element.
await page.getByRole('button', { name: /Açılmadı mı/ }).dispatchEvent('click');
const d = await dl;
const p2 = d ? JSON.parse(fs.readFileSync(await d.path(), 'utf8')) : null;
check("the fallback saves the cart; \"10'lu\" is not a pack at Robotistan", p2?.items?.map((i) => `${i.qty}x${i.packSize ?? 1}`).join(',') === '2x1,3x1', JSON.stringify(p2?.items));
await page.goto('https://www.robotistan.com/sepet?degisen');
await panelOf(page);
const changed = page.getByRole('status').filter({ hasText: /bulundu/ });
await changed.waitFor({ timeout: 15000 });
check('one line is "1 kalem"; what was taken out is gone, and what changed is named', await changed.textContent() === '1 kalem bulundu (sepet). Okunamadığı için dışarıda kalanlar: NE555 Timer', await changed.textContent());

await page.goto('https://www.motorobit.com/uye-siparisleri?yeni#/detail/2');
await panelOf(page);
const unread = page.getByRole('status').filter({ hasText: /satırları okunamıyor/ });
await unread.waitFor({ timeout: 15000 }).catch(() => {});
check('an order page that cannot be read offers no older cart', await unread.count() === 1 && await page.getByRole('button', { name: /Uygulamaya aktar/ }).isDisabled());
// The menu of the extension: off means off, at once and in pages that are open.
const shop = await ctx.newPage();
shop.on('pageerror', (e) => errors.push(`switches: ${e.message}`));
await shop.goto('https://www.robotistan.com/sepet');
await panelOf(shop);
const menu = await ctx.newPage();
menu.on('pageerror', (e) => errors.push(`menu: ${e.message}`));
await menu.goto(`chrome-extension://${EXTENSION_ID}/popup.html`);
const all = menu.getByRole('switch', { name: 'Mağaza sayfalarında panel' });
const one = menu.getByRole('switch', { name: 'Robotistan' });
await all.waitFor();
await menu.waitForTimeout(200);
const panels = async () => { await shop.waitForTimeout(400); return shop.locator('[data-cinv]').count(); };
check('the menu says that the panel is on, for six shops', await all.getAttribute('aria-checked') === 'true' && await menu.getByRole('switch').count() === 7);
await menu.screenshot({ path: path.join(ROOT, 'test-results', 'extension-menu.png') });
await all.click();
check('switched off, the panel leaves the open page', await panels() === 0);
await shop.reload();
check('and does not come back', await panels() === 0);
check('the shops cannot be switched meanwhile', await one.isDisabled());
await all.click();
check('switched on, it is back without a reload', await panels() === 1);
await one.click();
check('one shop can be switched off alone', await panels() === 0);
await shop.goto('https://www.motorobit.com/uye-siparisleri?yeni#/detail/2');
check('the others stay on', await panels() === 1);
await one.click();
// An old copy that is still loaded from another folder.
await shop.goto('https://www.robotistan.com/sepet');
await panelOf(shop);
const oldCopy = () => shop.evaluate(() => { const old = document.createElement('div'); old.setAttribute('data-cinv', ''); old.id = 'old-copy'; document.documentElement.append(old); });
await oldCopy();
await shop.waitForTimeout(3000);
check('a second, older panel is taken away', await panels() === 1 && await shop.locator('#old-copy').count() === 0);
await all.click();
await oldCopy();
await shop.waitForTimeout(3000);
check('also while this one is switched off', await panels() === 0);
await all.click();
check('the panel is back', await panels() === 1);
// An update or a reload cuts the script in open pages off from its switches.
await menu.evaluate(() => { globalThis.chrome.runtime.reload(); }).catch(() => {});
await shop.waitForTimeout(3500);
check('a page whose extension was reloaded keeps no panel that cannot be switched off', await panels() === 0);

check('no page errors', errors.length === 0, errors.join(' ; '));
check('no requests to other hosts', external.length === 0, external.slice(0, 5).join(' '));

await ctx.close();
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
