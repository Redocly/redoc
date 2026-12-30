import type { ApiItem, ApiItemContent } from '../types/store.js';
import type { BadgeData } from '../types/common.js';

import { contentType } from '../types/common.js';
import { tryDecodeURIComponent } from './string.js';

export type RouteItem = {
  path: string;
  label: string;
  content: ApiItemContent;
  badges?: BadgeData[];
  deprecated?: boolean;
  eager?: boolean;
};

export type TagWithItems = {
  tag: RouteItem;
  items: RouteItem[];
};

export type RouteIndex = {
  allRoutes: RouteItem[];
  tagByPath: Map<string, TagWithItems>;
  itemToParentTag: Map<string, TagWithItems>;
  routeIndexByPath: Map<string, number>;
  /** The overview: the first route, which every adapter emits with content. */
  rootPage: RouteItem | undefined;
  /** The entry that the base path shows in place of a hidden overview; unset while the overview shows. */
  landingPage?: RouteItem;
  tags: RouteItem[];
};

type CollectedRoutes = {
  allRoutes: RouteItem[];
  tagsWithItems: TagWithItems[];
  allTagsWithItems?: TagWithItems[];
};

type CollectRoutesParams = CollectedRoutes & {
  apiItems: ApiItem[];
  parentTag: TagWithItems | null;
};

/** Route lookup for a menu tree: every linked item and group in source order, tags by path, and each item's owning tag, including items nested in sub-groups. */
export function buildApiDocsRouteIndex(items: ApiItem[]): RouteIndex {
  const collected: Required<CollectedRoutes> = {
    allRoutes: [],
    tagsWithItems: [],
    allTagsWithItems: [],
  };
  collectRoutes(items, null, collected);
  return indexRoutes(collected.allRoutes, collected.tagsWithItems, collected.allTagsWithItems);
}

/** @deprecated Use `buildApiDocsRouteIndex(items)`. */
export function buildRouteIndex(
  allRoutes: RouteItem[],
  tagsWithItems: TagWithItems[],
  _basePath: string,
  allTagsWithItems?: TagWithItems[],
): RouteIndex {
  return indexRoutes(allRoutes, tagsWithItems, allTagsWithItems ?? tagsWithItems);
}

/** @deprecated Use `buildApiDocsRouteIndex(items)`. */
export function collectRoutesRecursively({
  apiItems,
  parentTag,
  ...collected
}: CollectRoutesParams): void {
  collectRoutes(apiItems, parentTag, collected);
}

function indexRoutes(
  allRoutes: RouteItem[],
  tagsWithItems: TagWithItems[],
  allTags: TagWithItems[],
): RouteIndex {
  const tagByPath = new Map<string, TagWithItems>();
  const itemToParentTag = new Map<string, TagWithItems>();
  const routeIndexByPath = new Map<string, number>();

  for (const tagData of allTags) {
    tagByPath.set(tagData.tag.path, tagData);
    for (const item of tagData.items) {
      itemToParentTag.set(item.path, tagData);
    }
  }

  for (let i = 0; i < allRoutes.length; i++) {
    const route = allRoutes[i];

    routeIndexByPath.set(route.path, i);
    const decoded = tryDecodeURIComponent(route.path);
    if (decoded !== route.path) {
      routeIndexByPath.set(decoded, i);
    }
  }

  return {
    allRoutes,
    tagByPath,
    itemToParentTag,
    routeIndexByPath,
    rootPage: allRoutes[0],
    tags: tagsWithItems.map((t) => t.tag),
  };
}

const DIRECTORY_INDEX_RE = /\/(index(\.(ya?ml|json|graphql|gql|html?))?)?$/;

export function resolveRouteByPathname(
  routeIndex: RouteIndex,
  pathname: string,
): RouteItem | undefined {
  const normalized = tryDecodeURIComponent(pathname || '/').toLowerCase();

  const index = routeIndex.routeIndexByPath.get(normalized);
  if (index !== undefined) return routeIndex.allRoutes[index];

  const withoutIndex = normalized.replace(DIRECTORY_INDEX_RE, '');
  if (withoutIndex !== normalized) {
    const indexFallback = routeIndex.routeIndexByPath.get(withoutIndex || '/');
    if (indexFallback !== undefined) return routeIndex.allRoutes[indexFallback];
  }

  if (normalized === '/') return routeIndex.allRoutes[0];
  return undefined;
}

/** The route that `pathname` shows: its own route, or `routeIndex.landingPage` at the base path. */
export function resolveShownRoute(routeIndex: RouteIndex, pathname: string): RouteItem | undefined {
  const route = resolveRouteByPathname(routeIndex, pathname);
  if (route !== routeIndex.rootPage) return route;
  return routeIndex.landingPage ?? route;
}

/**
 * `items` without the overview entry, the one that links to `basePath`, when `hideInfoSection`
 * is `true` in `options`, whether normalized or as configured; otherwise `items` itself.
 */
export function withoutHiddenOverview<T extends { link?: string }>(
  items: T[],
  basePath: string,
  options: { hideInfoSection?: unknown },
): T[] {
  if (options.hideInfoSection !== true) return items;
  return items.filter((item) => item.link !== basePath);
}

