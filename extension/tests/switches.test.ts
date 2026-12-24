import { describe, expect, it } from 'vitest';
import { SHOPS } from '@cinv/core';
import manifest from '../manifest.json';
import { readSwitches, shownOn } from '../src/switches';

describe('the switches of the extension', () => {
  it('are on until the owner says otherwise, also with something unreadable in the storage', () => {
    for (const stored of [undefined, null, 'x', {}, { off: 'motorobit' }, { on: 1, off: [4] }]) expect(readSwitches(stored)).toEqual({ on: true, off: [] });
  });
  it('hide the panel everywhere, or in one shop', () => {
    expect(shownOn({ on: false, off: [] }, 'www.motorobit.com')).toBe(false);
    expect(shownOn({ on: true, off: ['motorobit'] }, 'www.motorobit.com')).toBe(false);
    expect(shownOn({ on: true, off: ['motorobit'] }, 'www.ozdisan.com')).toBe(true);
    expect(shownOn({ on: true, off: [] }, 'example.com')).toBe(false);
  });
});

describe('the manifest', () => {
  it('asks for the known shops only, over https, and for no permission but its own storage', () => {
    const wanted = SHOPS.flatMap((s) => s.hosts.map((h) => `https://*.${h}/*`)).sort();
    for (const c of manifest.content_scripts) expect([...c.matches].sort()).toEqual(wanted);
    expect(manifest.permissions).toEqual(['storage']);
    expect(manifest).not.toHaveProperty('host_permissions');
    expect(manifest).not.toHaveProperty('background');
  });
});
