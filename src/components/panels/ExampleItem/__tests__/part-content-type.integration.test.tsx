import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import '@testing-library/jest-dom/vitest';

import type {
  CallbackPayloadPanelItem,
  CodeSamplePanelItem,
  ItemContentNode,
} from '../../../../types/content.js';

import { collectAllItems } from '../../../../adapters/__tests__/utils.js';
import { buildItems } from '../../../../adapters/build.js';
import { MarkdownAdapterProvider } from '../../../../contexts/markdownAdapter.js';
import { CallbackScopeContext, ItemIdContext } from '../../../../hooks/useDeepLinkSection.js';
import { itemStoreAtom } from '../../../../jotai/itemStore.js';
import { globalStoreAtom } from '../../../../jotai/store.js';
import { normalizeOptions } from '../../../../options/normalizeOptions.js';
import { BodySection } from '../../../ItemContent/sections/BodySection.js';
import { createMarkdocAdapter } from '../../../markdoc/markdocAdapter.js';
import { markdocParser } from '../../../markdoc/markdocParser.js';
import { CallbackPayloadItem } from '../CallbackPayloadItem.js';
import { CodeSampleItem } from '../CodeSampleItem.js';

const options = { specType: 'openapi' as const, downloadUrls: [], metadata: {} };
const bodyWith = (contentType: string, headers?: Record<string, unknown>) => ({
  content: {
    'multipart/form-data': {
      schema: {
        type: 'object',
        properties: { file: { type: 'string', format: 'binary' }, note: { type: 'string' } },
      },
      encoding: { file: { contentType, headers } },
    },
  },
});

function findNode<T>(value: unknown, matches: (node: Record<string, unknown>) => boolean): T {
  const queue = [value];
  for (const node of queue) {
    if (typeof node !== 'object' || node === null) continue;
    if (matches(node as Record<string, unknown>)) return node as T;
    queue.push(...Object.values(node));
  }
  throw new Error('Node not found');
}

