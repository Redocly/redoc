import { describe, expect, it, afterEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';
import { HashRouter, MemoryRouter } from 'react-router';

import type { ReactNode } from 'react';
import type { ItemStore } from '../../../jotai/itemStore.js';

import { globalStoreAtom } from '../../../jotai/store.js';
import { itemStoreAtom, itemStoreFieldAtom } from '../../../jotai/itemStore.js';
import { normalizeOptions } from '../../../options/normalizeOptions.js';
import { ItemIdContext } from '../../../hooks/useDeepLinkSection.js';
import { TelemetryContext } from '../../../contexts/telemetry.js';
import { RedocTelemetry } from '../../../telemetry/RedocTelemetry.js';
import { reassertUrlHash } from '../../../hooks/useUrlHashReassert.js';
import {
  convertExplicitExample,
  useActiveMessageKey,
  useActiveResponseCode,
  useKeyFromHash,
  usePanelMessageKey,
  useResponseSectionDeepLink,
  useSelectResponseCode,
} from '../hooks.js';

const ITEM_ID = 'pets/get-pet-by-id';

function createGlobalStore(basePath: string = '') {
  const store = createStore();
  store.set(globalStoreAtom, {
    items: [],
    store: { schemaStore: {}, exampleStore: {}, securitySchemeStore: {} },
    options: normalizeOptions({
      specType: 'openapi',
      downloadUrls: [],
      metadata: {},
      basePath,
    }),
  });
  return store;
}

// `useKeyFromHash` reads `window.location.hash` directly (via
// `useSyncExternalStore`) instead of `useLocation()` so that the hook only
// re-renders on hash changes — see `useUrlHash` in `hooks.ts`. That means
// tests must update jsdom's `window.location.hash`, not just the
// MemoryRouter entry.
function makeWrapper(hash: string, itemId: string = ITEM_ID) {
  window.location.hash = hash;
  const store = createGlobalStore();
  return ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[{ pathname: `/openapi/${itemId}`, hash }]}>
      <JotaiProvider store={store}>
        <ItemIdContext.Provider value={itemId}>{children}</ItemIdContext.Provider>
      </JotaiProvider>
    </MemoryRouter>
  );
}

function makeHashRouterWrapper(deepLinkHash: string) {
  window.location.hash = `#/openapi/${ITEM_ID}${deepLinkHash}`;
  const store = createGlobalStore();
  return ({ children }: { children: ReactNode }) => (
    <HashRouter>
      <JotaiProvider store={store}>
        <ItemIdContext.Provider value={ITEM_ID}>{children}</ItemIdContext.Provider>
      </JotaiProvider>
    </HashRouter>
  );
}

/** With `basePath: '/'` the item id is the absolute route path. */
const ROOT_ITEM_ID = `/${ITEM_ID}`;

function makeRootBasePathWrapper(hash: string) {
  window.location.hash = hash;
  const store = createGlobalStore('/');
  return ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[{ pathname: ROOT_ITEM_ID, hash }]}>
      <JotaiProvider store={store}>
        <ItemIdContext.Provider value={ROOT_ITEM_ID}>{children}</ItemIdContext.Provider>
      </JotaiProvider>
    </MemoryRouter>
  );
}

afterEach(() => {
  window.location.hash = '';
});

const CODES = ['200', '2XX', '404'];

describe('convertExplicitExample', () => {
  it('writes a positional example under the boundary its media type key declares', () => {
    expect(convertExplicitExample([{ id: 1 }], 'multipart/mixed; boundary=Frame42', {})).toMatch(
      /^--Frame42\r\nContent-Type: application\/json/,
    );
  });
});

