import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';

import type { ApiItem, ApiStore } from '../../types/store.js';

import { contentType } from '../../types/common.js';
import { initializeSearch } from '../../services/search/init.js';
import { useSearchEngine } from '../useSearchEngine.js';

vi.mock('../../services/search/init.js', { spy: true });

const ITEMS = [
  {
    type: 'link',
    label: 'List orders',
    link: '/docs/listorders',
    content: { contentType: contentType.ITEM, children: [] },
  },
] as unknown as ApiItem[];

const STORE = { schemaStore: {} } as unknown as ApiStore;

type IdleWindow = Window & {
  requestIdleCallback?: (task: () => void) => number;
};

let originalRequestIdleCallback: IdleWindow['requestIdleCallback'];

beforeEach(() => {
  vi.mocked(initializeSearch).mockClear();
  originalRequestIdleCallback = (window as IdleWindow).requestIdleCallback;
  (window as IdleWindow).requestIdleCallback = (task) => {
    task();
    return 1;
  };
});

afterEach(() => {
  cleanup();
  (window as IdleWindow).requestIdleCallback = originalRequestIdleCallback;
});

function render() {
  return renderHook(() => useSearchEngine(ITEMS, STORE, '/docs'));
}

describe('useSearchEngine', () => {
  it('does not build the index on an idle page until search is requested', async () => {
    const { result } = render();

    await act(async () => {});

    expect(initializeSearch).not.toHaveBeenCalled();
    expect(result.current.isReady).toBe(false);
    expect(await result.current.search('orders')).toEqual([]);
  });

  it('builds the index when search is first requested', async () => {
    const { result } = render();

    await act(async () => {
      result.current.ensureIndex();
    });

    await waitFor(() => expect(result.current.isReady).toBe(true));
    expect(await result.current.search('orders')).toHaveLength(1);
  });

  it('builds the index once for repeated requests', async () => {
    const { result } = render();

    await act(async () => {
      result.current.ensureIndex();
      result.current.ensureIndex();
    });

    await waitFor(() => expect(result.current.isReady).toBe(true));
    expect(initializeSearch).toHaveBeenCalledTimes(1);
  });

  it('rebuilds a requested index when the items change', async () => {
    const { result, rerender } = renderHook(({ items }) => useSearchEngine(items, STORE, '/docs'), {
      initialProps: { items: ITEMS },
    });
    await act(async () => {
      result.current.ensureIndex();
    });
    await waitFor(() => expect(result.current.isReady).toBe(true));

    rerender({ items: [...ITEMS] });

    await waitFor(() => expect(result.current.isReady).toBe(true));
    expect(initializeSearch).toHaveBeenCalledTimes(2);
  });
});
