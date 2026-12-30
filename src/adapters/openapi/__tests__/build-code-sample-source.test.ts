import { describe, it, expect } from 'vitest';

import type { OperationInfo } from '../../../types/openapi.js';

import { buildCodeSampleSource } from '../build-code-sample-source.js';
import { createOpenApiStoreContext } from '../resolver.js';

const spec: Record<string, unknown> = {
  openapi: '3.1.0',
  info: { title: 'Test', version: '1.0' },
};

function makeOperation(overrides: Partial<OperationInfo> = {}): OperationInfo {
  return {
    pointer: '/paths/~1test/get',
    pathName: '/test',
    httpVerb: 'get',
    summary: 'Test operation',
    tags: ['Test'],
    isWebhook: false,
    isAdditionalOperation: false,
    ...overrides,
  };
}

describe('buildCodeSampleSource', () => {
  describe('servers', () => {
    it('prefers operation-level servers over document servers', () => {
      const storeCtx = createOpenApiStoreContext({
        ...spec,
        servers: [{ url: 'https://doc.example.com' }],
      });
      const operationInfo = makeOperation({
        servers: [{ url: 'https://op.example.com' }],
      });

      const source = buildCodeSampleSource(operationInfo, storeCtx);

      expect(source.servers).toEqual([{ url: 'https://op.example.com', name: undefined }]);
    });

    it('falls back to a single root server when there are none at all', () => {
      const storeCtx = createOpenApiStoreContext(spec);
      const operationInfo = makeOperation();

      const source = buildCodeSampleSource(operationInfo, storeCtx);

      expect(source.servers).toEqual([{ url: '/' }]);
    });
  });

  describe('parameters', () => {
    it('buckets parameters by location and resolves example precedence', () => {
      const storeCtx = createOpenApiStoreContext(spec);
      const operationInfo = makeOperation({
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', example: 'from-schema' },
          },
          { name: 'x-trace', in: 'header', schema: { type: 'string' } },
        ],
      });

      const source = buildCodeSampleSource(operationInfo, storeCtx);

      expect(source.parameters.path).toHaveLength(1);
      expect(source.parameters.path[0]).toMatchObject({
        name: 'id',
        in: 'path',
        example: 'from-schema',
      });
      expect(source.parameters.header).toHaveLength(1);
      expect(source.parameters.query).toEqual([]);
    });

    it('accepts a boolean parameter schema', () => {
      const storeCtx = createOpenApiStoreContext(spec);
      const operationInfo = makeOperation({
        parameters: [{ name: 'q', in: 'query', schema: true }],
      });

      const source = buildCodeSampleSource(operationInfo, storeCtx);

      expect(source.parameters.query[0]).toMatchObject({ name: 'q', example: undefined });
    });

    it('takes a named example from the media type of a content parameter', () => {
      const storeCtx = createOpenApiStoreContext({
        ...spec,
        components: { examples: { Open: { value: { status: 'open' } } } },
      });
      const operationInfo = makeOperation({
        parameters: [
          {
            name: 'filter',
            in: 'query',
            content: {
              'application/json': {
                schema: { type: 'object' },
                examples: { open: { $ref: '#/components/examples/Open' } },
              },
            },
          },
        ],
      });

      const source = buildCodeSampleSource(operationInfo, storeCtx);

      expect(source.parameters.query[0]?.example).toEqual({ status: 'open' });
    });

    it('links a parameter to the component example whose serialized text it reads', () => {
      const storeCtx = createOpenApiStoreContext({
        ...spec,
        components: { examples: { Ids: { serializedValue: 'ids=1&ids=2' } } },
      });
      const operationInfo = makeOperation({
        parameters: [
          {
            name: 'ids',
            in: 'query',
            schema: { type: 'array' },
            examples: { some: { $ref: '#/components/examples/Ids' } },
          },
        ],
      });

      const [entry] = buildCodeSampleSource(operationInfo, storeCtx).parameters.query;

      expect(entry.example).toEqual(['1', '2']);
      expect(storeCtx.componentExampleOf.get(entry)).toBe('components/examples/Ids');
    });

    it('prefers the media type example of a content parameter over its schema example', () => {
      const storeCtx = createOpenApiStoreContext(spec);
      const operationInfo = makeOperation({
        parameters: [
          {
            name: 'filter',
            in: 'query',
            content: {
              'application/json': {
                schema: { type: 'object', example: { status: 'closed' } },
                example: { status: 'open' },
              },
            },
          },
        ],
      });

      const source = buildCodeSampleSource(operationInfo, storeCtx);

      expect(source.parameters.query[0]?.example).toEqual({ status: 'open' });
    });
  });

  describe('security', () => {
    it('resolves scheme details from the security scheme store and gives each scheme its own scopes', () => {
      const storeCtx = createOpenApiStoreContext(spec);
      storeCtx.securitySchemeStore.oauth2 = {
        id: 'oauth2',
        type: 'oauth2',
        flows: { clientCredentials: { tokenUrl: 'https://auth.example.com/token', scopes: {} } },
      };
      const operationInfo = makeOperation({
        security: [{ oauth2: ['read', 'write'], apiKey: [] }],
      });
      storeCtx.securitySchemeStore.apiKey = {
        id: 'apiKey',
        type: 'apiKey',
        in: 'header',
        paramName: 'X-Key',
      };

      const source = buildCodeSampleSource(operationInfo, storeCtx);

      expect(source.security).toHaveLength(1);
      expect(source.security[0]).not.toHaveProperty('scopes');
      expect(source.security[0]?.schemes).toEqual([
        expect.objectContaining({ id: 'oauth2', type: 'oauth2', scopes: ['read', 'write'] }),
        expect.objectContaining({ id: 'apiKey', type: 'apiKey', scopes: [] }),
      ]);
    });

    it('omits a security requirement whose scheme is not in the store', () => {
      const storeCtx = createOpenApiStoreContext(spec);
      const operationInfo = makeOperation({
        security: [{ missingScheme: [] }],
      });

      const source = buildCodeSampleSource(operationInfo, storeCtx);

      expect(source.security).toEqual([]);
    });
  });

  describe('request body', () => {
    it('registers a schema and example per media type, sharing pointer-derived ids', () => {
      const storeCtx = createOpenApiStoreContext(spec);
      const operationInfo = makeOperation({
        requestBody: {
          content: {
            'application/json': {
              schema: { type: 'object' },
              example: { name: 'Bare' },
            },
          },
        },
      });

      const source = buildCodeSampleSource(operationInfo, storeCtx);

      const base = 'paths/~1test/get/requestBody/content/application~1json';
      expect(source.requestBody?.['application/json']?.schemaId).toBeDefined();
      expect(source.requestBody?.['application/json']?.exampleIds).toEqual([`${base}/example`]);
      expect(storeCtx.exampleStore[`${base}/example`]?.value).toEqual({ name: 'Bare' });
    });

    it('carries the form encoding of a media type with its part header samples', () => {
      const storeCtx = createOpenApiStoreContext(spec);
      const operationInfo = makeOperation({
        requestBody: {
          content: {
            'multipart/form-data': {
              schema: { type: 'object' },
              encoding: {
                to: { style: 'form', explode: true },
                file: { contentType: 'image/png', headers: { 'X-Custom': { schema: {} } } },
              },
            },
            'application/json': {
              schema: { type: 'object' },
              encoding: { to: { style: 'form' } },
            },
          },
        },
      });

      const source = buildCodeSampleSource(operationInfo, storeCtx);

      expect(source.requestBody?.['multipart/form-data']?.encoding).toEqual({
        to: { style: 'form', explode: true },
        file: { contentType: 'image/png', headers: { 'X-Custom': 'string' } },
      });
      expect(source.requestBody?.['application/json']?.encoding).toBeUndefined();
    });

    it('carries the positional encodings of multipart media types', () => {
      const storeCtx = createOpenApiStoreContext(spec);
      const operationInfo = makeOperation({
        requestBody: {
          content: {
            'multipart/mixed': {
              schema: { type: 'array', prefixItems: [{ type: 'object' }, {}] },
              prefixEncoding: [{}, { contentType: 'image/*' }],
            },
            'multipart/form-data': {
              schema: { type: 'array', items: {} },
              itemEncoding: {
                headers: { 'Content-Disposition': { example: 'form-data; name="file"' } },
              },
            },
            'application/json': { schema: { type: 'array' }, itemEncoding: { contentType: 'x/y' } },
          },
        },
      });

      const source = buildCodeSampleSource(operationInfo, storeCtx);

      expect(source.requestBody?.['multipart/mixed']).toMatchObject({
        prefixEncoding: [{}, { contentType: 'image/*' }],
      });
      expect(source.requestBody?.['multipart/form-data']).toMatchObject({
        itemEncoding: { partName: 'file' },
      });
      expect(source.requestBody?.['application/json']).not.toHaveProperty('itemEncoding');
    });

    it('omits requestBody entirely when the operation has none', () => {
      const storeCtx = createOpenApiStoreContext(spec);
      const operationInfo = makeOperation();

      const source = buildCodeSampleSource(operationInfo, storeCtx);

      expect(source.requestBody).toBeUndefined();
    });
  });

  describe('ignoreNamedSchemas and $ref siblings', () => {
    const doc: Record<string, unknown> = {
      ...spec,
      components: {
        schemas: {
          Hidden: { type: 'object', properties: { secret: { type: 'string' } } },
        },
        parameters: {
          Limit: { name: 'limit', in: 'query', schema: { type: 'integer' }, example: 1 },
        },
      },
    };

    it('uses the example written next to a parameter $ref', () => {
      const storeCtx = createOpenApiStoreContext(doc);
      const operationInfo = makeOperation({
        parameters: [{ $ref: '#/components/parameters/Limit', example: 7 }],
      });

      const source = buildCodeSampleSource(operationInfo, storeCtx);

      expect(source.parameters.query[0]).toMatchObject({ name: 'limit', example: 7 });
    });

    it('replaces a hidden schema nested in the request body with its placeholder', () => {
      const storeCtx = createOpenApiStoreContext(doc, new Set(['Hidden']));
      const operationInfo = makeOperation({
        httpVerb: 'post',
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { nested: { $ref: '#/components/schemas/Hidden' } },
              },
            },
          },
        },
      });

      const source = buildCodeSampleSource(operationInfo, storeCtx);
      const schemaId = source.requestBody?.['application/json']?.schemaId ?? '';

      expect(storeCtx.schemaStore[schemaId]?.data).toEqual({
        type: 'object',
        properties: { nested: { type: 'object', title: 'Hidden' } },
      });
    });
  });
});
