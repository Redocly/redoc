import { describe, expect, it } from 'vitest';
import { createStore } from 'jotai';

import type { ApiItem } from '../../types/store.js';

import { globalStoreAtom } from '../store.js';
import { routeIndexAtom } from '../routes.js';
import { resolveRouteByPathname } from '../../utils/routing.js';
import { makeGroupItem, makeLinkItem } from '../../utils/__tests__/routing.utils.js';

const ITEMS: ApiItem[] = [
  makeLinkItem('/', 'Overview'),
  makeGroupItem('/pets', 'Pets', [makeLinkItem('/pets/list', 'List pets')]),
];

function storeWithItems(items: ApiItem[]): ReturnType<typeof createStore> {
  const store = createStore();
  store.set(globalStoreAtom, { ...store.get(globalStoreAtom), items });
  return store;
}

describe('routeIndexAtom', () => {
  it('indexes the store items on the first read', () => {
    const index = storeWithItems(ITEMS).get(routeIndexAtom);

    expect(resolveRouteByPathname(index, '/')?.path).toBe('/');
    expect(resolveRouteByPathname(index, '/pets/list')?.path).toBe('/pets/list');
    expect(index.itemToParentTag.get('/pets/list')?.tag.path).toBe('/pets');
  });

  it('is an empty index when the store has no items', () => {
    const index = createStore().get(routeIndexAtom);

    expect(index.allRoutes).toEqual([]);
    expect(index.rootPage).toBeUndefined();
  });

  it('rebuilds when the items change', () => {
    const store = storeWithItems(ITEMS);
    const before = store.get(routeIndexAtom);

    store.set(globalStoreAtom, {
      ...store.get(globalStoreAtom),
      items: [...ITEMS, makeLinkItem('/orders', 'Orders')],
    });
    const after = store.get(routeIndexAtom);

    expect(after).not.toBe(before);
    expect(resolveRouteByPathname(after, '/orders')?.path).toBe('/orders');
  });
});
