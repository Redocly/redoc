import type { AsyncMessageSubsection, WalkScope } from './context.js';
import type { DeepLinkBuilder } from '../../../utils/deep-link.js';

import { buildOpenApiFieldSuffix, serializeFieldParams } from '../../../utils/deep-link.js';

export type FieldDeepLink = {
  link: DeepLinkBuilder;
  type: string;
  in?: string;
  contentType?: string;
  responseCode?: string;
  fieldPath: string[];
  scope: WalkScope;
};

export function buildFieldDeepLink({
  link,
  type,
  in: inValue,
  contentType,
  responseCode,
  fieldPath,
  scope,
}: FieldDeepLink): string {
  const path = fieldPath.join('/') || undefined;

  // Schema pages render fields with `pathOnly` section context — anchors are
  // `<itemId>/path=<fieldPath>` with no `t=`.
  if (scope.pathOnly) {
    return path ? link(serializeFieldParams({ path })) : '';
  }

  return link(
    buildOpenApiFieldSuffix({
      t: type,
      in: inValue,
      c: responseCode,
      cb: scope.callbackId,
      ct: contentType,
      path,
    }),
  );
}

export function buildAsyncMessageDeepLink(
  link: DeepLinkBuilder,
  messageKey: string | undefined,
  subsection: AsyncMessageSubsection,
  fieldPath: string[],
): string {
  const params = serializeFieldParams({
    m: messageKey,
    t: subsection,
    path: fieldPath.join('/') || undefined,
  });
  return link(params ? `messages&${params}` : 'messages');
}