async function renderOperation(
  contentType = 'image/png, image/webp',
  headers?: Record<string, unknown>,
  body: Record<string, unknown> = bodyWith(contentType, headers),
) {
  const { items, store } = await buildItems({
    type: 'openapi',
    document: {
      openapi: '3.2.0',
      info: { title: 'Uploads', version: '1.0.0' },
      paths: {
        '/upload': {
          post: {
            operationId: 'upload',
            requestBody: body,
            responses: {},
            callbacks: { done: { '{$url}': { post: { requestBody: body, responses: {} } } } },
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
  const sampleNode = findNode<CodeSamplePanelItem>(content, (node) => node.kind === 'code-sample');
  const callbackNode = findNode<CallbackPayloadPanelItem>(
    content,
    (node) => node.kind === 'callback-payload',
  );

  const jotaiStore = createStore();
  jotaiStore.set(globalStoreAtom, {
    items,
    store,
    options: { ...normalizeOptions(options), markdownParser: markdocParser },
  });
  jotaiStore.set(itemStoreAtom('/upload'), { selectedCallback: callbackNode.callbackName });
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
            <CallbackScopeContext.Provider value={callbackNode.callbackName}>
              <div data-testid="callback-body">
                <BodySection node={bodyNode} />
              </div>
            </CallbackScopeContext.Provider>
            <div data-testid="callback-sample">
              <CallbackPayloadItem node={callbackNode} />
            </div>
          </ItemIdContext.Provider>
        </MarkdownAdapterProvider>
      </Provider>
    </MemoryRouter>,
  );
}

function pickContentType(testId: string, contentType: string) {
  const button = within(screen.getByTestId(testId)).getByRole('button', { name: /^image\// });
  fireEvent.click(button);
  fireEvent.click(screen.getByRole('menuitem', { name: contentType }));
}

const positionalBody = {
  content: {
    'multipart/mixed': {
      schema: {
        type: 'array',
        prefixItems: [{ type: 'object' }, { type: 'string', format: 'binary' }],
        items: { type: 'string', format: 'binary' },
      },
      prefixEncoding: [
        { contentType: 'application/json' },
        { contentType: 'image/png, image/webp' },
      ],
      itemEncoding: { contentType: 'application/pdf, text/plain' },
    },
  },
};

const itemSchemaBody = {
  content: {
    'multipart/mixed': {
      itemSchema: { type: 'string', format: 'binary' },
      itemEncoding: {
        contentType: 'image/png, image/webp',
        headers: { 'X-Sequence': { schema: { type: 'integer' } } },
      },
    },
  },
};

describe('content type of a body part', () => {
  it('changes the request sample to the type picked for a part by position', async () => {
    await renderOperation(undefined, undefined, positionalBody);
    const sample = screen.getByTestId('sample');
    expect(sample).toHaveTextContent('image/png');

    pickContentType('body', 'image/webp');
    expect(sample).toHaveTextContent('image/webp');
    expect(sample).not.toHaveTextContent('image/png');
  });

  it('lists the types of the parts after the prefix items as text, because the sample has no such part', async () => {
    await renderOperation(undefined, undefined, positionalBody);
    const body = screen.getByTestId('body');

    expect(body).toHaveTextContent('application/pdf, text/plain');
    expect(within(body).queryByRole('button', { name: 'application/pdf' })).toBeNull();
  });

  it('hides the content type of a field that sets a serialization style, as the sample ignores it', async () => {
    await renderOperation(undefined, undefined, {
      content: {
        'application/x-www-form-urlencoded': {
          schema: {
            type: 'object',
            properties: { tags: { type: 'array', items: { type: 'string' } } },
          },
          encoding: { tags: { contentType: 'application/json', style: 'form', explode: true } },
        },
      },
    });

    expect(screen.getByTestId('body')).not.toHaveTextContent('application/json');
    expect(screen.getByTestId('sample')).toHaveTextContent('tags=string');
  });

  it('shows nothing above the schema for an item encoding without a content type or headers', async () => {
    await renderOperation(undefined, undefined, {
      content: {
        'multipart/mixed': {
          itemSchema: { type: 'string' },
          itemEncoding: { headers: { 'Content-Type': { schema: { type: 'string' } } } },
        },
      },
    });

    expect(screen.getByTestId('body')).not.toHaveTextContent('Content type');
    expect(within(screen.getByTestId('body')).queryByRole('button', { name: /header/ })).toBeNull();
  });

  it('shows the item encoding above the schema for prefix items without a row for the rest', async () => {
    await renderOperation(undefined, undefined, {
      content: {
        'multipart/mixed': {
          schema: { type: 'array', prefixItems: [{ type: 'object' }] },
          prefixEncoding: [{ contentType: 'application/json' }],
          itemEncoding: { contentType: 'text/plain' },
        },
      },
    });

    expect(screen.getByTestId('body')).toHaveTextContent(/Content type:.*text\/plain/);
  });

  it('shows the item encoding once when allOf joins the prefix items and the rest', async () => {
    await renderOperation(undefined, undefined, {
      content: {
        'multipart/mixed': {
          schema: {
            allOf: [
              { type: 'array', prefixItems: [{ type: 'object' }] },
              { items: { type: 'string', format: 'binary' } },
            ],
          },
          itemEncoding: { contentType: 'application/pdf, text/plain' },
        },
      },
    });

    expect(
      screen.getByTestId('body').textContent?.split('application/pdf, text/plain'),
    ).toHaveLength(2);
  });

  it('opens the item part headers when the URL links to one of them', async () => {
    await renderOperation(undefined, undefined, itemSchemaBody);
    fireEvent.click(
      within(screen.getByTestId('body')).getByRole('button', { name: 'Show header' }),
    );
    const href =
      within(screen.getByTestId('body'))
        .getByRole('link', { name: /link to X-Sequence/i })
        .getAttribute('href') ?? '';
    cleanup();
    window.location.hash = href.slice(href.indexOf('#'));
    try {
      await renderOperation(undefined, undefined, itemSchemaBody);
      expect(within(screen.getByTestId('body')).getByText('X-Sequence')).toBeVisible();
      expect(href).toContain('in=encoding/[i]');
    } finally {
      window.location.hash = '';
    }
  });

  it('shows the content types and headers of an item schema body above its schema', async () => {
    await renderOperation(undefined, undefined, itemSchemaBody);
    const body = screen.getByTestId('body');
    const sample = screen.getByTestId('sample');

    expect(body).toHaveTextContent(/Content type:.*image\/png.*Show header.*string, \(binary\)/);
    expect(within(body).getByRole('button', { name: 'Show header' })).toBeVisible();
    expect(sample).toHaveTextContent('image/png');

    pickContentType('body', 'image/webp');
    expect(sample).toHaveTextContent('image/webp');
  });

  it('changes the request sample to the picked type, and back', async () => {
    await renderOperation();
    const sample = screen.getByTestId('sample');
    expect(sample).toHaveTextContent('image/png');

    pickContentType('body', 'image/webp');
    expect(sample).toHaveTextContent('image/webp');
    expect(sample).not.toHaveTextContent('image/png');

    pickContentType('body', 'image/png');
    expect(sample).toHaveTextContent('image/png');
  });

  it('changes the payload to the picked type', async () => {
    await renderOperation();
    const sample = screen.getByTestId('sample');
    expect(sample).toHaveTextContent('Content-Type: image/png');

    pickContentType('body', 'image/webp');
    expect(sample).toHaveTextContent('Content-Type: image/webp');
  });

  it('starts on the type of the sample when the list begins with a wildcard', async () => {
    await renderOperation('image/*, image/webp');
    expect(screen.getByTestId('sample')).toHaveTextContent('image/webp');
    expect(screen.getByTestId('body')).toHaveTextContent('image/webp');
  });

  it('names the file after the Content-Disposition header of the field', async () => {
    await renderOperation('image/png', {
      'Content-Disposition': { example: 'form-data; name="other"; filename="photo.png"' },
    });
    expect(screen.getByTestId('sample')).toHaveTextContent('photo.png');
    expect(screen.getByTestId('sample')).not.toHaveTextContent('other');
  });

  it('keeps a callback body apart from the request body', async () => {
    await renderOperation();

    pickContentType('callback-body', 'image/webp');
    expect(screen.getByTestId('callback-sample')).toHaveTextContent('image/webp');
    expect(screen.getByTestId('sample')).toHaveTextContent('image/png');
    expect(screen.getByTestId('body')).toHaveTextContent('image/png');
  });
});
