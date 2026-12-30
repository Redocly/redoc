import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ReactNode } from 'react';

import { DeepLinkSectionContext } from '../../../../hooks/useDeepLinkSection.js';
import { useLinksToPartHeaders } from '../FieldEncoding.js';

const section = { t: 'request' as const };

function wrapper({ children }: { children: ReactNode }) {
  return (
    <DeepLinkSectionContext.Provider value={section}>{children}</DeepLinkSectionContext.Provider>
  );
}

function hashListenersOf(partPaths: string[]): number {
  const addListener = vi.spyOn(window, 'addEventListener');
  renderHook(() => useLinksToPartHeaders(partPaths), { wrapper });
  return addListener.mock.calls.filter(([event]) => event === 'hashchange').length;
}

describe('useLinksToPartHeaders', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not listen to the URL hash for a row without nested parts', () => {
    expect(hashListenersOf([])).toBe(0);
  });

  it('listens to the URL hash for a row with nested part headers', () => {
    expect(hashListenersOf(['file/[0]'])).toBeGreaterThan(0);
  });
});
