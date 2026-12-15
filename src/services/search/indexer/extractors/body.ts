import { hasRbacScope } from '../../../../adapters/rbac.js';

import type { ExtractContext, Extractor } from './context.js';

import {
  buildOpenApiSectionSuffix,
  CALLBACKS_SECTION,
  makeDeepLink,
} from '../../../../utils/deep-link.js';
import { accessFilterOf } from '../../../../utils/access-filter.js';
import { makeParam } from '../param.js';
import { fieldsPlaceOf, REQUEST_BODY_PLACE, scopedPlace } from '../places.js';
import { addRow, addSchemaUse, describe } from './context.js';

export const bodyExtractor: Extractor = {
  matches: (node) =>
    !!node.mediaTypeSchemas || !!node.schemaId || (node.variant === 'body' && !!node.description),
  extract(node, ctx) {
    if (node.variant === 'body') extractBodyDescription(node, ctx);
    if (!ctx.hasSchemas) return;
    const place = scopedPlace(fieldsPlaceOf(node.variant), ctx.scope.callbackId);
    const isResponse = node.variant === 'responses';
    const accessFilter = accessFilterOf(node);

    if (node.mediaTypeSchemas) {
      const entries = Object.entries(node.mediaTypeSchemas).filter(
        ([, content]) => !hasRbacScope(content) && content.schemaId,
      );
      for (const [mediaType, content] of entries) {
        addSchemaUse(
          ctx,
          ctx.walker.extractSchemaFields(
            {
              schemaId: content.schemaId as string,
              place,
              link: ctx.link,
              mediaType,
              hasMultipleMediaTypes: entries.length > 1,
              isResponse,
              accessFilter,
            },
            ctx.scope,
          ),
        );
      }
    } else if (node.schemaId) {
      addSchemaUse(
        ctx,
        ctx.walker.extractSchemaFields(
          { schemaId: node.schemaId, place, link: ctx.link, isResponse, accessFilter },
          ctx.scope,
        ),
      );
    }
  },
};

/** The request body's own description, as one row on the body section (responses have the same). */
function extractBodyDescription(
  node: Parameters<Extractor['extract']>[0],
  ctx: ExtractContext,
): void {
  const text = describe(ctx, node.description);
  if (!text) return;
  const suffix = buildOpenApiSectionSuffix('request', 'body');
  const scoped = ctx.scope.callbackId
    ? `${buildOpenApiSectionSuffix(CALLBACKS_SECTION, ctx.scope.callbackId)}/${suffix}`
    : suffix;
  const mediaTypes = node.mediaTypeSchemas
    ? Object.entries(node.mediaTypeSchemas)
        .filter(([, content]) => !hasRbacScope(content))
        .map(([mediaType]) => mediaType)
    : node.mediaTypes;
  addRow(
    ctx,
    makeParam({
      name: mediaTypes?.join(', ') || 'body',
      description: text,
      place: scopedPlace(REQUEST_BODY_PLACE, ctx.scope.callbackId),
      type: 'unknown',
      deepLink: ctx.slug ? makeDeepLink(ctx.slug, scoped) : undefined,
    }),
  );
}
