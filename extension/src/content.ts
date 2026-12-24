/**
 * The panel on shop pages (bottom right, in a shadow root so the shop's CSS cannot reach
 * it). Styled with the Bugra tokens. Sends the page to the app through a component-inventory://
 * link, or as a .cinv.json file when the link would be too long, and always keeps "save as file"
 * one click away: the page cannot tell whether Windows opened the app.
 */
import { DEEP_LINK_MAX_CHARS, encodeDeepLink, type CinvPayload } from '@cinv/core';
import { alive } from './chrome';
import tokens from '../../src/styles/tokens.css?inline';
import { collect, type Collected } from './collect';
import { diagnose } from './diagnose';
import { msg } from './i18n';
import { MARK } from './mark';
import panelCss from './panel.css?inline';
import { loadSwitches, onSwitches, shownOn, type Switches } from './switches';


function download(name: string, text: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

const saveFile = (p: CinvPayload) => download(`${p.source.site}-${p.source.kind}.cinv.json`, JSON.stringify(p, null, 2));

const host = document.createElement('div');
host.setAttribute('data-cinv', '');
host.style.cssText = 'all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647';
const dark = matchMedia('(prefers-color-scheme: dark)');
const setTheme = () => host.setAttribute('data-theme', dark.matches ? 'dark' : 'light');
setTheme();
dark.addEventListener?.('change', setTheme);
const root = host.attachShadow({ mode: 'open' });
const style = document.createElement('style');
style.textContent = tokens.replace(/:root\[data-theme='(dark|light)'\]/g, ":host([data-theme='$1'])").replace(/:root/g, ':host') + panelCss;
root.append(style);

const panel = document.createElement('section');
panel.className = 'panel';
panel.setAttribute('aria-label', msg('panelLabel'));
panel.innerHTML = `
  <header><span class="mark">${MARK}</span><strong>${msg('panelTitle')}</strong><button class="icon" data-act="min" aria-label="${msg('minimize')}" title="${msg('minimize')}">&#x2212;</button></header>
  <p class="status" role="status"></p>
  <label class="qty" hidden><span>${msg('quantity')}</span><input type="number" min="1" step="1" value="1" inputmode="numeric"></label>
  <div class="actions">
    <button class="primary" data-act="send">${msg('send')}</button>
    <button data-act="file">${msg('saveFile')}</button>
    <button class="quiet" data-act="diag" title="${msg('diagnoseTitle')}">${msg('diagnose')}</button>
  </div>
  <div class="note" role="alert" hidden></div>`;
const pill = document.createElement('button');
pill.className = 'pill';
pill.innerHTML = `${MARK}<span>${msg('panelTitle')}</span>`;
pill.setAttribute('aria-label', msg('expand'));
root.append(panel, pill);

const $ = <T extends Element>(sel: string) => panel.querySelector(sel) as T;
const status = $<HTMLParagraphElement>('.status');
const note = $<HTMLDivElement>('.note');
const qtyBox = $<HTMLLabelElement>('.qty');
const qtyInput = $<HTMLInputElement>('.qty input');

let minimized = false;
try {
  minimized = sessionStorage.getItem('cinv-min') === '1';
} catch {
  /* storage blocked */
}
const showPanel = (open: boolean) => {
  minimized = !open;
  panel.hidden = !open;
  pill.hidden = open;
  try {
    sessionStorage.setItem('cinv-min', open ? '0' : '1');
  } catch {
    /* storage blocked */
  }
};
showPanel(!minimized);
pill.addEventListener('click', () => showPanel(true));

let noteTimer = 0;
function say(text: string, action?: { label: string; run: () => void }): void {
  note.textContent = text;
  if (action) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.addEventListener('click', () => {
      note.hidden = true;
      action.run();
    });
    note.append(b);
  }
  note.hidden = false;
  clearTimeout(noteTimer);
  noteTimer = window.setTimeout(() => { note.hidden = true; }, action ? 60_000 : 8000);
}

