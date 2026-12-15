import type { ServerData } from '../../types/common.js';
import type { ApiDocAdapterProps, ApiItem, ApiStore } from '../../types/store.js';
import type { ProtoDefinition } from '../../types/proto.js';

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
  const store = processContent
    ? populateGrpcStore(document, servers)
    : { schemaStore: {}, exampleStore: {}, securitySchemeStore: {} };
  const items = buildGrpcItems({
    definition: document,
    options: { ...options, servers },
    basePath,
    processContent,
  });
  return { items, store };
}

/** A bare `host:port` gets `grpc://`: the panels resolve a URL without a scheme against the page. */
function withGrpcScheme(server: ServerData): ServerData {
  return /^grpcs?:\/\//.test(server.url) ? server : { ...server, url: `grpc://${server.url}` };
}
