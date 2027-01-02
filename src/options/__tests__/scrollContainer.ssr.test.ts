// @vitest-environment node
import { describe, expect, it } from 'vitest';

import type { RawApiDocsOptions } from '../../types/options.js';

import { normalizeOptions } from '../normalizeOptions.js';
import { findScrollContainerAncestor } from '../../hooks/useScrollContainer.js';

function rawOption(value: RawApiDocsOptions['scrollContainer']): RawApiDocsOptions {
  return {
    specType: 'openapi',
    metadata: {},
    downloadUrls: [],
    scrollContainer: value,
  } as RawApiDocsOptions;
}

describe('scrollContainer option in server-side Node (no window/document)', () => {
  it('runs in a real Node environment without DOM globals', () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
  });

  it('normalizes selector strings lazily and returns null when resolving during SSR', () => {
    const normalized = normalizeOptions(rawOption('#scroll-modal'));
    expect(typeof normalized.scrollContainer).toBe('function');
    // Resolving the selector must not touch `document` when `document` is undefined in Node.
    expect(normalized.scrollContainer?.()).toBeNull();
  });

  it('normalizes and invokes a user resolver callback without DOM dependencies', () => {
    const normalized = normalizeOptions(rawOption(() => null));
    expect(normalized.scrollContainer?.()).toBeNull();
  });

  it('findScrollContainerAncestor short-circuits without window or document during SSR', () => {
    expect(findScrollContainerAncestor(null)).toBeNull();
    // A non-null input must still be ignored because IS_BROWSER is false.
    expect(findScrollContainerAncestor({} as HTMLElement)).toBeNull();
  });
});
