import { combineUrls } from '@redocly/theme/core/utils/urls';

import { sanitizeItemId } from '../../utils/string.js';
import { normalizePath, toRelativePath } from '../../utils/url.js';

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
