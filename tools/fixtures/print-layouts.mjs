// Prints made-up orders in many layouts and keeps the places of their texts, so that the PDF reader
// is tested against more than the three shops whose pages are known (src/features/import/pdfLayout.test.ts).
// Every code, name, count and price here is invented. The layouts differ in what makes a print hard
// to read: narrow columns, wrapped names, alignment, scale, page breaks, cards side by side.
// Output: test-fixtures/orders/layouts.json. Usage: node tools/fixtures/print-layouts.mjs [seed] [orders]
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { chromiumPath, ROOT } from '../../tests/ui/harness.mjs';

let seed = Number(process.argv[2] ?? 20261223);
const COUNT = Number(process.argv[3] ?? 60);
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
const pick = (list) => list[Math.floor(random() * list.length)];
const chance = (p) => random() < p;

const NAMES = ['Çift Opamp SOIC-8', 'Zamanlayıcı DIP-8', 'NPN Transistör TO-92', 'Diyot 1000V 1A', '5V Regülatör TO-220',
  'N-Kanal Mosfet 55V 49A', '0805 SMD Direnç %1', 'Elektrolitik Kondansatör 25V', 'Düz Erkek Header 1x40', 'Jumper Kablo 20 cm',
  'Düşük gürültülü yükselteç, 3V ile 32V arası çalışır, endüstriyel sıcaklık aralığı', 'Arduino uyumlu geliştirme kartı, USB kablosu ile birlikte',
  'Schottky Diode, fast recovery, 3A 40V DO-201AD', 'WiFi Bluetooth Modül', 'Buton 6x6 mm 4 bacak'];
const STYLES = ['table', 'table', 'cards', 'row', 'grid', 'invoice', 'plain', 'small-tables', 'english', 'german'];

