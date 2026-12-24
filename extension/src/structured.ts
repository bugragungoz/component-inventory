/**
 * Shop-independent extraction from the two structured signals most shop platforms expose: GA4/UA
 * dataLayer ecommerce events and schema.org JSON-LD. Pure functions, no DOM.
 */
import { packFromName, type CinvItem } from '@cinv/core';
import { looksLikeManufacturerMpn } from '../../src/domain/importFixup';

/** Events that list an order or the whole cart. Any other one is about something else: what is viewed, wished for or given back. */
const ORDER_EVENTS = ['purchase', 'transaction'];
const CART_EVENTS = ['view_cart', 'begin_checkout', 'checkout', 'checkout_progress', 'add_shipping_info', 'add_payment_info'];
/** Events that change the cart by some pieces. */
const ADD_EVENTS = ['add_to_cart', 'addToCart'];
const REMOVE_EVENTS = ['remove_from_cart', 'removeFromCart'];

type Obj = Record<string, unknown>;

function text(v: unknown, max = 300): string {
  return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** A count is a whole number of at least 1; anything else is "not read" (null), never guessed. */
export function wholeCount(v: unknown): number | null {
  if (typeof v === 'number') return Number.isInteger(v) && v > 0 ? v : null;
  const s = text(v).replace(/\s/g, '');
  return /^\d{1,6}$/.test(s) && Number(s) > 0 ? Number(s) : null;
}

/** An explicit mpn is trusted; a sku or item id only when the shop's sku is a manufacturer code. */
export function pickCode(mpn: unknown, others: unknown[], skuIsStockCode: boolean): string {
  const m = text(mpn, 64);
  if (m) return m;
  if (skuIsStockCode) return '';
  for (const c of others) {
    const s = text(c, 64);
    if (s && looksLikeManufacturerMpn(s)) return s;
  }
  return '';
}

export interface Extracted {
  kind: 'order' | 'cart' | 'product';
  items: CinvItem[];
  /** Lines whose count could not be read, by name (empty when there is none). */
  skipped: string[];
}

function eventName(entry: unknown): string {
  if (Array.isArray(entry)) return entry[0] === 'event' ? text(entry[1], 40) : '';
  return text((entry as Obj | null)?.event, 40);
}

/** What an entry lists, and under which key: the older form has the list inside `purchase`, `checkout`, `add` or `remove`. */
function products(entry: unknown): { list: Obj[]; key: string } | null {
  const params = (Array.isArray(entry) ? entry[2] : entry) as Obj | null;
  if (!params || typeof params !== 'object') return null;
  const ec = ((params.ecommerce as Obj | undefined) ?? params) as Obj;
  if (Array.isArray(ec.items)) return { list: ec.items as Obj[], key: '' };
  for (const key of ['purchase', 'checkout', 'cart', 'add', 'remove']) {
    const v = ec[key] as Obj | undefined;
    if (v && Array.isArray(v.products)) return { list: v.products as Obj[], key };
  }
  return Array.isArray(ec.products) ? { list: ec.products as Obj[], key: '' } : null;
}

const nameOf = (p: Obj) => text(p.item_name ?? p.name ?? p.title);
const countOf = (p: Obj) => wholeCount(p.quantity ?? p.qty);
const productKey = (p: Obj) => text(p.item_id ?? p.id ?? p.sku) || nameOf(p);

/**
 * The order in a dataLayer snapshot, else the latest list of the cart. A line that was taken out of the
 * cart after that list is gone. One that was changed otherwise is reported and not offered: such an
 * event says by how much, and shops do not agree on what it counts.
 */
export function fromDataLayer(dataLayer: unknown, site: string, skuIsStockCode: boolean): Extracted | null {
  if (!Array.isArray(dataLayer)) return null;
  let kind: 'order' | 'cart' | null = null;
  let lines = new Map<string, { product: Obj; changed: boolean }>();
  for (const entry of dataLayer) {
    const found = products(entry);
    if (!found) continue;
    const event = eventName(entry) || found.key;
    if (!found.list.length) {
      // The cart as it is now: empty.
      if (kind === 'cart' && CART_EVENTS.includes(event)) kind = null;
      continue;
    }
    const isOrder = ORDER_EVENTS.includes(event);
    if (isOrder || (kind !== 'order' && CART_EVENTS.includes(event))) {
      kind = isOrder ? 'order' : 'cart';
      lines = new Map(found.list.map((product, i) => [`${i} ${productKey(product)}`, { product, changed: false }]));
    } else if (kind === 'cart' && (ADD_EVENTS.includes(event) || REMOVE_EVENTS.includes(event))) {
      for (const product of found.list) {
        const key = productKey(product);
        const same = [...lines].filter(([, l]) => productKey(l.product) === key);
        const [only] = same.length === 1 ? same : [];
        const gone = REMOVE_EVENTS.includes(event) && only && !only[1].changed && (countOf(product) ?? 0) >= (countOf(only[1].product) ?? Infinity);
        if (gone) lines.delete(only[0]);
        else if (same.length) for (const [, line] of same) line.changed = true;
        else if (ADD_EVENTS.includes(event)) lines.set(`new ${key}`, { product, changed: true });
      }
    }
  }
  if (!kind) return null;
  const skipped: string[] = [];
  const items: CinvItem[] = [];
  for (const { product: p, changed } of lines.values()) {
    const name = nameOf(p);
    const code = pickCode(p.mpn, [p.item_id, p.id, p.sku], skuIsStockCode);
    const qty = changed ? null : countOf(p);
    if (qty === null || (!name && !code)) skipped.push(name || code);
    else items.push({ name: name || code, code: code || undefined, qty, packSize: packFromName(site, name)?.size });
  }
  return items.length || skipped.length ? { kind, items, skipped } : null;
}

function flatten(node: unknown, out: Obj[] = []): Obj[] {
  if (Array.isArray(node)) node.forEach((n) => flatten(n, out));
  else if (node && typeof node === 'object') {
    out.push(node as Obj);
    if ((node as Obj)['@graph']) flatten((node as Obj)['@graph'], out);
  }
  return out;
}

const types = (n: Obj) => ([] as unknown[]).concat(n['@type']).map((x) => String(x ?? '').toLowerCase());

/** An order that was cancelled or sent back; its status is a word, an address or a node. */
const isGivenBack = (order: Obj) => /Order(?:Cancelled|Returned)\b/i.test(JSON.stringify(order.orderStatus ?? ''));

/** schema.org Order (with quantities) or a single Product (quantity typed by the owner). */
export function fromJsonLd(objects: unknown[], site: string, skuIsStockCode: boolean): Extracted | null {
  const nodes = flatten(objects);
  const items: CinvItem[] = [];
  const skipped: string[] = [];
  for (const n of nodes) {
    if (!types(n).includes('order') || isGivenBack(n)) continue;
    for (const oi of ([] as Obj[]).concat((n.orderedItem as Obj[] | Obj | undefined) ?? [])) {
      const prod = ((oi.orderedItem as Obj | undefined) ?? oi) as Obj;
      const name = text(prod.name);
      const qty = wholeCount(oi.orderQuantity);
      const code = pickCode(prod.mpn, [prod.sku], skuIsStockCode);
      if (qty === null || (!name && !code)) {
        skipped.push(name || code);
        continue;
      }
      items.push({ name: name || code, code: code || undefined, qty, packSize: packFromName(site, name)?.size });
    }
  }
  if (items.length || skipped.length) return { kind: 'order', items, skipped };
  const product = nodes.find((n) => types(n).includes('product'));
  if (!product) return null;
  const name = text(product.name);
  return { kind: 'product', items: [{ name, code: pickCode(product.mpn, [product.sku], skuIsStockCode) || undefined, qty: 1, packSize: packFromName(site, name)?.size }], skipped: [] };
}