describe('useKeyFromHash', () => {
  it('extracts the response code when the docs are served at the root (basePath "/")', () => {
    const { result } = renderHook(() => useKeyFromHash(ROOT_ITEM_ID, CODES, 'c'), {
      wrapper: makeRootBasePathWrapper(`#${ITEM_ID}/response&c=404/body`),
    });
    expect(result.current).toBe('404');
  });

  it('extracts the response code under a hash router, whose fragment also holds the route', () => {
    const { result } = renderHook(() => useKeyFromHash(ITEM_ID, CODES, 'c'), {
      wrapper: makeHashRouterWrapper(`#${ITEM_ID}/response&c=404/body`),
    });
    expect(result.current).toBe('404');
  });

  it('extracts the response code from a c= deep-link hash for the current item', () => {
    const { result } = renderHook(() => useKeyFromHash(ITEM_ID, CODES, 'c'), {
      wrapper: makeWrapper(`#${ITEM_ID}/response&c=404/body`),
    });
    expect(result.current).toBe('404');
  });

  it('resolves a lowercased hash value back to the canonical response code (e.g. 2XX)', () => {
    const { result } = renderHook(() => useKeyFromHash(ITEM_ID, CODES, 'c'), {
      wrapper: makeWrapper(`#${ITEM_ID}/response&c=2xx/body`),
    });
    expect(result.current).toBe('2XX');
  });

  it('matches the item id case-insensitively', () => {
    const upperItemId = 'Pets/Get-Pet-By-Id';
    const { result } = renderHook(() => useKeyFromHash(upperItemId, CODES, 'c'), {
      wrapper: makeWrapper(`#${upperItemId.toLowerCase()}/response&c=404/body`, upperItemId),
    });
    expect(result.current).toBe('404');
  });

  it('ignores an unknown response code so the section can fall back to its first response', () => {
    const { result } = renderHook(() => useKeyFromHash(ITEM_ID, CODES, 'c'), {
      wrapper: makeWrapper(`#${ITEM_ID}/response&c=418/body`),
    });
    expect(result.current).toBeUndefined();
  });

  it('ignores a hash that targets a different item', () => {
    const { result } = renderHook(() => useKeyFromHash(ITEM_ID, CODES, 'c'), {
      wrapper: makeWrapper('#other/item/response&c=404/body'),
    });
    expect(result.current).toBeUndefined();
  });

  it('returns undefined when the hash has no c= param', () => {
    const { result } = renderHook(() => useKeyFromHash(ITEM_ID, CODES, 'c'), {
      wrapper: makeWrapper(`#${ITEM_ID}/response`),
    });
    expect(result.current).toBeUndefined();
  });

  it('returns undefined when itemId is missing', () => {
    const { result } = renderHook(() => useKeyFromHash(undefined, CODES, 'c'), {
      wrapper: makeWrapper(`#${ITEM_ID}/response&c=404/body`),
    });
    expect(result.current).toBeUndefined();
  });
});

describe('useResponseSectionDeepLink', () => {
  it('builds a body deep-link for the active response code', () => {
    const { result } = renderHook(() => useResponseSectionDeepLink('404', 'body'), {
      wrapper: makeWrapper(''),
    });
    expect(result.current).toContain('response&c=404/body');
  });

  it('builds a headers deep-link for the active response code', () => {
    const { result } = renderHook(() => useResponseSectionDeepLink('404', 'headers'), {
      wrapper: makeWrapper(''),
    });
    expect(result.current).toContain('response&c=404/headers');
  });

  it('omits the response suffix when there is no active code', () => {
    const { result } = renderHook(() => useResponseSectionDeepLink('', 'body'), {
      wrapper: makeWrapper(''),
    });
    expect(result.current).not.toContain('c=');
  });
});

function makeStoreWrapper(hash: string, stored: Partial<ItemStore> = {}) {
  window.location.hash = hash;
  const store = createGlobalStore();
  store.set(itemStoreAtom(ITEM_ID), stored);
  const telemetry = new RedocTelemetry({ disabled: true });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <JotaiProvider store={store}>
      <TelemetryContext.Provider value={telemetry}>
        <ItemIdContext.Provider value={ITEM_ID}>{children}</ItemIdContext.Provider>
      </TelemetryContext.Provider>
    </JotaiProvider>
  );
  return { store, telemetry, wrapper };
}

const MESSAGES = ['orderPlaced', 'orderShipped', 'orderCancelled'];

