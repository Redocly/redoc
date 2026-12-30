import { atom } from 'jotai';

import type { ApiItem } from '../types/store.js';
import type { RouteIndex } from '../utils/routing.js';

import { globalItemsAtom, globalOptionsAtom } from './store.js';
import { contentType } from '../types/common.js';
import { buildApiDocsRouteIndex } from '../utils/routing.js';

const hideInfoSectionAtom = atom((get): boolean => get(globalOptionsAtom).hideInfoSection);

/** The items this mount renders. */
export const renderedItemsAtom = atom<ApiItem[]>((get) => {
  return get(globalItemsAtom);
});

/** Index of `renderedItemsAtom`; never null (no items give an empty index). */
export const routeIndexAtom = atom<RouteIndex>((get) => {
  const index = buildApiDocsRouteIndex(get(renderedItemsAtom));
  if (get(hideInfoSectionAtom)) {
    index.landingPage = index.allRoutes.find(
      (route) => route !== index.rootPage && route.content !== null,
    );
  }
  return index;
});

/** Paths of the item routes that have no tag or group heading above them. */
export const untaggedItemPathsAtom = atom<ReadonlySet<string>>((get) => {
  const { allRoutes, itemToParentTag } = get(routeIndexAtom);
  const paths = new Set<string>();
  for (const route of allRoutes) {
    if (route.content?.contentType !== contentType.ITEM) continue;
    const visited = new Set<string>([route.path]);
    let parent = itemToParentTag.get(route.path);
    while (parent && parent.tag.content?.contentType !== contentType.GROUP) {
      if (visited.has(parent.tag.path)) {
        parent = undefined;
        break;
      }
      visited.add(parent.tag.path);
      parent = itemToParentTag.get(parent.tag.path);
    }
    if (!parent) paths.add(route.path);
  }
  return paths;
});
