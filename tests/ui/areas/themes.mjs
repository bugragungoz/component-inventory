// Every theme on the real page: contrast as the browser draws it, and nothing too wide.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../harness.mjs';
import { check, finish, openSettings, part, rowFor, scenario } from '../scenario.mjs';

const THEMES = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/design/themes.json'), 'utf8'));
const axe = fs.readFileSync(path.join(ROOT, 'node_modules/axe-core/axe.min.js'), 'utf8');

const PARTS = [['LM358', 'ICs', 'Op-Amp', 12], ['1N4148', 'Diodes', 'Signal', 0], ['BC547', 'Transistors', 'BJT', 4]];

await scenario('contrast in all themes', { locale: 'en-US' }, async (h) => {
  const { page } = h;
  for (const [code, category, subcategory, quantity] of PARTS) await h.call('save_component', { component: part(code, { category, subcategory, quantity }) });
  await h.call('create_project', { name: 'Clock' });
  await h.open();
  await page.addScriptTag({ content: axe });
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
  await rowFor(h, 'LM358').click();
  await page.locator('.tree-row').nth(1).click();
  const wrong = (at) => page.evaluate(async (scope) => {
    const res = await window.axe.run(document.querySelector(scope), { runOnly: ['color-contrast'], resultTypes: ['violations'] });
    return res.violations.flatMap((v) => v.nodes.map((n) => `${n.target} ${n.any[0]?.data?.contrastRatio}`));
  }, at);
  const use = (t) => page.evaluate(([id, dark]) => {
    document.documentElement.dataset.palette = id;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [t.id, t.dark]);
  // axe says nothing about placeholders.
  const faint = (fields) => page.evaluate((list) => {
    const pixel = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const paint = (colors) => {
      pixel.clearRect(0, 0, 1, 1);
      for (const c of colors) { pixel.fillStyle = c; pixel.fillRect(0, 0, 1, 1); }
      const [r, g, b] = [...pixel.getImageData(0, 0, 1, 1).data].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    return list.flatMap((at) => {
      const el = document.querySelector(at);
      if (!el?.placeholder) return [`${at} has no placeholder`];
      const ground = [];
      for (let e = el; e; e = e.parentElement) ground.unshift(getComputedStyle(e).backgroundColor);
      const [a, b] = [paint(ground), paint([...ground, getComputedStyle(el, '::placeholder').color])].sort((x, y) => y - x);
      const ratio = (a + 0.05) / (b + 0.05);
      return ratio < 4.5 ? [`${at} ${ratio.toFixed(2)}`] : [];
    });
  }, fields);
  const inAll = async (name, look) => {
    const found = [];
    for (const t of THEMES) {
      await use(t);
      for (const x of await look()) found.push(`${t.id}: ${x}`);
    }
    check(name, found.length === 0, `${found.length ? found.length : ''} ${found.slice(0, 6).join(' ; ')}`.trim());
  };
  const onPage = [];
  for (const t of THEMES) {
    await use(t);
    for (const x of await wrong('.app')) onPage.push(`${t.id}: ${x}`);
  }
  check(`the inventory can be read in ${THEMES.length} themes`, onPage.length === 0, onPage.slice(0, 6).join(' ; '));
  await inAll('the hints in the search fields too', () => faint(['.search-box input', '.sidebar-search input']));
  await page.locator('.td-check').first().click();
  await inAll('the bar of the chosen parts', () => wrong('.selection-bar'));
  await page.keyboard.press('Control+k');
  await inAll('the command search', async () => [...await wrong('.bg-scrim'), ...await faint(['.bg-scrim input'])]);
  await page.keyboard.press('Escape');
  await page.locator('.nav-item').nth(1).click();
  await page.locator('.project-row[aria-current=true]').waitFor();
  await inAll('the chosen project', () => wrong('.project-list'));
  await page.locator('.nav-item').first().click();
  await openSettings(h, 'about');
  const inSettings = [];
  for (const t of THEMES) {
    await use(t);
    for (const x of await wrong('.settings')) inSettings.push(`${t.id}: ${x}`);
  }
  check('and so can the settings', inSettings.length === 0, inSettings.slice(0, 6).join(' ; '));
});

finish('themes');
