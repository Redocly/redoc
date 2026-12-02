import { atom } from 'jotai';

import type { ApiItem } from '../types/store.js';
import type { RouteIndex } from '../utils/routing.js';

import { globalItemsAtom } from './store.js';
import { buildApiDocsRouteIndex } from '../utils/routing.js';

/** The items this mount renders. */
export const renderedItemsAtom = atom<ApiItem[]>((get) => {
  return get(globalItemsAtom);
});

/** Index of `renderedItemsAtom`; never null (no items give an empty index). */
export const routeIndexAtom = atom<RouteIndex>((get) => {
  const index = buildApiDocsRouteIndex(get(renderedItemsAtom));
  return index;
});
