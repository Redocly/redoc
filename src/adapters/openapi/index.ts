import type { ApiDocAdapterProps, ApiItem, ApiStore } from '../../types/store.js';
import type { OpenAPIDefinition } from '../../types/openapi.js';
import type { ApiDocsOptions } from '../../types/options.js';
import type { ServerData } from '../../types/common.js';

import { toRecord } from '../helpers.js';
import { createOpenApiStoreContext } from './resolver.js';
import { populateOpenApiStore } from './store.js';
import { createBuildContext } from './build/context.js';
import { buildOverviewItems } from './items/overview/item.js';
import { addTagItems } from './group/item.js';
import { openApiContext } from './buildContext.js';
import { toSidebarLogo } from '../../utils/logo.js';
import { resolveDocumentServers } from './utils/servers.js';
import { rbacFrom } from '../rbac.js';

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Global servers (document-level) that seed the environment store on the
 * client. Descriptions already parsed to markdown AST are dropped, like everywhere
 * else server display names are derived.
 */
function buildGlobalServers(document: OpenAPIDefinition): ServerData[] {
  return resolveDocumentServers(document).map((s) => {
    const server: ServerData = Object.assign({ url: s.url }, rbacFrom(s));
    if (s.name) server.name = s.name;
    if (typeof s.description === 'string' && s.description) server.description = s.description;
    if (s.variables && Object.keys(s.variables).length > 0) server.variables = s.variables;
    return server;
  });
}

type StoreServersAndInfo = Pick<ApiStore, 'servers'>;

/** The document-level store fields; absent when the document has none. */
export function buildStoreServersAndInfo(document: OpenAPIDefinition): StoreServersAndInfo {
  const servers = buildGlobalServers(document);
  return {
    ...(servers.length > 0 && { servers }),
  };
}

export async function processOpenApiDocument({
  document,
  basePath = '/',
  options,
  processContent = true,
}: ApiDocAdapterProps & {
  document: OpenAPIDefinition;
  options: ApiDocsOptions;
  processContent?: boolean;
}): Promise<{ items: ApiItem[]; store: ApiStore; componentExampleOf: WeakMap<object, string> }> {
  const storeCtx = createOpenApiStoreContext(toRecord(document), options.ignoreNamedSchemas);

  if (processContent) {
    populateOpenApiStore(document, storeCtx, options);
    await yieldToMainThread();
  }

  const context = createBuildContext({
    document,
    options,
    basePath,
    storeCtx,
    processContent,
  });

  const logo = toSidebarLogo(document.info?.['x-logo'], document.info?.contact?.url);

  return openApiContext.run(context, () => ({
    items: buildOpenApiItems(),
    store: {
      schemaStore: storeCtx.schemaStore,
      exampleStore: storeCtx.exampleStore,
      securitySchemeStore: storeCtx.securitySchemeStore,
      mcp: storeCtx.document['x-mcp'] as ApiStore['mcp'],
      specVersion: document.openapi,
      ...buildStoreServersAndInfo(document),
      ...(logo && { logo }),
    },
    componentExampleOf: storeCtx.componentExampleOf,
  }));
}

function buildOpenApiItems(): ApiItem[] {
  const context = openApiContext.get();
  const result: ApiItem[] = [...buildOverviewItems(context.document)];
  addTagItems(context.document, result);
  return result;
}
