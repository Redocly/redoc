import type { ServerData } from '../../types/common.js';
import type { ApiDocAdapterProps, ApiItem, ApiStore } from '../../types/store.js';
import type { ProtoDefinition } from '../../types/proto.js';

import { registerSecurityScheme } from '../helpers.js';
import { securitySchemeEntry } from '../openapi/store.js';
import { securityRequirements } from '../openapi/utils/security.js';
import { registerCallSchemas, showsConnect } from './connect.js';
import { buildGrpcItems } from './items.js';
import { populateGrpcStore } from './store.js';

export function processGrpcDocument({
  document,
  options,
  basePath,
  processContent = true,
}: ApiDocAdapterProps & { document: ProtoDefinition; processContent?: boolean }): {
  items: ApiItem[];
  store: ApiStore;
} {
  const servers = options.servers?.map(withGrpcScheme);
  const schemes = Object.entries(options.securitySchemes ?? {}).filter(
    ([, scheme]) => scheme?.type,
  );
  const security = securityRequirements(options.security) ?? schemes.map(([id]) => ({ [id]: [] }));
  const store: ApiStore = processContent
    ? populateGrpcStore(document, { servers, jsonNames: showsConnect(options) })
    : { schemaStore: {}, exampleStore: {}, securitySchemeStore: {} };
  if (processContent) {
    for (const [id, scheme] of schemes) {
      registerSecurityScheme(
        store.securitySchemeStore,
        securitySchemeEntry(id, scheme, {}, options),
      );
    }
    if (showsConnect(options) || options.headers) registerCallSchemas(store);
  }
  const items = buildGrpcItems({
    definition: document,
    options: { ...options, servers, security },
    basePath,
    processContent,
    store,
  });
  return { items, store };
}

/** A bare `host:port` gets `grpc://`: the panels resolve a URL without a scheme against the page. */
function withGrpcScheme(server: ServerData): ServerData {
  return /^(grpc|http)s?:\/\//.test(server.url)
    ? server
    : { ...server, url: `grpc://${server.url}` };
}
