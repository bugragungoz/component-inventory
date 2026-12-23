import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { kindFromLink } from './shopLink';
import { TAXONOMY } from './taxonomy';

const page = fs.readFileSync(path.resolve(__dirname, '../../test-fixtures/orders/ozdisan-order-detail.html'), 'utf8');
const links = [...new Set([...page.matchAll(/href="(\/p\/[^"]+)"/g)].map((m) => `https://www.ozdisan.com${m[1]}`))];

it('knows the kind of every part of the Özdisan order page from its link', () => {
  expect(links).toHaveLength(14);
  for (const l of links) {
    const kind = kindFromLink(l);
    const category = TAXONOMY.find((c) => c.name === kind?.category);
    expect(category, l).toBeDefined();
    if (kind!.subcategory) expect(category!.subcategories.map((s) => s.name), l).toContain(kind!.subcategory);
  }
  expect(kindFromLink(links.find((l) => l.includes('sn74hc595'))!)).toEqual({ category: 'ICs', subcategory: 'Shift Register' });
});

it('says nothing about other links', () => {
  for (const l of ['', 'not a link', 'https://www.motorobit.com/p/Amplifiers-242/x', 'https://ozdisan.com.example.org/p/Amplifiers-242/x', 'https://www.ozdisan.com/sepet', 'https://www.ozdisan.com/p/Zzz-9/x']) {
    expect(kindFromLink(l), l).toBeNull();
  }
});