/** "1 line" and "5 lines" are two messages: the browser's message files have no plural forms. */
const counted = (key: string, n: number, ...more: string[]) => (n === 1 ? msg(`${key}One`, ...more) : msg(key, n, ...more));
const NAMED = 5;
/** The lines that are left out, by name. */
function skippedText(names: string[]): string {
  if (!names.length) return '';
  const shown = names.slice(0, NAMED).map((n) => n || msg('unnamed')).join(', ');
  return msg('skipped', names.length > NAMED ? msg('andMore', shown, names.length - NAMED) : shown);
}

const kindLabel = (k: string) => msg(k === 'order' ? 'kindOrder' : k === 'cart' ? 'kindCart' : 'kindProduct');
let current: Collected | null = null;

async function refresh(): Promise<void> {
  current = await collect();
  const sendBtn = $<HTMLButtonElement>('[data-act="send"]');
  const fileBtn = $<HTMLButtonElement>('[data-act="file"]');
  if (!current) {
    status.textContent = msg('nothing');
    qtyBox.hidden = true;
    sendBtn.disabled = fileBtn.disabled = true;
    return;
  }
  const p = current.payload;
  const { length } = p.items;
  status.textContent = [length ? counted('found', length, kindLabel(p.source.kind)) : msg(p.source.kind === 'order' ? 'orderUnread' : 'cartUnread'), skippedText(current.skipped)].filter(Boolean).join(' ');
  qtyBox.hidden = p.source.kind !== 'product';
  sendBtn.disabled = fileBtn.disabled = !length;
}

/** The payload to send, with the typed quantity on a product page; null when the quantity is wrong. */
function ready(): CinvPayload | null {
  if (!current?.payload.items.length) return null;
  const p: CinvPayload = JSON.parse(JSON.stringify(current.payload));
  if (p.source.kind === 'product') {
    const q = Number(qtyInput.value);
    if (!Number.isInteger(q) || q < 1 || q > 999_999) {
      say(msg('qtyInvalid'));
      return null;
    }
    p.items.forEach((i) => { i.qty = q; });
  }
  return p;
}

panel.addEventListener('click', async (e) => {
  if (!alive()) return stop();
  const act = (e.target as HTMLElement).closest('button')?.dataset.act;
  if (act === 'min') showPanel(false);
  if (act === 'send' || act === 'file') {
    await refresh();
    const p = ready();
    if (!p) return;
    const n = p.items.length;
    if (act === 'file') {
      saveFile(p);
      say(counted('saved', n));
      return;
    }
    const link = await encodeDeepLink(p);
    if (link.length > DEEP_LINK_MAX_CHARS) {
      saveFile(p);
      say(counted('tooBig', n));
      return;
    }
    location.href = link;
    say(counted('sent', n), { label: msg('notOpened'), run: () => { saveFile(p); say(counted('saved', n)); } });
  }
  if (act === 'diag') {
    const text = JSON.stringify(await diagnose(), null, 2);
    try {
      await navigator.clipboard.writeText(text);
      say(msg('diagCopied'));
    } catch {
      download('tani-raporu.json', text);
      say(msg('diagSaved'));
    }
  }
});

/** An older copy of the extension that is still loaded from another folder would show a second panel, also while this one is off. */
function removeOthers(): void {
  for (const other of document.querySelectorAll('[data-cinv]')) if (other !== host) other.remove();
}

/** Single-page shops add their data after load and change the URL without reloading: read again for half a minute. */
const CHECKS = 12;
let checks = 0;
function show(): void {
  if (host.isConnected) return;
  document.documentElement.appendChild(host);
  checks = 0;
  void refresh();
}

/** Reads the page again while the panel is on; a script that lost its extension takes its panel away instead. */
function again(): void {
  if (!alive()) stop();
  else if (host.isConnected) void refresh();
}

const timer = window.setInterval(() => {
  if (!alive()) return stop();
  if (checks >= CHECKS) return;
  checks++;
  removeOthers();
  again();
}, 2500);

function stop(): void {
  clearInterval(timer);
  window.removeEventListener('popstate', again);
  window.removeEventListener('hashchange', again);
  host.remove();
}

const follow = (s: Switches) => (shownOn(s, location.hostname) ? show() : host.remove());
removeOthers();
void loadSwitches().then(follow);
onSwitches(follow);
window.addEventListener('popstate', again);
window.addEventListener('hashchange', again);
