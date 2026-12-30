import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import '@testing-library/jest-dom/vitest';

import type {
  CodeSamplePanelItem,
  ItemContentNode,
  ResponseExamplesPanelItem,
} from '../../../../types/content.js';

import { collectAllItems } from '../../../../adapters/__tests__/utils.js';
import { buildItems } from '../../../../adapters/build.js';
import { MarkdownAdapterProvider } from '../../../../contexts/markdownAdapter.js';
import { CallbackScopeContext, ItemIdContext } from '../../../../hooks/useDeepLinkSection.js';
import { globalStoreAtom } from '../../../../jotai/store.js';
import { normalizeOptions } from '../../../../options/normalizeOptions.js';
import { BodySection } from '../../../ItemContent/sections/BodySection.js';
import { ResponsesSection } from '../../../ItemContent/sections/ResponsesSection.js';
import { createMarkdocAdapter } from '../../../markdoc/markdocAdapter.js';
import { markdocParser } from '../../../markdoc/markdocParser.js';
import { CodeSampleItem } from '../CodeSampleItem.js';
import { ResponseExampleItem } from '../ResponseExampleItem.js';

const options = { specType: 'openapi' as const, downloadUrls: [], metadata: {} };

const nestedBody = {
  content: {
    'multipart/mixed': {
      schema: {
        type: 'array',
        prefixItems: [
          { type: 'object' },
          {
            type: 'array',
            prefixItems: [{ type: 'object' }, { type: 'string', format: 'binary' }],
          },
        ],
      },
      prefixEncoding: [
        { contentType: 'application/json' },
        {
          contentType: 'multipart/mixed',
          prefixEncoding: [
            {
              contentType: 'application/xml',
              headers: { 'X-Manifest': { schema: { type: 'integer' } } },
            },
            { contentType: 'image/png, image/webp' },
          ],
        },
      ],
    },
  },
};

const multipartResponse = {
  description: 'The upload',
  content: {
    'multipart/form-data': {
      schema: {
        type: 'object',
        properties: { file: { type: 'string', format: 'binary' } },
      },
      encoding: {
        file: {
          contentType: 'image/png, image/webp',
          headers: { 'X-Checksum': { schema: { type: 'string' } } },
        },
      },
    },
  },
};

function findNode<T>(value: unknown, matches: (node: Record<string, unknown>) => boolean): T {
  const queue = [value];
  for (const node of queue) {
    if (typeof node !== 'object' || node === null) continue;
    if (matches(node as Record<string, unknown>)) return node as T;
    queue.push(...Object.values(node));
  }
  throw new Error('Node not found');
}

async function renderOperation({
  requestBody = nestedBody,
  callbackScope,
}: { requestBody?: Record<string, unknown>; callbackScope?: string } = {}) {
  const { items, store } = await buildItems({
    type: 'openapi',
    document: {
      openapi: '3.2.0',
      info: { title: 'Uploads', version: '1.0.0' },
      paths: {
        '/upload': {
          post: {
            operationId: 'upload',
            requestBody,
            responses: { '200': multipartResponse },
          },
        },
      },
    },
    basePath: '/',
    options,
    markdownParser: markdocParser,
  });
  const content = collectAllItems(items).find((item) => item.link?.endsWith('upload'))?.content;
  const bodyNode = findNode<ItemContentNode>(content, (node) => node.variant === 'body');
  const responsesNode = findNode<ItemContentNode>(content, (node) => Array.isArray(node.responses));
  const sampleNode = findNode<CodeSamplePanelItem>(content, (node) => node.kind === 'code-sample');
  const responseSampleNode = findNode<ResponseExamplesPanelItem>(
    content,
    (node) => node.kind === 'response',
  );

  const jotaiStore = createStore();
  jotaiStore.set(globalStoreAtom, {
    items,
    store,
    options: { ...normalizeOptions(options), markdownParser: markdocParser },
  });
  render(
    <MemoryRouter>
      <Provider store={jotaiStore}>
        <MarkdownAdapterProvider value={createMarkdocAdapter()}>
          <ItemIdContext.Provider value="/upload">
            <div data-testid="body">
              <BodySection node={bodyNode} />
            </div>
            <div data-testid="sample">
              <CodeSampleItem node={sampleNode} />
            </div>
            <div data-testid="responses">
              <CallbackScopeContext.Provider value={callbackScope}>
                <ResponsesSection node={responsesNode} />
              </CallbackScopeContext.Provider>
            </div>
            <div data-testid="response-sample">
              <ResponseExampleItem node={responseSampleNode} />
            </div>
          </ItemIdContext.Provider>
        </MarkdownAdapterProvider>
      </Provider>
    </MemoryRouter>,
  );
  return { bodyNode, sampleNode, responseSampleNode };
}

function openAll(container: HTMLElement) {
  for (let i = 0; i < 10; i += 1) {
    const closed = within(container)
      .queryAllByRole('button', { expanded: false })
      .filter((button) => /Show/.test(button.textContent ?? ''));
    if (closed.length === 0) return;
    fireEvent.click(closed[0]);
  }
}

function pick(testId: string, contentType: string) {
  fireEvent.click(within(screen.getByTestId(testId)).getByRole('button', { name: 'image/png' }));
  fireEvent.click(screen.getByRole('menuitem', { name: contentType }));
}