function collectRoutes(
  apiItems: ApiItem[],
  parentTag: TagWithItems | null,
  collected: CollectedRoutes,
): void {
  for (const item of apiItems) {
    if (item.type === 'link' && item.link) {
      const routeItem = toRouteItem(item);
      collected.allRoutes.push(routeItem);
      if (parentTag) {
        parentTag.items.push(routeItem);
      }
      continue;
    }

    if (item.type === 'group') {
      if (item.link) {
        const tagRoute = toRouteItem(item);
        collected.allRoutes.push(tagRoute);
        const tagData: TagWithItems = { tag: tagRoute, items: [] };

        if (parentTag) {
          parentTag.items.push(tagRoute);
        } else if (tagData.tag.content !== null) {
          collected.tagsWithItems.push(tagData);
        }
        collected.allTagsWithItems?.push(tagData);

        if (item.items) {
          collectRoutes(item.items as ApiItem[], tagData, collected);
        }
      } else if (item.items) {
        collectRoutes(item.items as ApiItem[], parentTag, collected);
      }
      continue;
    }

    if (item.type === 'separator' && item.items) {
      collectRoutes(item.items as ApiItem[], parentTag, collected);
    }
  }
}

/** The route path of an item, which is also its item id: the decoded, lower-cased route slug or link. */
export function routePathOf(item: ApiItem): string {
  return tryDecodeURIComponent(item.routeSlug ?? item.link ?? '').toLowerCase();
}

function toRouteItem(item: ApiItem): RouteItem {
  const path = routePathOf(item);
  const badges = 'badges' in item ? item.badges : undefined;
  const deprecated = 'deprecated' in item ? item.deprecated : undefined;
  return {
    path,
    label: item.label ?? '',
    content: item.content as ApiItemContent,
    badges,
    deprecated,
  };
}

export type FlatDescendant = RouteItem & {
  /** Path of the hub whose open state gates this descendant's render. For
   *  items under a GROUP sub-tag this is the sub-tag itself; items under a
   *  non-GROUP sub-tag (an AsyncAPI channel) inherit the channel's own gate,
   *  so a channel's operations render whenever the channel does. */
  gatePath: string;
  key: string;
};

export type TopLevelEntry = {
  sectionId: string;
  key: string;
  content: NonNullable<RouteItem['content']>;
  path: string;
  /** Descendants flattened (tag's direct items + any nested sub-tags + their items, in source order). */
  children: FlatDescendant[];
};

export function buildTopLevelEntries(routeIndex: RouteIndex): TopLevelEntry[] {
  const entries: TopLevelEntry[] = [];
  const entryKeyOf = createSiblingKeys();
  for (const route of routeIndex.allRoutes) {
    if (routeIndex.landingPage && route === routeIndex.rootPage) continue;
    // Section pointers live inside the root page's overview, not as their own section.
    if (route.content === null) continue;
    // Children of tags get rendered inside their owning top-level tag's LazySection.
    if (routeIndex.itemToParentTag.has(route.path)) continue;

    const tagData = routeIndex.tagByPath.get(route.path);
    const children = tagData ? flattenTagDescendants(tagData, routeIndex.tagByPath) : [];

    entries.push({
      sectionId: route.path,
      key: entryKeyOf(route.path),
      content: route.content,
      path: route.path,
      children,
    });
  }
  return entries;
}

function createSiblingKeys(): (path: string) => string {
  const copiesByPath = new Map<string, number>();
  return (path) => {
    const copy = (copiesByPath.get(path) ?? 0) + 1;
    copiesByPath.set(path, copy);
    return copy === 1 ? path : `${path}#${copy}`;
  };
}

function flattenTagDescendants(
  tag: TagWithItems,
  tagByPath: Map<string, TagWithItems>,
  gatePath: string = tag.tag.path,
  keyOf: (path: string) => string = createSiblingKeys(),
): FlatDescendant[] {
  const result: FlatDescendant[] = [];
  for (const item of tag.items) {
    result.push({ ...item, gatePath, key: keyOf(item.path) });
    const subTag = tagByPath.get(item.path);
    if (subTag) {
      const subGatePath =
        subTag.tag.content?.contentType === contentType.ITEM ? gatePath : subTag.tag.path;
      result.push(...flattenTagDescendants(subTag, tagByPath, subGatePath, keyOf));
    }
  }
  return result;
}

export function buildEagerSlugs(
  activeRoute: RouteItem | undefined,
  routeIndex: RouteIndex,
): Set<string> {
  const set = new Set<string>();
  if (!activeRoute) return set;

  // Section pointer routes (no body of their own) live inside the root
  // page's overview — eager-mount the root page.
  if (activeRoute.content === null && routeIndex.rootPage) {
    set.add(routeIndex.rootPage.path);
    return set;
  }

  // Eager-mount the active route so `useApiDocsScroll` finds real content
  // (not a placeholder) when it `scrollIntoView`s.
  set.add(activeRoute.path);

  // When the active route IS a tag, also mount its first renderable child
  // so the user sees content inside the tag instead of just a header.
  const activeTagData = routeIndex.tagByPath.get(activeRoute.path);
  if (activeTagData) {
    const firstChild = activeTagData.items.find((item) => item.content !== null);
    if (firstChild) {
      set.add(firstChild.path);
    }
  }

  return set;
}
