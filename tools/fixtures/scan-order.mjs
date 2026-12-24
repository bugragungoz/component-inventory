// Prints test-fixtures/orders/pdf/scanned-order.pdf: an invented order as one picture without a text
// layer, a little askew, as a flatbed scanner makes it. Usage: node tools/fixtures/scan-order.mjs
import path from 'node:path';
import { chromium } from 'playwright-core';
import { ROOT, chromiumPath } from '../../tests/ui/harness.mjs';

const lines = [['LM358DR', 'Opamp SOIC-8', 5, '3,50'], ['IRFZ44N', 'Mosfet TO-220', 12, '9,90'], ['BC547B', 'NPN transistör', 250, '0,45'], ['1N4148W', 'Diyot SOD-123', 100, '0,30']];
const browser = await chromium.launch({ executablePath: chromiumPath() });
const page = await browser.newPage({ viewport: { width: 827, height: 600 }, deviceScaleFactor: 2 });
await page.setContent(`<style>body{margin:0;background:#fff;font:15px Arial}main{padding:50px;rotate:.4deg}td,th{text-align:left;padding:9px 34px 9px 0}</style>
  <main><h2>Sipariş özeti</h2><table><tr><th>Ürün Kodu<th>Ürün Adı<th>Adet<th>Birim Fiyat</tr>${lines.map((l) => `<tr>${l.map((c) => `<td>${c}`).join('')} TL</tr>`).join('')}</table></main>`);
const picture = (await page.screenshot({ type: 'jpeg', quality: 60 })).toString('base64');
await page.setContent(`<style>body{margin:0}img{width:210mm}</style><img src="data:image/jpeg;base64,${picture}">`);
await page.pdf({ path: path.join(ROOT, 'test-fixtures/orders/pdf/scanned-order.pdf'), format: 'A4', printBackground: true });
await browser.close();