describe('useActiveMessageKey', () => {
  const render = (hash: string, stored: Partial<ItemStore> = {}, keys = MESSAGES) =>
    renderHook(() => useActiveMessageKey(ITEM_ID, keys), makeStoreWrapper(hash, stored));

  it('returns the stored pick when the item still lists it', () => {
    expect(render('', { activeMessageKey: 'orderShipped' }).result.current).toBe('orderShipped');
  });

  it('ignores a stored pick the item no longer lists', () => {
    expect(render('', { activeMessageKey: 'gone' }).result.current).toBe('orderPlaced');
  });

  it('returns the m= deep link for this item', () => {
    expect(render(`#${ITEM_ID}/messages&m=ordercancelled`).result.current).toBe('orderCancelled');
  });

  it('ignores an m= deep link for another item', () => {
    expect(render('#other/item/messages&m=ordercancelled').result.current).toBe('orderPlaced');
  });

  it('prefers a deep link the reader just followed over the stored pick, until it is settled', () => {
    const { result, rerender } = render(`#${ITEM_ID}/messages&m=ordercancelled`, {
      activeMessageKey: 'orderShipped',
    });
    expect(result.current).toBe('orderCancelled');

    rerender();
    expect(result.current).toBe('orderShipped');
  });

  it('falls back to the first message', () => {
    expect(render('').result.current).toBe('orderPlaced');
  });

  it('returns undefined when the item lists no messages', () => {
    expect(render('', {}, []).result.current).toBeUndefined();
  });
});

describe('usePanelMessageKey', () => {
  it('does not re-render on hash changes when the panel lists no messages', () => {
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return usePanelMessageKey(ITEM_ID, []);
    }, makeStoreWrapper(''));
    const before = renders;

    act(() => {
      window.location.hash = `#${ITEM_ID}/messages&m=ordershipped`;
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      reassertUrlHash();
    });

    expect(renders).toBe(before);
    expect(result.current).toBeUndefined();
  });
});

const RESPONSE_CODES = ['200', '404', '500'];

describe('useActiveResponseCode', () => {
  const render = (hash: string, stored: Partial<ItemStore> = {}, preferred?: string) =>
    renderHook(
      () => useActiveResponseCode(ITEM_ID, RESPONSE_CODES, preferred),
      makeStoreWrapper(hash, stored),
    );

  it('returns the stored pick when the item still lists it', () => {
    expect(render(`#${ITEM_ID}/response&c=500`, { activeResponseCode: '404' }).result.current).toBe(
      '404',
    );
  });

  it('ignores a stored pick the item no longer lists', () => {
    expect(render('', { activeResponseCode: '418' }).result.current).toBe('200');
  });

  it('returns the c= deep link for this item', () => {
    expect(render(`#${ITEM_ID}/response&c=404/body`).result.current).toBe('404');
  });

  it('ignores a c= deep link for another item', () => {
    expect(render('#other/item/response&c=404/body').result.current).toBe('200');
  });

  it('places the preferred code between the deep link and the first code', () => {
    expect(render('', {}, '500').result.current).toBe('500');
    expect(render(`#${ITEM_ID}/response&c=404`, {}, '500').result.current).toBe('404');
    expect(render('', {}, '418').result.current).toBe('200');
  });

  it('returns undefined when the item lists no codes', () => {
    const { wrapper } = makeStoreWrapper('');
    expect(renderHook(() => useActiveResponseCode(ITEM_ID, []), { wrapper }).result.current).toBe(
      undefined,
    );
  });
});

describe('useSelectResponseCode', () => {
  it('stores the code and sends one response-code-tab message', () => {
    const { store, telemetry, wrapper } = makeStoreWrapper('');
    const send = vi.spyOn(telemetry, 'sendResponseCodeTabClickedMessage');
    const { result } = renderHook(() => useSelectResponseCode(ITEM_ID, 3), { wrapper });

    act(() => result.current('404'));

    expect(store.get(itemStoreFieldAtom({ itemId: ITEM_ID, key: 'activeResponseCode' }))).toBe(
      '404',
    );
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0][0]).toMatchObject({ statusClass: '4xx', total: 3 });
  });
});
