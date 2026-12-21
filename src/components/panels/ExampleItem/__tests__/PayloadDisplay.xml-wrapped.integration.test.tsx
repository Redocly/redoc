import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import '@testing-library/jest-dom/vitest';

import type { CodeSamplePanelItem, ResponseExamplesPanelItem } from '../../../../types/content.js';
import type { OpenAPIDefinition } from '../../../../types/openapi.js';

import { globalStoreAtom } from '../../../../jotai/store.js';
import { activeMediaTypeAtom, languageAtom } from '../../../../jotai/app.js';
import { normalizeOptions } from '../../../../options/normalizeOptions.js';
import { markdocParser } from '../../../markdoc/markdocParser.js';
import { processOpenApiDocument } from '../../../../adapters/openapi/index.js';
import { collectAllItems, findPanelChild } from '../../../../adapters/__tests__/utils.js';
import { ItemIdContext } from '../../../../hooks/useDeepLinkSection.js';
import { CodeSampleItem } from '../CodeSampleItem.js';
import { ResponseExampleItem } from '../ResponseExampleItem.js';
import { PAYLOAD_LANGUAGE_TAB } from '../useCodeSampleLanguages.js';

const options = normalizeOptions({
  specType: 'openapi',
  downloadUrls: [],
  metadata: {},
  basePath: '',
  markdownParser: markdocParser,
  codeSamples: { languages: [{ lang: 'Payload' }, { lang: 'curl' }] },
});

const order = { name: 'n', records: [{ id: 1 }, { id: 2 }] };

function orderDocument(
  exampleAt: 'schema' | 'schema examples' | 'media type',
  recordsXml: Record<string, unknown> = { wrapped: true },
  openapi = exampleAt === 'schema examples' ? '3.1.0' : '3.0.3',
): OpenAPIDefinition {
  const media = {
    schema: { $ref: '#/components/schemas/Order' },
    ...(exampleAt === 'media type' && { example: order }),
  };
  return {
    openapi,
    info: { title: 'Orders', version: '1.0.0' },
    paths: {
      '/orders': {
        post: {
          requestBody: { content: { 'application/json': media, 'application/xml': media } },
          responses: {
            '200': { description: 'OK', content: { 'application/xml': media } },
          },
        },
      },
    },
    components: {
      schemas: {
        Order: {
          type: 'object',
          ...(exampleAt === 'schema' && { example: order }),
          ...(exampleAt === 'schema examples' && { examples: [order] }),
          properties: {
            name: { type: 'string' },
            records: {
              type: 'array',
              xml: recordsXml,
              items: { $ref: '#/components/schemas/Record' },
            },
          },
        },
        Record: { type: 'object', properties: { id: { type: 'integer' } } },
      },
    },
  };
}

const tags = {
  type: 'array',
  xml: { wrapped: true },
  items: { type: 'string', xml: { name: 'tag' } },
};

/** An order with no example of its own, whose nested schemas each hold one. */
const nestedExamplesDocument: OpenAPIDefinition = {
  openapi: '3.1.0',
  info: { title: 'Orders', version: '1.0.0' },
  paths: {
    '/orders': {
      post: {
        requestBody: {
          content: { 'application/xml': { schema: { $ref: '#/components/schemas/Order' } } },
        },
        responses: {
          '200': {
            description: 'OK',
            content: { 'application/xml': { schema: { $ref: '#/components/schemas/Order' } } },
          },
        },
      },
    },
  },
  components: {
    schemas: {
      Order: {
        type: 'object',
        properties: {
          owner: {
            type: 'object',
            properties: { tags },
            example: { tags: ['owner-a', 'owner-b'] },
          },
          lines: {
            type: 'array',
            xml: { wrapped: true },
            items: { $ref: '#/components/schemas/Line' },
          },
        },
      },
      Line: {
        type: 'object',
        properties: { sku: { type: 'string' }, tags },
        example: { sku: 'A-1', tags: ['line-a', 'line-b'] },
      },
    },
  },
};

async function renderXmlPayloads(doc: OpenAPIDefinition, language = PAYLOAD_LANGUAGE_TAB.key) {
  const result = await processOpenApiDocument({
    type: 'openapi',
    document: doc,
    basePath: '/',
    options,
  });
  const items = collectAllItems(result.items);
  const jotaiStore = createStore();
  jotaiStore.set(globalStoreAtom, { items, store: result.store, options });
  jotaiStore.set(activeMediaTypeAtom, 'application/xml');
  jotaiStore.set(languageAtom, language);
  render(
    <Provider store={jotaiStore}>
      <ItemIdContext.Provider value="post-orders">
        <div data-testid="request">
          <CodeSampleItem node={{ ...findPanelChild<CodeSamplePanelItem>(items, 'code-sample') }} />
        </div>
        <div data-testid="response">
          <ResponseExampleItem
            node={findPanelChild<ResponseExamplesPanelItem>(items, 'response')}
          />
        </div>
      </ItemIdContext.Provider>
    </Provider>,
  );
  return {
    request: screen.getByTestId('request').textContent ?? '',
    response: screen.getByTestId('response').textContent ?? '',
  };
}

const WRAPPED_RECORDS =
  /<records>\s*<Record>\s*<id>1<\/id>\s*<\/Record>\s*<Record>\s*<id>2<\/id>\s*<\/Record>\s*<\/records>/;

describe('XML examples of a wrapped array', () => {
  for (const exampleAt of ['schema', 'schema examples', 'media type'] as const) {
    it(`wrap the items of a ${exampleAt} example in the request and the response payload`, async () => {
      const { request, response } = await renderXmlPayloads(orderDocument(exampleAt));

      expect(request).toMatch(WRAPPED_RECORDS);
      expect(response).toMatch(WRAPPED_RECORDS);
    });
  }

  it.each([PAYLOAD_LANGUAGE_TAB.key, 'curl'])(
    'wrap the items in the examples of a property and of a referenced component (%s)',
    async (language) => {
      const { request } = await renderXmlPayloads(nestedExamplesDocument, language);

      expect(request).toMatch(
        /<owner>\s*<tags>\s*<tag>owner-a<\/tag>\s*<tag>owner-b<\/tag>\s*<\/tags>\s*<\/owner>/,
      );
      expect(request).toMatch(
        /<lines>\s*<Line>\s*<sku>A-1<\/sku>\s*<tags>\s*<tag>line-a<\/tag>\s*<tag>line-b<\/tag>\s*<\/tags>\s*<\/Line>\s*<\/lines>/,
      );
    },
  );

  it('wrap the items of an array with nodeType element in an OpenAPI 3.2 example', async () => {
    const { request, response } = await renderXmlPayloads(
      orderDocument('media type', { nodeType: 'element' }, '3.2.0'),
    );

    expect(request).toMatch(WRAPPED_RECORDS);
    expect(response).toMatch(WRAPPED_RECORDS);
  });

  it('show an XML example written as a string as it is', async () => {
    const written = '<Order><records><Record><id>7</id></Record></records></Order>';
    const media = { schema: { $ref: '#/components/schemas/Order' }, example: written };
    const doc = {
      ...orderDocument('media type'),
      paths: {
        '/orders': {
          post: {
            requestBody: { content: { 'application/xml': media } },
            responses: { '200': { description: 'OK', content: { 'application/xml': media } } },
          },
        },
      },
    };

    const { request, response } = await renderXmlPayloads(doc);

    expect(request).toContain(written);
    expect(response).toContain(written);
  });
});
