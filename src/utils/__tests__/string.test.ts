import { describe, it, expect, vi } from 'vitest';

import {
  asString,
  safeSlugify,
  sanitizeItemId,
  slugifyHeading,
  strikethroughText,
  tryDecodeURIComponent,
} from '../string.js';

describe('asString', () => {
  it('keeps non-empty strings', () => {
    expect(asString('Summary')).toBe('Summary');
    expect(asString(' ')).toBe(' ');
  });

  it('drops undefined, null and empty strings', () => {
    expect(asString(undefined)).toBeUndefined();
    expect(asString(null)).toBeUndefined();
    expect(asString('')).toBeUndefined();
  });

  it('keeps unquoted YAML scalars, which the previous `||` fallback chains rendered as-is', () => {
    expect(asString(2024)).toBe('2024');
    expect(asString(1.5)).toBe('1.5');
    expect(asString(true)).toBe('true');
  });

  it('drops falsy scalars, matching the `||` fallthrough they used to get', () => {
    expect(asString(0)).toBeUndefined();
    expect(asString(false)).toBeUndefined();
    expect(asString(Number.NaN)).toBeUndefined();
  });

  it('drops objects and arrays', () => {
    expect(asString({ en: 'Summary' })).toBeUndefined();
    expect(asString(['Summary'])).toBeUndefined();
    expect(asString(() => 'Summary')).toBeUndefined();
  });
});

describe('tryDecodeURIComponent', () => {
  it('decodes valid escapes', () => {
    expect(tryDecodeURIComponent('/caf%C3%A9')).toBe('/café');
    expect(tryDecodeURIComponent('/a%5Cb')).toBe('/a\\b');
  });

  it('returns input with a malformed escape unchanged, without logging', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const input of ['/menu%zz', '/menu%', '/%E0%A4%A', '/deals/50%off']) {
      expect(tryDecodeURIComponent(input)).toBe(input);
    }
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('decodes the rest of a string around a lone percent sign', () => {
    expect(tryDecodeURIComponent('/other/50%%20off')).toBe('/other/50% off');
    expect(tryDecodeURIComponent('/other/50%off')).toBe('/other/50%off');
  });
});

describe('sanitizeItemId', () => {
  it('replaces hash symbols and lowercases', () => {
    expect(sanitizeItemId('Schema#Pet')).toBe('schema_pet');
  });

  it('percent-encodes backslashes', () => {
    expect(sanitizeItemId('Pets\\Get#One')).toBe('pets%5Cget_one');
  });
});

describe('slugifyHeading', () => {
  it.each([
    ['Getting started', 'Getting-started'],
    ['Rate limits:', 'Rate-limits:'],
    ['Pets & Owners', 'Pets-and-Owners'],
    ['Café', 'Cafe'],
    ['⚖️ Legal', 'Legal'],
    ['🗂️ Procedure: Deletion', 'Procedure:-Deletion'],
    ['x² + y²', 'x-+-y'],
    ['½ price', 'price'],
  ])('slugs %s as safeSlugify does', (heading, slug) => {
    expect(slugifyHeading(heading)).toBe(slug);
    expect(slugifyHeading(heading)).toBe(safeSlugify(heading));
  });

  it.each([
    ['(あ)', '(あ)'],
    ['用戶 (說明):', '用戶-(說明):'],
    ['  한국어  ', '한국어'],
    ['हिन्दी', 'हिन्दी'],
  ])('keeps the Unicode letters of %s', (heading, slug) => {
    expect(slugifyHeading(heading)).toBe(slug);
  });
});

describe('strikethroughText', () => {
  it('strikes through each grapheme without splitting it', () => {
    expect(strikethroughText('abc')).toBe('a\u0335b\u0335c\u0335');
    expect(strikethroughText('a\u{1F600}b')).toBe('a\u0335\u{1F600}\u0335b\u0335');
    expect(strikethroughText('e\u0301')).toBe('e\u0301\u0335');
    expect(strikethroughText('\u{1F1EF}\u{1F1F5}')).toBe('\u{1F1EF}\u{1F1F5}\u0335');
  });
});
