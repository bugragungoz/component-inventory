/** The menu behind the button of the extension: switches the panel on and off, everywhere or in one shop. */
import { SHOPS } from '@cinv/core';
import tokens from '../../src/styles/tokens.css?inline';
import { browser } from './chrome';
import { msg } from './i18n';
import { MARK } from './mark';
import popupCss from './popup.css?inline';
import { loadSwitches, saveSwitches, type Switches } from './switches';

const style = document.createElement('style');
style.textContent = tokens + popupCss;
document.head.append(style);
document.documentElement.lang = msg('lang');
const dark = matchMedia('(prefers-color-scheme: dark)');
const setTheme = () => { document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light'; };
setTheme();
dark.addEventListener('change', setTheme);

const main = document.querySelector('main')!;
main.innerHTML = `<header>${MARK}<h1>${msg('panelTitle')}</h1><span></span></header><p></p>`;
const manifest = browser?.runtime?.getManifest();
main.querySelector('span')!.textContent = manifest?.version_name ?? manifest?.version ?? '';
const note = main.querySelector('p')!;

function switchRow(label: string, name = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = name;
  b.setAttribute('role', 'switch');
  b.innerHTML = '<span></span><span class="track" aria-hidden="true"></span>';
  b.firstElementChild!.textContent = label;
  return b;
}

const all = switchRow(msg('showPanel'), 'all');
const head = document.createElement('h2');
head.textContent = msg('shops');
const shops = SHOPS.map((shop) => ({ shop, row: switchRow(shop.label) }));
// The rows appear with their stored state, so that no click starts from another one.

let now: Switches = { on: true, off: [] };
function draw(): void {
  all.setAttribute('aria-checked', String(now.on));
  note.textContent = msg(now.on ? 'panelOn' : 'panelOff');
  for (const { shop, row } of shops) {
    row.setAttribute('aria-checked', String(!now.off.includes(shop.id)));
    row.disabled = !now.on;
  }
}
async function change(next: Switches): Promise<void> {
  now = next;
  draw();
  await saveSwitches(next).catch(async () => {
    now = await loadSwitches();
    draw();
  });
}
all.addEventListener('click', () => void change({ ...now, on: !now.on }));
for (const { shop, row } of shops) {
  row.addEventListener('click', () => void change({ ...now, off: now.off.includes(shop.id) ? now.off.filter((x) => x !== shop.id) : [...now.off, shop.id] }));
}
void loadSwitches().then((s) => {
  now = s;
  draw();
  main.append(all, head, ...shops.map((x) => x.row));
});
