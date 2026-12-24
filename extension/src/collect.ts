/**
 * Reads the open page: a known order page first, then JSON-LD orders, the dataLayer, a JSON-LD product.
 * On a known order page the dataLayer is not asked: it can hold a cart from before the order.
 */
import { buildPayload, detectShop, type CinvPayload } from '@cinv/core';
import { fromOrderPage } from './orders';
import { fromDataLayer, fromJsonLd } from './structured';

export function readDataLayer(timeout = 600): Promise<unknown[]> {
  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    const onMsg = (ev: MessageEvent) => {
      if (ev.source !== window || !ev.data || ev.data.cinv !== 'datalayer' || ev.data.id !== id) return;
      clearTimeout(timer);
      window.removeEventListener('message', onMsg);
      resolve(Array.isArray(ev.data.data) ? ev.data.data : []);
    };
    const timer = setTimeout(() => {
      window.removeEventListener('message', onMsg);
      resolve([]);
    }, timeout);
    window.addEventListener('message', onMsg);
    window.postMessage({ cinv: 'request-datalayer', id }, window.location.origin);
  });
}

export function readJsonLd(doc: Document = document): unknown[] {
  const out: unknown[] = [];
  doc.querySelectorAll('script[type="application/ld+json"]').forEach((el) => {
    try {
      out.push(JSON.parse(el.textContent ?? ''));
    } catch {
      /* not JSON */
    }
  });
  return out;
}

export interface Collected {
  /** Without items when the page has an order or a cart whose lines could not be read. */
  payload: CinvPayload;
  /** The lines that could not be read, by name. */
  skipped: string[];
}

export async function collect(doc: Document = document, loc: Location = location, dataLayer?: unknown[]): Promise<Collected | null> {
  const shop = detectShop(loc.hostname);
  const site = shop?.id ?? loc.hostname;
  const stock = shop?.skuIsStockCode ?? false;
  const order = shop ? fromOrderPage(shop.id, doc, loc) : null;
  const ld = fromJsonLd(readJsonLd(doc), site, stock);
  const ldOrder = ld?.kind === 'order' ? ld : null;
  const dl = order || ldOrder ? null : fromDataLayer(dataLayer ?? (await readDataLayer()), site, stock);
  const found = [order, ldOrder, dl, order ? null : ld].filter((x) => x !== null);
  const hit = found.find((x) => x.items.length) ?? found[0];
  if (!hit) return null;
  return { payload: buildPayload({ site, kind: hit.kind, url: loc.href, items: hit.items, skipped: hit.skipped.length }), skipped: hit.skipped };
}