function order(n) {
  const style = STYLES[n % STYLES.length];
  const items = Array.from({ length: pick([1, 2, 3, 5, 8, 12]) }, (_, i) => ({
    code: `K${n}Z${100 + i}${pick(['', 'A', '-T', 'B/2'])}`, name: pick(NAMES),
    qty: pick([1, 1, 2, 3, 5, 7, 10, 12, 25, 50, 100, 250, 1000, 2500, 12500]), price: pick([0.05, 0.3, 1.25, 4.4, 17.9, 129.99, 1249.5]),
  }));
  const locale = { english: 'en-US', german: 'de-DE' }[style] ?? 'tr-TR';
  const currency = { english: ' USD', german: ' €' }[style] ?? pick([' TL', ' TRY', ' ₺']);
  const money = (v) => v.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + currency;
  const count = (v) => (chance(0.5) ? String(v) : v.toLocaleString(locale));
  const linked = chance(0.6);
  const title = (i) => (linked ? `<a href="https://shop.example/${encodeURIComponent(i.code)}">${i.code} ${i.name}</a>` : `<span>${i.code} ${i.name}</span>`);
  const align = () => pick(['left', 'right', 'center']);
  const [headAlign, countAlign, priceAlign] = [align(), align(), align()];
  const table = (cols) => `<table><tr>${cols.map(([name, , a]) => `<th style="text-align:${a ? headAlign : 'left'}">${name}</th>`).join('')}</tr>${items.map((i, k) => `<tr>${cols.map(([, text, a]) => `<td style="text-align:${a ?? 'left'}">${text(i, k)}</td>`).join('')}</tr>`).join('')}</table>`;
  const number = (_, k) => k + 1;

  let body;
  if (style === 'table') {
    const cols = [['Ürün Kodu', (i) => i.code], ['Ürün Adı', (i) => i.name], ['Birim Fiyat', (i) => money(i.price), priceAlign], [pick(['Tutar', 'Toplam', 'Toplam Fiyat']), (i) => money(i.qty * i.price), priceAlign]];
    cols.splice(pick([0, 2, 2, 2]), 0, ['Adet', (i) => count(i.qty), countAlign]);
    if (chance(0.3)) cols.unshift(['Sıra', number, align()]);
    body = table(cols);
  } else if (style === 'english' || style === 'german') {
    const heads = style === 'english' ? ['Line', 'Part Number', 'Description', 'Qty Ordered', 'Unit Price', 'Extended Price'] : ['Pos.', 'Artikelnummer', 'Bezeichnung', 'Menge', 'Einzelpreis', 'Gesamtpreis'];
    body = table([number, (i) => i.code, (i) => i.name, (i) => count(i.qty), (i) => money(i.price), (i) => money(i.qty * i.price)].map((f, k) => [heads[k], f, [, , , countAlign, priceAlign, priceAlign][k]]));
  } else if (style === 'invoice') {
    body = table([['Sıra No', number], ['Mal Hizmet', (i) => `${i.code} ${i.name}`], ['Miktar', (i) => `${count(i.qty)} Adet`, 'right'], ['Birim Fiyat', (i) => money(i.price), 'right'], ['KDV Oranı', () => '%20,00', 'right'], ['KDV Tutarı', (i) => money(i.qty * i.price * 0.2), 'right'], ['Mal Hizmet Tutarı', (i) => money(i.qty * i.price), 'right']]);
  } else if (style === 'plain') {
    body = `<table>${items.map((i) => `<tr><td>${title(i)}</td><td>${count(i.qty)}</td><td>${money(i.price)}</td><td>${money(i.qty * i.price)}</td></tr>`).join('')}</table>`;
  } else if (style === 'small-tables') {
    body = items.map((i) => `<div class="card">${title(i)}<table><tr><th>Adet</th><th>Birim Fiyat</th><th>Toplam</th></tr><tr><td>${count(i.qty)}</td><td>${money(i.price)}</td><td>${money(i.qty * i.price)}</td></tr></table></div>`).join('');
  } else {
    const said = pick([(q) => `${count(q)} Adet`, (q) => `Adet: ${count(q)}`, (q) => `x${q}`]);
    const state = pick(['', '<div>Kargoya verildi</div>', '<div>Satıcı: Deneme Elektronik</div>']);
    if (style === 'cards') body = items.map((i) => `<div class="card">${title(i)}<div>${said(i.qty)}</div><div>${money(i.price)}</div>${state}</div>`).join('');
    else if (style === 'row') body = items.map((i) => `<div class="card" style="display:flex;gap:16px;align-items:center"><div style="width:60px;height:${pick([10, 40, 60])}px"></div><div style="flex:1">${title(i)}${state}</div><div style="width:80px">${said(i.qty)}</div><div style="width:110px;text-align:right">${money(i.qty * i.price)}</div></div>`).join('');
    else body = `<div style="display:grid;grid-template-columns:${pick(['1fr 1fr', '1fr 1fr 1fr'])};gap:14px">${items.map((i) => `<div class="card">${title(i)}<div>${said(i.qty)}</div><div>${money(i.price)}</div></div>`).join('')}</div>`;
  }
  const sum = items.reduce((a, i) => a + i.qty * i.price, 0);
  const css = `body{font:${pick([10, 11, 12, 13, 14, 15, 16])}px ${pick(['Arial', 'Verdana', 'Times New Roman', 'Segoe UI'])};line-height:${pick(['normal', '1.3', '1.5'])};margin:0}table{border-collapse:collapse;width:${pick(['100%', '100%', 'auto'])}}td,th{padding:${pick([3, 5, 8, 12])}px;vertical-align:${pick(['middle', 'top', 'bottom'])}}.card{padding:${pick([4, 8, 12])}px 0}`;
  const html = `<!doctype html><meta charset="utf-8"><title>Sipariş</title><style>${css}</style><h2>Sipariş Detayı</h2><p>Sipariş No: 48213377 - 12.03.2026</p>${body}<div style="text-align:right"><div>Ara Toplam: ${money(sum)}</div><div>Kargo: ${money(49.9)}</div><div>Genel Toplam: ${money(sum * 1.2 + 49.9)}</div></div><p>Teşekkür ederiz. 0850 123 45 67</p>`;
  const print = { format: pick(['A4', 'Letter']), scale: pick([1, 1, 0.8, 0.65, 1.2]), landscape: chance(0.15), displayHeaderFooter: chance(0.4), margin: { top: '12mm', bottom: '12mm', left: '10mm', right: '10mm' } };
  return { name: `${n} ${style}`, lines: items.map((i) => [i.code, i.qty]), html, print };
}

// The app's own code reads the places, so the fixture holds exactly what the reader is given.
const bundled = await build({ entryPoints: [path.join(ROOT, 'src/features/import/pdf.ts')], bundle: true, write: false, format: 'esm', platform: 'node', external: ['pdfjs-dist', '../projects/pdfjs'] });
const { pagesFromDocument } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString('base64')}`);
const short = (v) => Math.round(v * 10) / 10;

const orders = Array.from({ length: COUNT }, (_, n) => order(n));
const browser = await chromium.launch({ executablePath: chromiumPath() });
const page = await browser.newPage();
const out = [];
for (const o of orders) {
  await page.setContent(o.html);
  const data = new Uint8Array(await page.pdf(o.print));
  const doc = await getDocument({ data, verbosity: 0 }).promise;
  const pages = (await pagesFromDocument(doc)).map((p) => ({
    items: p.items.map((i) => [i.text, short(i.x), short(i.y), short(i.w), short(i.h)]),
    links: p.links.map((l) => [l.url, short(l.x), short(l.y), short(l.w), short(l.h)]),
  }));
  await doc.loadingTask.destroy();
  out.push({ name: o.name, lines: o.lines, pages });
}
await browser.close();
const file = path.resolve(process.argv[4] ?? path.join(ROOT, 'test-fixtures', 'orders', 'layouts.json'));
fs.writeFileSync(file, `[\n${out.map((o) => JSON.stringify(o)).join(',\n')}\n]\n`);
console.log(`${out.length} orders, ${fs.statSync(file).size} bytes`);
