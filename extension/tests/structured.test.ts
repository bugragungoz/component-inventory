import { parseCinvPayload, buildPayload } from '@cinv/core';
import { describe, expect, it } from 'vitest';
import { fromDataLayer, fromJsonLd, wholeCount } from '../src/structured';

describe('dataLayer', () => {
  it('reads GA4 view_cart items and drops shop stock codes', () => {
    const dl = [{ event: 'page_view' }, { event: 'view_cart', ecommerce: { items: [
      { item_id: '48213', item_name: 'LM7805 Regülatör TO-220', quantity: 3 },
      { item_id: 'NE555P', item_name: 'NE555 Timer', quantity: '2' },
    ] } }];
    const r = fromDataLayer(dl, 'direncnet', false)!;
    expect(r.kind).toBe('cart');
    expect(r.items[0]).toMatchObject({ code: undefined, qty: 3 });
    expect(r.items[1]).toMatchObject({ code: 'NE555P', qty: 2 });
    expect(fromDataLayer(dl, 'robotistan', true)!.items[1]!.code).toBeUndefined();
  });

  it('prefers purchase, reads gtag argument arrays, ignores view-only events', () => {
    expect(fromDataLayer([['event', 'add_to_cart', { items: [{ item_name: 'A', quantity: 1 }] }], ['event', 'purchase', { items: [{ item_name: 'B', quantity: 4 }] }]], 'x', false)).toMatchObject({ kind: 'order', items: [{ name: 'B', qty: 4 }] });
    expect(fromDataLayer([{ event: 'view_item', ecommerce: { items: [{ item_name: 'A', quantity: 1 }] } }], 'x', false)).toBeNull();
  });

  it('never guesses a count', () => {
    const r = fromDataLayer([{ event: 'view_cart', ecommerce: { items: [{ item_name: 'A', quantity: 2.5 }, { item_name: 'B', quantity: 'iki' }, { item_name: 'C', quantity: 1 }] } }], 'x', false)!;
    expect(r.items.map((i) => i.name)).toEqual(['C']);
    expect(r.skipped).toEqual(['A', 'B']);
    expect(wholeCount('1.000')).toBeNull();
  });

  const list = (event: string, ...items: Array<[string, number]>) => ({ event, ecommerce: { items: items.map(([item_name, quantity]) => ({ item_name, quantity })) } });
  const read = (...dl: unknown[]) => fromDataLayer(dl, 'x', false);
  const lines = (...dl: unknown[]) => read(...dl)?.items.map((i) => `${i.name} x${i.qty}`).join(', ') ?? null;

  it('never offers what was removed, refunded, wished for or only put in', () => {
    for (const event of ['remove_from_cart', 'refund', 'add_to_wishlist', 'add_to_cart', 'gtm.click', '']) expect([event, lines(list(event, ['LM358', 5]))]).toEqual([event, null]);
    expect(lines({ event: 'removeFromCart', ecommerce: { remove: { products: [{ name: 'LM358', quantity: 5 }] } } })).toBeNull();
    expect(lines({ event: 'addToCart', ecommerce: { add: { products: [{ name: 'LM358', quantity: 5 }] } } })).toBeNull();
  });

  it('reads the older form of a purchase, which may have no event name', () => {
    expect(read({ ecommerce: { purchase: { products: [{ name: 'LM358', quantity: 5 }] } } })).toMatchObject({ kind: 'order', items: [{ name: 'LM358', qty: 5 }] });
  });

  it('takes the latest list of the cart, without what was changed after it', () => {
    const cart = list('view_cart', ['LM358', 5], ['NE555', 3], ['BC547', 10]);
    expect(lines(cart, list('begin_checkout', ['LM358', 5]))).toBe('LM358 x5');
    expect(lines(cart, list('remove_from_cart', ['LM358', 5]))).toBe('NE555 x3, BC547 x10');
    // The page says by how much, not what is left; the owner is told instead.
    const changed = read(cart, list('remove_from_cart', ['BC547', 4]), list('add_to_cart', ['NE555', 1]), list('add_to_cart', ['TL072', 2]))!;
    expect(changed.items.map((i) => i.name)).toEqual(['LM358']);
    expect(changed.skipped).toEqual(['NE555', 'BC547', 'TL072']);
    expect(lines(cart, list('add_to_cart', ['TL072', 2]), list('view_cart', ['TL072', 2]))).toBe('TL072 x2');
    expect(read(list('view_cart', ['LM358', 5]), list('remove_from_cart', ['LM358', 5]))).toBeNull();
    expect(lines(list('purchase', ['LM358', 5]), list('remove_from_cart', ['LM358', 5]))).toBe('LM358 x5');
  });

  it('offers nothing of a cart that was emptied afterwards', () => {
    const cart = list('view_cart', ['LM358', 5]);
    expect(read(cart, list('view_cart'))).toBeNull();
    expect(lines(cart, list('view_cart'), list('view_cart', ['TL072', 2]))).toBe('TL072 x2');
    expect(lines(list('purchase', ['LM358', 5]), list('view_cart'))).toBe('LM358 x5');
  });

  it("applies only the shop's own pack rule", () => {
    const items = [{ item_name: "10K Direnç 1/4W 10'lu Paket", quantity: 2 }, { item_name: '91K 603 SMD Direnç - 10 Adet', quantity: 3 }];
    expect(fromDataLayer([{ event: 'view_cart', ecommerce: { items } }], 'robotistan', true)!.items.map((i) => i.packSize)).toEqual([undefined, undefined]);
    expect(fromDataLayer([{ event: 'view_cart', ecommerce: { items } }], 'motorobit', true)!.items.map((i) => i.packSize)).toEqual([undefined, 10]);
  });
});

