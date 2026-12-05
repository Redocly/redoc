import { describe, expect, it } from 'vitest';

import type { OpenAPIDefinition } from '../../../types/openapi.js';

import { processOpenApiDocument } from '../index.js';
import { normalizeOptions } from '../../../options/normalizeOptions.js';
import { markdocParser } from '../../../components/markdoc/markdocParser.js';
import { CONTENT_MEDIA_TYPE_KEY } from '../../../types/schema.js';

const options = {
  ...normalizeOptions({ specType: 'openapi', downloadUrls: [], metadata: {} }),
  markdownParser: markdocParser,
};

describe('openapi adapter response header media type', () => {
  it('keeps the media type of headers described by `content` only', async () => {
    const document = {
      openapi: '3.1.0',
      info: { title: 'T', version: '1' },
      paths: {
        '/orders': {
          get: {
            responses: {
              '200': {
                description: 'ok',
                headers: {
                  'X-Filter': { content: { 'application/json': { schema: { type: 'object' } } } },
                  'X-Count': { schema: { type: 'integer' } },
                },
              },
            },
          },
        },
      },
    } as unknown as OpenAPIDefinition;

    const { store } = await processOpenApiDocument({
      type: 'openapi',
      document,
      basePath: '/api',
      options,
    });

    const headers = Object.values(store.schemaStore)
      .map((entry) => (entry.data as { properties?: Record<string, object> }).properties)
      .find((properties) => properties && 'X-Filter' in properties);

    expect(headers?.['X-Filter']).toHaveProperty([CONTENT_MEDIA_TYPE_KEY], 'application/json');
    expect(headers?.['X-Count']).not.toHaveProperty([CONTENT_MEDIA_TYPE_KEY]);
  });
});
