import type { Extractor } from './context.js';

import { makeDeepLink } from '../../../../utils/deep-link.js';
import { makeParam } from '../param.js';
import { GRPC_REQUEST_MESSAGE_PLACE, GRPC_RESPONSE_MESSAGE_PLACE } from '../places.js';
import { GRPC_SCHEMA_ID_PREFIX } from '../../../../utils/grpc-reference-map.js';
import { addRow } from './context.js';

const SECTIONS: Record<string, { place: string; deepLinkSuffix: string }> = {
  'grpc-request': { place: GRPC_REQUEST_MESSAGE_PLACE, deepLinkSuffix: 'request' },
  'grpc-response': { place: GRPC_RESPONSE_MESSAGE_PLACE, deepLinkSuffix: 'response' },
};

export const grpcMessageExtractor: Extractor = {
  matches: (node) => !!node.variant && node.variant in SECTIONS,
  extract(node, ctx) {
    const section = node.variant ? SECTIONS[node.variant] : undefined;
    const fullName =
      node.schemaId && ctx.schemaStore?.[node.schemaId]
        ? node.schemaId.slice(GRPC_SCHEMA_ID_PREFIX.length)
        : undefined;
    if (!section || !fullName) return;
    addRow(
      ctx,
      makeParam({
        name: fullName,
        place: section.place,
        type: 'message',
        deepLink: ctx.slug ? makeDeepLink(ctx.slug, section.deepLinkSuffix) : undefined,
      }),
    );
  },
};