describe('JSON-LD', () => {
  it('reads a Product inside @graph and an Order with quantities', () => {
    expect(fromJsonLd([{ '@graph': [{ '@type': 'Product', name: 'ATmega328P-PU', mpn: 'ATMEGA328P-PU' }] }], 'x', false)).toMatchObject({ kind: 'product', items: [{ code: 'ATMEGA328P-PU', qty: 1 }] });
    const r = fromJsonLd([{ '@type': 'Order', orderedItem: [{ '@type': 'OrderItem', orderQuantity: 5, orderedItem: { '@type': 'Product', name: '1N4007 Diyot' } }] }], 'x', false)!;
    expect(r).toMatchObject({ kind: 'order', items: [{ qty: 5 }] });
  });

  it('leaves out an order that was cancelled or sent back', () => {
    const order = (orderStatus: unknown, name: string) => ({ '@type': 'Order', orderStatus, orderedItem: [{ orderQuantity: 5, orderedItem: { name } }] });
    const r = fromJsonLd([order('https://schema.org/OrderCancelled', 'A1'), order('http://schema.org/OrderReturned', 'A2'), order({ '@id': 'schema:OrderCancelled' }, 'A3'), order('https://schema.org/OrderDelivered', 'A4'), order(undefined, 'A5')], 'x', false)!;
    expect(r.items.map((i) => i.name)).toEqual(['A4', 'A5']);
    expect(fromJsonLd([order('OrderCancelled', 'A1')], 'x', false)).toBeNull();
  });

  it('an order whose counts cannot be read is not a product', () => {
    const r = fromJsonLd([{ '@type': 'Order', orderedItem: [{ orderQuantity: 'iki', orderedItem: { name: '1N4007 Diyot' } }, { orderQuantity: 3 }] }, { '@type': 'Product', name: 'NE555' }], 'x', false);
    expect(r).toEqual({ kind: 'order', items: [], skipped: ['1N4007 Diyot', ''] });
  });

  it('builds a payload the app accepts', () => {
    const r = fromJsonLd([{ '@type': 'Product', name: 'NE555', sku: '123' }], 'robotistan', true)!;
    const parsed = parseCinvPayload(JSON.stringify(buildPayload({ site: 'robotistan', kind: r.kind, url: 'https://www.robotistan.com/ne555', items: r.items })));
    expect(parsed.ok).toBe(true);
  });
});
