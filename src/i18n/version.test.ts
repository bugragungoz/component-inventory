import { afterEach, describe, expect, it } from 'vitest';
import { setLocale, t } from './index';

afterEach(() => setLocale('en'));

describe('a version in a sentence', () => {
  it('is kept in its order in a language that is read from the right', () => {
    setLocale('ar');
    expect(t('status.newer', { version: '1.0.0-beta.10' })).toContain('\u20661.0.0-beta.10\u2069');
    expect(t('about.version', { version: '1.0.0-beta.10' })).toContain('\u20661.0.0-beta.10\u2069');
  });
  it('has nothing around it elsewhere', () => {
    setLocale('en');
    expect(t('status.newer', { version: '1.0.0-beta.10' })).toBe('1.0.0-beta.10 is available');
  });
});
