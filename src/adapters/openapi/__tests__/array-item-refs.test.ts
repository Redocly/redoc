import { expect, it } from 'vitest';

import type { OpenAPIDefinition } from '../../../types/openapi.js';

import { markdocParser } from '../../../components/markdoc/markdocParser.js';
import { normalizeOptions } from '../../../options/normalizeOptions.js';
import { processOpenApiDocument } from '../index.js';

it('shows parameters that are references to items of other parameter lists', async () => {
  const limit = { name: 'limit', in: 'query', schema: { type: 'integer' } };
  const trace = { name: 'X-Trace', in: 'header', schema: { type: 'string' } };
  const responses = { '200': { description: 'OK' } };
  const document = {
    openapi: '3.1.0',
    info: { title: 'Cafe', version: '1.0.0' },
    paths: {
      '/orders': { parameters: [trace], get: { parameters: [limit], responses } },
      '/items': {
        get: {
          parameters: [
            { $ref: '#/paths/~1orders/get/parameters/0' },
            { $ref: '#/paths/~1orders/parameters/0' },
          ],
          responses,
        },
      },
    },
  } as unknown as OpenAPIDefinition;

  const { items } = await processOpenApiDocument({
    type: 'openapi',
    document,
    basePath: '/api',
    options: {
      ...normalizeOptions({ specType: 'openapi', downloadUrls: [], metadata: {} }),
      markdownParser: markdocParser,
    },
  });

  expect(parameterNames(items, '/paths/~1items/get/parameters')).toEqual(['limit', 'X-Trace']);
});

function parameterNames(node: unknown, pointer: string): string[] {
  if (!node || typeof node !== 'object') return [];
  if ('pointer' in node && node.pointer === pointer && 'parameters' in node) {
    return (node.parameters as { name: string }[]).map(({ name }) => name);
  }
  return Object.values(node).flatMap((child) => parameterNames(child, pointer));
}