describe('content types and headers of nested multipart parts', () => {
  it('shows the parts nested in a multipart part under its field', async () => {
    await renderOperation();
    const body = screen.getByTestId('body');
    openAll(body);

    expect(body).toHaveTextContent(/\[0\].*application\/xml/);
    expect(body).toHaveTextContent('X-Manifest');
    expect(within(body).getByRole('button', { name: 'image/png' })).toBeVisible();
  });

  it('changes the request sample to the type picked for a nested part', async () => {
    await renderOperation();
    openAll(screen.getByTestId('body'));
    const sample = screen.getByTestId('sample');
    expect(sample).toHaveTextContent('Content-Type: image/png');

    pick('body', 'image/webp');
    expect(sample).toHaveTextContent('Content-Type: image/webp');
  });

  it('shows the content type and headers of a part two levels deep, as the sample sends them', async () => {
    const deep = structuredClone(nestedBody);
    const part = deep.content['multipart/mixed'];
    part.schema.prefixItems[1].prefixItems[0] = {
      type: 'array',
      prefixItems: [{ type: 'string', format: 'binary' }],
    } as never;
    Object.assign(part.prefixEncoding[1].prefixEncoding[0], {
      contentType: 'multipart/mixed',
      prefixEncoding: [
        { contentType: 'image/gif', headers: { 'X-Deep': { schema: { type: 'string' } } } },
      ],
    });
    await renderOperation({ requestBody: deep });
    openAll(screen.getByTestId('body'));

    expect(screen.getByTestId('body')).toHaveTextContent(
      /\[0\]string, \(binary\)Content type:image\/gif/,
    );
    expect(screen.getByTestId('body')).toHaveTextContent('X-Deep');
    expect(screen.getByTestId('sample')).toHaveTextContent('image/gif');
  });

  it('shows the headers of a named part three levels deep', async () => {
    const header = (name: string) => ({ [name]: { schema: { type: 'string', example: name } } });
    const object = (properties: Record<string, unknown>) => ({ type: 'object', properties });
    await renderOperation({
      requestBody: {
        content: {
          'multipart/form-data': {
            schema: object({ a: object({ b: object({ c: { type: 'string' } }) }) }),
            encoding: {
              a: {
                contentType: 'multipart/form-data',
                headers: header('X-A'),
                encoding: {
                  b: {
                    contentType: 'multipart/form-data',
                    headers: header('X-B'),
                    encoding: { c: { contentType: 'text/plain', headers: header('X-C') } },
                  },
                },
              },
            },
          },
        },
      },
    });
    openAll(screen.getByTestId('body'));

    expect(screen.getByTestId('body')).toHaveTextContent('X-C');
  });
});

describe('content types and headers of multipart response bodies', () => {
  it('shows the content types and headers of the response fields', async () => {
    await renderOperation();
    const responses = screen.getByTestId('responses');
    openAll(responses);

    expect(within(responses).getByRole('button', { name: 'image/png' })).toBeVisible();
    expect(responses).toHaveTextContent('X-Checksum');
  });

  it('changes the response sample to the picked type, apart from the request', async () => {
    await renderOperation();
    const responseSample = screen.getByTestId('response-sample');
    expect(responseSample).toHaveTextContent('image/png');

    pick('responses', 'image/webp');
    expect(responseSample).toHaveTextContent('image/webp');
    expect(within(screen.getByTestId('body')).queryByText('image/webp')).toBeNull();
  });

  it('lists the types of a callback response as text, because no sample shows it', async () => {
    await renderOperation({ callbackScope: 'done' });
    const responses = screen.getByTestId('responses');

    expect(responses).toHaveTextContent('image/png, image/webp');
    expect(within(responses).queryByRole('button', { name: 'image/png' })).toBeNull();
  });

  it('keeps the part header schemas out of the sample panels', async () => {
    const { bodyNode, sampleNode, responseSampleNode } = await renderOperation();

    expect(bodyNode.mediaTypeSchemas?.['multipart/mixed']?.encodingHeaders).toBeDefined();
    expect(sampleNode.mediaTypeSchemas?.['multipart/mixed']).not.toHaveProperty('encodingHeaders');
    expect(JSON.stringify(responseSampleNode)).not.toContain('encodingHeaders');
  });
});

describe('links to part headers', () => {
  async function linkOf(testId: string, header: string): Promise<string> {
    await renderOperation();
    openAll(screen.getByTestId(testId));
    const href = within(screen.getByTestId(testId))
      .getByRole('link', { name: new RegExp(`link to ${header}`, 'i') })
      .getAttribute('href');
    cleanup();
    return href?.slice(href.indexOf('#')) ?? '';
  }

  async function opensFromLink(testId: string, header: string) {
    const hash = await linkOf(testId, header);
    window.location.hash = hash;
    try {
      await renderOperation();
      expect(within(screen.getByTestId(testId)).getByText(header)).toBeVisible();
    } finally {
      window.location.hash = '';
    }
    return hash;
  }

  it('opens a nested part and its headers when the URL links to one of them', async () => {
    expect(await opensFromLink('body', 'X-Manifest')).toContain('in=encoding/[1]/[0]');
  });

  it('opens the headers of a response field when the URL links to one of them', async () => {
    expect(await opensFromLink('responses', 'X-Checksum')).toMatch(/t=response.*in=encoding\/file/);
  });
});
