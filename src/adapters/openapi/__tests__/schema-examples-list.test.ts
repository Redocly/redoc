import { describe, it, expect } from 'vitest';

import type { OpenAPIDefinition } from '../../../types/openapi.js';

import { processOpenApiDocument } from '../index.js';
import { normalizeOptions } from '../../../options/normalizeOptions.js';
import { markdocParser } from '../../../components/markdoc/markdocParser.js';

const options = {
  ...normalizeOptions({ specType: 'openapi', downloadUrls: [], metadata: {} }),
  markdownParser: markdocParser,
};

type MediaTypes = Record<string, { exampleIds?: string[] }>;
type ContentNode = {
  mediaTypeSchemas?: MediaTypes;
  responses?: { code: string; mediaTypeContent?: MediaTypes }[];
};

function findContentNode(value: unknown, variant: string): ContentNode | undefined {
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = findContentNode(entry, variant);
      if (found) return found;
    }
    return undefined;
  }
  if (!value || typeof value !== 'object') return undefined;
  if ('nodeType' in value && 'variant' in value && value.variant === variant) return value;
  return findContentNode(Object.values(value), variant);
}

async function build(
  requestMediaType: Record<string, unknown>,
  responseMediaType: Record<string, unknown> = requestMediaType,
  schemas: Record<string, unknown> = {},
) {
  const { items, store } = await processOpenApiDocument({
    type: 'openapi',
    document: {
      openapi: '3.1.0',
      info: { title: 'Schema examples', version: '1' },
      paths: {
        '/pets': {
          post: {
            operationId: 'createPet',
            requestBody: { content: { 'application/json': requestMediaType } },
            responses: {
              '200': { description: 'ok', content: { 'application/json': responseMediaType } },
            },
          },
        },
      },
      components: { schemas },
    } as unknown as OpenAPIDefinition,
    basePath: '/api',
    options,
  });
  const bodyIds = findContentNode(items, 'body')?.mediaTypeSchemas?.['application/json']
    ?.exampleIds;
  const responseIds = findContentNode(items, 'responses')?.responses?.[0]?.mediaTypeContent?.[
    'application/json'
  ]?.exampleIds;
  const valuesOf = (ids: string[] | undefined) => ids?.map((id) => store.exampleStore[id]?.value);
  return { store, bodyIds, responseIds, body: valuesOf(bodyIds), response: valuesOf(responseIds) };
}

const cat = { name: 'Tom' };
const dog = { name: 'Rex' };
const petSchema = { type: 'object', properties: { name: { type: 'string' } } };

describe('schema examples list of a media type without its own examples', () => {
  it('offers every value of the list in the request and the response', async () => {
    const { body, response } = await build({ schema: { ...petSchema, examples: [cat, dog] } });

    expect(body).toEqual([cat, dog]);
    expect(response).toEqual([cat, dog]);
  });

  it('stores the list of a referenced schema once for all media types that use it', async () => {
    const mediaType = { schema: { $ref: '#/components/schemas/Pet' } };
    const { store, bodyIds, responseIds } = await build(mediaType, mediaType, {
      Pet: { ...petSchema, examples: [cat, dog] },
    });

    expect(bodyIds).toEqual([
      'components/schemas/Pet/examples/0',
      'components/schemas/Pet/examples/1',
    ]);
    expect(responseIds).toEqual(bodyIds);
    expect(Object.keys(store.exampleStore)).toEqual(bodyIds);
  });

  it('offers each value of an item schema list as a stream of one item', async () => {
    const { body } = await build({ itemSchema: { type: 'array', examples: [[1, 2], [3]] } });

    expect(body).toEqual([[[1, 2]], [[3]]]);
  });

  it('keeps the list of a schema apart for the bodies that use it as their item schema', async () => {
    const { body, response } = await build(
      { schema: { $ref: '#/components/schemas/Pet' } },
      { itemSchema: { $ref: '#/components/schemas/Pet' } },
      { Pet: { ...petSchema, examples: [cat, dog] } },
    );

    expect(body).toEqual([cat, dog]);
    expect(response).toEqual([[cat], [dog]]);
  });

  it('keeps the examples of the media type', async () => {
    const schema = { ...petSchema, examples: [cat, dog] };
    const { body, response } = await build(
      { schema, example: { name: 'Own' } },
      { schema, examples: { named: { value: { name: 'Named' } } } },
    );

    expect(body).toEqual([{ name: 'Own' }]);
    expect(response).toEqual([{ name: 'Named' }]);
  });

  it('registers no example for a list of one value, which the generated sample shows', async () => {
    const { store, bodyIds } = await build({ schema: { ...petSchema, examples: [cat] } });

    expect(bodyIds).toBeUndefined();
    expect(store.exampleStore).toEqual({});
  });

  it('registers no example for a schema with example, which the generated sample shows', async () => {
    const { bodyIds } = await build({
      schema: { ...petSchema, example: cat, examples: [cat, dog] },
    });

    expect(bodyIds).toBeUndefined();
  });
});
