import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';

import type { ReactNode } from 'react';
import type { ApiItem } from '../../types/store.js';

import { contentType } from '../../types/common.js';
import { globalStoreAtom } from '../../jotai/store.js';
import { ItemIdContext } from '../useDeepLinkSection.js';
import { useHeadingTag } from '../useHeadingTag.js';

function link(path: string): ApiItem {
  return {
    type: 'link',
    link: path,
    routeSlug: path,
    label: path,
    content: { contentType: contentType.ITEM, children: [] },
  };
}

function group(path: string, type: 'group' | 'item', items: ApiItem[]): ApiItem {
  return {
    type: 'group',
    link: path,
    routeSlug: path,
    label: path,
    content: {
      contentType: type === 'group' ? contentType.GROUP : contentType.ITEM,
      children: [],
    },
    items,
  };
}

function headingTagOf(items: ApiItem[], itemId: string, level: number): string {
  const store = createStore();
  store.set(globalStoreAtom, { ...store.get(globalStoreAtom), items });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <JotaiProvider store={store}>
      <ItemIdContext.Provider value={itemId}>{children}</ItemIdContext.Provider>
    </JotaiProvider>
  );
  return renderHook(() => useHeadingTag(level), { wrapper }).result.current;
}

describe('useHeadingTag', () => {
  const overview: ApiItem = {
    ...link('/'),
    content: { contentType: contentType.OVERVIEW, children: [] },
  };

  it('renders an item one level higher when its parent has the same path and no tag heading', () => {
    const items = [overview, group('/orders', 'item', [link('/orders')])];

    expect(headingTagOf(items, '/orders', 3)).toBe('h2');
  });

  it('keeps the level of an item under a tag heading', () => {
    const items = [overview, group('/pets', 'group', [link('/pets/list')])];

    expect(headingTagOf(items, '/pets/list', 3)).toBe('h3');
  });

  it('renders an item without a tag heading one level higher', () => {
    const items = [overview, link('/list-pets')];

    expect(headingTagOf(items, '/list-pets', 3)).toBe('h2');
    expect(headingTagOf(items, '/list-pets', 5)).toBe('h4');
  });

  it('renders an operation of an untagged channel one level higher', () => {
    const items = [overview, group('/channels/orders', 'item', [link('/channels/orders/send')])];

    expect(headingTagOf(items, '/channels/orders/send', 5)).toBe('h4');
  });

  it('keeps the level of an operation of a channel under a tag heading', () => {
    const items = [
      overview,
      group('/orders', 'group', [group('/orders/orders', 'item', [link('/orders/orders/send')])]),
    ];

    expect(headingTagOf(items, '/orders/orders/send', 5)).toBe('h5');
  });

  it('keeps the level on the overview', () => {
    expect(headingTagOf([overview], '/', 2)).toBe('h2');
  });
});
