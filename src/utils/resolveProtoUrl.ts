import type { ResolvedSpec } from './resolveSpec.js';

import { DefinitionLoadError, errorMessage } from './definitionLoadError.js';
import { definitionRequestUrl, fetchDefinition } from './definitionRequest.js';
import { apiSpecType } from '../types/common.js';

/** Imports resolve against the directory of the entry file; nothing above it is fetched. */
export async function resolveProtoUrl(url: string): Promise<ResolvedSpec> {
  const { parseProto } = await import('../services/proto/index.js');
  const entryUrl = definitionRequestUrl(url);
  const directory = new URL('.', entryUrl);
  const entry = new URL(entryUrl).pathname.slice(directory.pathname.length);
  try {
    const definition = await parseProto({
      entry,
      read: async (path) => {
        const url = path === entry ? entryUrl : new URL(path, directory).href;
        // `new URL` decodes `%2e%2e` and reads `https:/host` as another origin.
        if (path !== entry && !url.startsWith(directory.href)) return undefined;
        const response = await fetchProto(url);
        if (response.ok) return response.text();
        if (path === entry) {
          throw new DefinitionLoadError(
            'fetch',
            `Request failed with status ${response.status}`,
            response.status,
          );
        }
        return undefined;
      },
    });
    return { document: definition, type: apiSpecType.GRPC };
  } catch (error) {
    if (error instanceof DefinitionLoadError) throw error;
    throw new DefinitionLoadError('parse', errorMessage(error));
  }
}

async function fetchProto(url: string): Promise<Response> {
  try {
    return await fetchDefinition(url);
  } catch (error) {
    throw new DefinitionLoadError('fetch', errorMessage(error), 0);
  }
}
