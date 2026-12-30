import { fireEvent, render, screen } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import '@testing-library/jest-dom/vitest';

import type { ContentNode, ItemContentNode } from '../../../../types/content.js';
import type { OpenAPIDefinition } from '../../../../types/openapi.js';

import { buildItems } from '../../../../adapters/build.js';
import { MarkdownAdapterProvider } from '../../../../contexts/markdownAdapter.js';
import { ItemIdContext } from '../../../../hooks/useDeepLinkSection.js';
import { globalStoreAtom } from '../../../../jotai/store.js';
import { normalizeOptions } from '../../../../options/normalizeOptions.js';
import { createMarkdocAdapter } from '../../../markdoc/markdocAdapter.js';
import { markdocParser } from '../../../markdoc/markdocParser.js';
import { ItemContentRenderer } from '../../ItemContentRenderer.js';

const options = { specType: 'openapi' as const, downloadUrls: [], metadata: {} };

const json = (schema: unknown) => ({ content: { 'application/json': { schema } } });
const filter = { type: 'object', properties: { level: { type: 'string' } } };

const definition = {
  openapi: '3.1.0',
  info: { title: 'Uploads', version: '1.0.0' },
  paths: {
    '/upload': {
      post: {
        operationId: 'upload',
        parameters: [
          { name: 'X-Filter', in: 'header', ...json(filter) },
          { name: 'X-Either', in: 'header', ...json({ oneOf: [filter, { type: 'string' }] }) },
          { name: 'limit', in: 'query', schema: { type: 'integer' } },
        ],
        requestBody: {
          content: {
            'multipart/form-data': {
              schema: { type: 'object', properties: { file: { type: 'string' } } },
              encoding: { file: { headers: { 'X-Meta': json(filter) } } },
            },
          },
        },
        responses: {
          '200': {
            description: 'OK',
            headers: { 'X-Rate': json(filter), 'X-Plain': { schema: { type: 'string' } } },
          },
          '404': { description: 'Missing', headers: { 'X-Plain': { schema: { type: 'string' } } } },
        },
        callbacks: {
          done: {
            '{$request.body#/url}': {
              post: {
                parameters: [
                  {
                    name: 'X-Signature',
                    in: 'header',
                    content: { 'text/plain': { schema: { type: 'string' } } },
                  },
                ],
                responses: { '200': { description: 'OK' } },
              },
            },
          },
        },
      },
    },
  },
} as unknown as OpenAPIDefinition;

function sections(nodes: ContentNode[] = []): ItemContentNode[] {
  return nodes.flatMap((node) => {
    const nested = [
      ...('children' in node ? sections(node.children) : []),
      ...('callback' in node ? sections(node.callback?.contentChildren) : []),
    ];
    return 'variant' in node && node.variant !== 'callback' ? [node, ...nested] : nested;
  });
}

let container: HTMLElement;
let nodes: ItemContentNode[];

function row(name: string): HTMLElement {
  const found = [...container.querySelectorAll<HTMLElement>('.schema-property-item')].find(
    (element) => element.querySelector('.schema-name')?.textContent === name,
  );
  if (!found) throw new Error(`No row for ${name}`);
  return found;
}

describe('media type of parameters and headers that declare content', () => {
  beforeEach(async () => {
    const { items, store } = await buildItems({
      type: 'openapi',
      document: definition,
      basePath: '/',
      options,
      markdownParser: markdocParser,
    });
    const operation = items
      .flatMap((item) => [item, ...(item.items ?? [])])
      .find((item) => item.link?.toLowerCase().endsWith('upload'));
    nodes = sections(operation?.content?.children);

    const jotaiStore = createStore();
    jotaiStore.set(globalStoreAtom, {
      items,
      store,
      options: { ...normalizeOptions(options), markdownParser: markdocParser },
    });
    container = render(
      <MemoryRouter>
        <JotaiProvider store={jotaiStore}>
          <MarkdownAdapterProvider value={createMarkdocAdapter()}>
            <ItemIdContext.Provider value="/upload">
              {nodes.map((node, index) => (
                <ItemContentRenderer key={index} node={node} />
              ))}
            </ItemIdContext.Provider>
          </MarkdownAdapterProvider>
        </JotaiProvider>
      </MemoryRouter>,
    ).container;
    fireEvent.click(screen.getByRole('button', { name: 'Show header' }));
  });

  it.each([
    ['a parameter', 'X-Filter', 'application/json'],
    ['a parameter with oneOf', 'X-Either', 'application/json'],
    ['a response header', 'X-Rate', 'application/json'],
    ['a part header', 'X-Meta', 'application/json'],
    ['a callback parameter', 'X-Signature', 'text/plain'],
  ])('shows the media type of %s', (_, name, mediaType) => {
    expect(row(name)).toHaveTextContent(`Content type:${mediaType}`);
  });

  it.each(['limit', 'X-Plain'])('shows no content type for %s, which has none', (name) => {
    expect(row(name)).not.toHaveTextContent('Content type');
  });

  it('stores nothing for responses whose headers declare no content', () => {
    const responses = nodes.find((node) => node.variant === 'responses')?.responses ?? [];

    expect(responses[0].headerEncoding).toEqual({ 'X-Rate': { contentType: 'application/json' } });
    expect(responses[1]).not.toHaveProperty('headerEncoding');
  });
});
