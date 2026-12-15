import { describe, expect, it } from 'vitest';

import { buildItems } from '../../../adapters/build.js';
import { markdocParser } from '../../../components/markdoc/markdocParser.js';
import { resolveSpec } from '../../../utils/resolveSpec.js';
import { initializeSearch } from '../init.js';

const SPEC = JSON.stringify({
  openapi: '3.1.0',
  info: { title: 'Customers', version: '1' },
  paths: {
    '/customers': {
      get: {
        summary: 'List customers',
        responses: {
          '200': {
            description: 'ok',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/Customer' } },
            },
          },
        },
      },
    },
    '/customers/{id}': {
      get: {
        summary: 'Get customer',
        responses: {
          '200': {
            description: 'ok',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/Customer' } },
            },
          },
        },
      },
    },
  },
  components: {
    schemas: {
      Customer: {
        type: 'object',
        properties: { address: { $ref: '#/components/schemas/Address' } },
      },
      CustomerId: { type: 'string', description: 'Customer number.' },
      Address: {
        type: 'object',
        properties: {
          postalCode: { type: 'string', description: 'Postal code of the delivery point.' },
          verified: { type: 'boolean', description: 'Checked by the carrier.' },
        },
      },
    },
  },
});

async function search(query: string, options: Record<string, unknown> = {}) {
  const { type, document } = await resolveSpec({ spec: SPEC, skipBundle: false });
  const { items, store } = await buildItems({
    type,
    document,
    basePath: '/api',
    options: { specType: type, downloadUrls: [], metadata: {}, ...options },
    markdownParser: markdocParser,
  } as never);
  const api = await initializeSearch(items, store, '/api', document);
  return api.search(query);
}

describe('search over shared schema rows', () => {
  it('finds a nested field of a shared schema on every page that shows it', async () => {
    const results = await search('postal code');
    const urls = results.map((result) => result.document.url);

    expect(urls).toHaveLength(2);
    expect(urls.every((url) => url.endsWith('path=address/postalcode'))).toBe(true);
    expect(results[0].highlight.parameters?.[0].path).toEqual(['address']);
  });

  it('leaves out a page whose schema rows hold only some of the query words', async () => {
    expect(await search('postal zebra')).toEqual([]);
  });

  it('finds a field of a shared schema by its type', async () => {
    expect(await search('boolean verified')).toHaveLength(2);
  });

  it('leaves out a schema page without fields when only its place holds the query words', async () => {
    const results = await search('custom fields', { schemaDefinitionsTagName: 'Schemas' });

    expect(results.map((result) => result.document.url)).not.toContainEqual(
      expect.stringContaining('customerid'),
    );
  });

  it('leaves out a page where a short query word is only inside a word of the field place', async () => {
    expect(await search('postal response es')).toEqual([]);
  });
});
