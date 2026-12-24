// The search box and the category search: what they find, in which order, and what they say when they find nothing.
import { check, finish, part, scenario } from '../scenario.mjs';

const codes = (h) => h.page.locator('.tr .code-cell').allInnerTexts().then((l) => l.map((t) => t.trim()).join(', '));
const find = async (h, text) => { await h.page.fill('#inventory-search', text); await h.page.waitForTimeout(150); return codes(h); };

const STOCK = [
  part('RC0603FR-0722KL', { category: 'Resistors', subcategory: 'Thick Film', resistance: '22k', tolerance: '1%' }),
  part('CRG-4K7', { category: 'Resistors', resistance: '4K7', tolerance: '0.1%' }),
  part('EEU-FR1V100', { category: 'Capacitors', subcategory: 'Electrolytic', description: '4.7uF 35V' }),
  part('BC547B', { category: 'Transistors', subcategory: 'BJT NPN' }),
  part('A10KLM358X', { category: 'ICs' }), part('LM358', { category: 'ICs', quantity: 3 }),
];

await scenario('the search finds what the table shows, in the language of the screen', { locale: 'tr-TR' }, async (h) => {
  for (const component of STOCK) await h.call('save_component', { component });
  await h.open();
  for (const [text, expected] of [['dirençler', 'CRG-4K7, RC0603FR-0722KL'], ['kalın film', 'RC0603FR-0722KL'], ['resistors', 'CRG-4K7, RC0603FR-0722KL'], ['1%', 'RC0603FR-0722KL'],
    ['4.7k', 'CRG-4K7'], ['4,7uF', 'EEU-FR1V100'], ['lm358', 'LM358, A10KLM358X']]) {
    const got = await find(h, text);
    check(`"${text}" finds ${expected}`, got === expected, got || 'nothing');
  }
});

await scenario('a search without a result offers the names it may have meant', { locale: 'tr-TR' }, async (h) => {
  const { page } = h;
  for (const component of STOCK) await h.call('save_component', { component });
  await h.open();
  await find(h, 'BC574');
  const offer = page.locator('.empty-state .did-you-mean');
  check('a mistyped code', await offer.getByRole('button', { name: 'BC547B' }).isVisible() && await offer.getByText('Bunu mu aradınız?').isVisible());
  await offer.getByRole('button', { name: 'BC547B' }).click({ timeout: 3000 }).catch(() => {});
  check('one click finds it', (await codes(h)) === 'BC547B' && (await page.evaluate(() => document.activeElement?.id)) === 'inventory-search', await codes(h));
  await find(h, 'kondansotor');
  await offer.getByRole('button', { name: 'Kondansatörler' }).click({ timeout: 3000 }).catch(() => {});
  check('a mistyped category word leads to its parts', (await codes(h)) === 'EEU-FR1V100', await codes(h));

  await page.fill('#inventory-search', '');
  await page.locator('.tree-row', { hasText: 'Dirençler' }).click();
  await find(h, 'LM358');
  check('a part that only the chosen category hides is not called unknown', (await page.getByText('Bu filtrelere uyan parça yok.').isVisible()) && (await offer.count()) === 0);
  await page.getByRole('button', { name: 'Filtreleri temizle' }).click();
  check('Clear filters puts the focus into the search', (await page.evaluate(() => document.activeElement?.id)) === 'inventory-search');

  const box = page.getByLabel('Kategori ara');
  await box.fill('tranzistor');
  await page.waitForTimeout(100);
  const side = page.locator('.sidebar');
  check('the category search says that nothing matches', await side.getByText('Eşleşen kategori yok.').isVisible());
  await side.getByRole('button', { name: 'Transistörler', exact: true }).click({ timeout: 3000 }).catch(() => {});
  check('and offers the name', (await box.inputValue()) === 'Transistörler' && await side.locator('.tree-row', { hasText: 'Transistörler' }).isVisible(), await box.inputValue());
});

finish('inventory-search');
