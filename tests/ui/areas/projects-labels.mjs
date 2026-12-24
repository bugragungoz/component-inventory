// Labels and the printed list: nothing is cut that tells two parts apart, the fields say what is printed, Cancel works.
import fs from 'node:fs';
import path from 'node:path';
import { check, finish, part, scenario } from '../scenario.mjs';

/** Remembers what is written on every canvas, and its picture. */
const WATCH = () => {
  window.printed = [];
  const { fillText } = CanvasRenderingContext2D.prototype;
  CanvasRenderingContext2D.prototype.fillText = function (text, ...at) {
    (this.canvas.texts ??= []).push(text);
    return fillText.call(this, text, ...at);
  };
  const { toDataURL } = HTMLCanvasElement.prototype;
  HTMLCanvasElement.prototype.toDataURL = function (...a) {
    const url = toDataURL.apply(this, a);
    window.printed.push({ texts: this.texts ?? [], url });
    return url;
  };
};
const plain = (texts) => texts.join('').replace(/[\s\u2066-\u2069]/g, '');
const picture = (name, url) => { if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), Buffer.from(url.split(',')[1], 'base64')); };
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };

async function start(h, parts) {
  h.page.setDefaultTimeout(8000);
  await h.page.addInitScript(WATCH);
  for (const [code, over] of parts) await h.call('save_component', { component: part(code, { quantity: 1, ...over }) });
  await h.open();
}
const LONG = 'Hall effect based linear current sensor with 2.1 kVRMS isolation and a low resistance current conductor';
const TWINS = [['ACS712ELCTR-05B-T', { package: 'SOIC-8', description: LONG, location: 'Workshop cabinet 3 / Drawer 12' }], ['ACS712ELCTR-20A-T', { package: 'SOIC-8', description: LONG, location: 'Workshop cabinet 3 / Drawer 13' }]];

await scenario('labels tell similar parts apart and the fields say what is printed', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await start(h, TWINS);
  await page.getByRole('button', { name: 'More' }).first().click();
  await page.getByRole('menuitem', { name: 'Print labels for the shown parts' }).click();
  const dialog = page.getByRole('dialog', { name: /Labels for 2 parts/ });
  await dialog.waitFor();
  const save = dialog.getByRole('button', { name: 'Save PDF' });
  const copies = dialog.getByLabel('Copies', { exact: false }).first();
  const skip = dialog.getByLabel(/used|skip/i).first();

  for (const wrong of ['0', '501', '2.5', '', 'x']) {
    await copies.fill(wrong);
    check(`"${wrong}" copies are refused with a message`, (await save.isDisabled()) && (await dialog.getByText(/whole number from 1 to 500/).count()) === 1);
  }
  await copies.fill('2');
  await skip.fill('14');
  check('more used labels than the sheet has are refused', (await save.isDisabled()) && (await dialog.getByText(/whole number from 0 to 13/).count()) === 1);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/labels-refused.png` });
  await skip.fill('12');
  check('the summary follows the fields', /4 labels.*2 pages/.test(await dialog.innerText()), (await dialog.innerText()).match(/4 labels.*/)?.[0] ?? '');
  await dialog.getByLabel('Label sheet').selectOption({ index: 1 }).catch(() => {});
  check('another sheet keeps the number that the field shows', (await skip.inputValue()) === '12' && /4 labels.*1 page/.test(await dialog.innerText()));

  await page.evaluate(() => { window.printed = []; });
  await save.click();
  await dialog.waitFor({ state: 'detached' });
  // The preview for the other sheet may still have been drawn; the job itself comes last.
  const printed = await page.evaluate(() => window.printed.slice(-2));
  const texts = printed.map((p) => plain(p.texts));
  check('each part has its whole code on the label', printed.length === 2 && TWINS.every(([code]) => texts.some((s) => s.includes(code))), texts.join(' | '));
  check('each label has its whole storage place', TWINS.every(([, over]) => texts.some((s) => s.includes(over.location.replace(/\s/g, '')))), texts.join(' | '));
  printed.forEach((p, i) => picture(`label-${i}`, p.url));
  check('the file name has the local day', path.basename(h.state.saved.at(-1)).includes(`labels-${today()}`), path.basename(h.state.saved.at(-1)));
});

await scenario('a long label job shows progress and can be cancelled', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  await start(h, Array.from({ length: 150 }, (_, i) => [`PART-${1000 + i}`, {}]));
  await page.getByRole('button', { name: 'More' }).first().click();
  await page.getByRole('menuitem', { name: 'Print labels for the shown parts' }).click();
  const dialog = page.getByRole('dialog', { name: /Labels for 150 parts/ });
  await dialog.getByRole('button', { name: 'Save PDF' }).click();
  await dialog.getByRole('progressbar', { name: 'Drawing labels' }).waitFor();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await dialog.getByRole('progressbar', { name: 'Drawing labels' }).waitFor({ state: 'detached' });
  await page.waitForTimeout(500);
  const drawn = await page.evaluate(() => window.printed.length);
  check('Cancel stops the drawing and saves nothing', h.state.saved.length === 0 && drawn < 150, `${drawn} drawn`);
  check('the dialog stays open for another try', await dialog.getByRole('button', { name: 'Save PDF' }).isEnabled());
});

for (const locale of ['en-US', 'ar']) {
  await scenario(`the printed list is complete (${locale})`, { locale }, async (h) => {
    const { page } = h;
    await start(h, [...TWINS, ...Array.from({ length: 60 }, (_, i) => [`R-${i}`, { description: 'x', category: 'Resistors' }])]);
    await page.locator('.topbar, header').getByRole('button').first().waitFor();
    await page.evaluate(() => { window.printed = []; });
    await page.keyboard.press('Control+e').catch(() => {});
    if (!(await page.locator('.bg-dialog').count())) {
      await page.locator('button[aria-haspopup="menu"]').first().click();
      await page.getByRole('menuitem', { name: /^(Export|تصدير)/ }).first().click();
    }
    const dialog = page.locator('.bg-dialog');
    await dialog.locator('input[value="pdf"]').check();
    await dialog.locator('.btn-primary, .bg-btn-primary, button').last().click();
    await dialog.waitFor({ state: 'detached' });
    const pages = await page.evaluate(() => window.printed);
    const all = plain(pages.flatMap((p) => p.texts));
    check('long codes, places and descriptions are printed whole', !all.includes('…') && all.includes(plain([LONG])) && TWINS.every(([code]) => all.includes(code)), `${pages.length} pages`);
    check('every part is printed', Array.from({ length: 60 }, (_, i) => pages.some((p) => p.texts.includes(`R-${i}`))).every(Boolean));
    picture(`list-${locale}`, pages[0].url);
    check('the file name has the local day', path.basename(h.state.saved.at(-1)).includes(today()), path.basename(h.state.saved.at(-1)));
  });
}

finish('projects-labels');
