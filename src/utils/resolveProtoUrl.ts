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
        const response = await fetchDefinition(
          path === entry ? entryUrl : new URL(path, directory).href,
        );
        return response.ok ? response.text() : undefined;
      },
    });
    return { document: definition, type: apiSpecType.GRPC };
  } catch (error) {
    throw new DefinitionLoadError('parse', errorMessage(error));
  }
}
