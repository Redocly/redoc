import { combineUrls } from '@redocly/theme/core/utils/urls';

import { isRecord } from '../../utils/is-record.js';
import { sanitizeItemId } from '../../utils/string.js';
import { normalizePath, toRelativePath } from '../../utils/url.js';

export type RouteIds = (id: string) => string;

export function createRouteIds(items: unknown): RouteIds {
  const routeIds = new Map<string, string>();
  const slashIds: string[] = [];
  const taken = new Set<string>();
  for (const id of isRecord(items) ? Object.keys(items) : []) {
    if (id.endsWith('/')) slashIds.push(id);
    else taken.add(sanitizeItemId(id));
  }

  for (const id of slashIds) {
    const trimmed = id.replace(/(?<!\/)\/+$/, '');
    let routeId = trimmed;
    for (let n = 1; taken.has(sanitizeItemId(routeId)); n++) routeId = `${trimmed}-${n}`;
    taken.add(sanitizeItemId(routeId));
    routeIds.set(id, routeId);
  }

  return (id) => routeIds.get(id) ?? id;
}

export function channelLink({
  basePath,
  tagSlug,
  protocolSlug,
  channelId,
}: {
  basePath: string;
  tagSlug?: string;
  protocolSlug: string;
  channelId: string;
}): string {
  return combineUrls(basePath, tagSlug, protocolSlug, sanitizeItemId(channelId)).toLowerCase();
}

export function operationLink(channelLink: string, operationId: string): string {
  return combineUrls(channelLink, 'operations', sanitizeItemId(operationId)).toLowerCase();
}

export function relativeLink(link: string, basePath: string): string {
  return normalizePath(toRelativePath(link, basePath)).toLowerCase();
}
