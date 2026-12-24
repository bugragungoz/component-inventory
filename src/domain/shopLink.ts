/**
 * The kind of part that a shop's link names. Özdisan writes its own category into the address of
 * every product ("/p/Shift-Registers-252/texas-sn74hc595dr-519664"), so nothing has to be fetched.
 */
import { heuristicClassify } from './bulk';

export interface KindOfPart {
  category: string;
  subcategory: string;
}

/** Seen on order pages; words that the rules below would read wrongly or not at all. */
const OZDISAN: Array<[RegExp, KindOfPart]> = [
  [/^amplifiers$/, { category: 'ICs', subcategory: 'Op-Amp' }],
  [/analog to digital converter/, { category: 'ICs', subcategory: 'ADC' }],
  [/digital to analog converter/, { category: 'ICs', subcategory: 'DAC' }],
  [/^microcontrollers?$/, { category: 'Microcontrollers', subcategory: '' }],
  [/^power drivers$/, { category: 'ICs', subcategory: 'Gate Driver' }],
  [/^shift registers$/, { category: 'ICs', subcategory: 'Shift Register' }],
  [/^switch ics$/, { category: 'ICs', subcategory: '' }],
  [/^voltage reference/, { category: 'ICs', subcategory: 'Voltage Reference' }],
];

export function kindFromLink(link: string): KindOfPart | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (!/(?:^|\.)ozdisan\.com$/i.test(url.hostname)) return null;
  const words = /^\/p\/([^/]+?)-\d+\/[^/]/.exec(url.pathname)?.[1]?.replace(/-/g, ' ').toLowerCase();
  if (!words) return null;
  const known = OZDISAN.find(([name]) => name.test(words));
  if (known) return known[1];
  const guess = heuristicClassify({ id: 0, part_code: '', category: '', subcategory: '', description: words, manufacturer: '', package: '', notes: '', datasheet_url: '', quantity: 0 });
  return guess && { category: guess.category, subcategory: guess.subcategory };
}
