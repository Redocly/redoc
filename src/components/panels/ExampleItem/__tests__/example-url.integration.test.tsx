import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { MemoryRouter } from 'react-router';
import { renderToString } from 'react-dom/server';
import '@testing-library/jest-dom/vitest';

import type {
  CodeSamplePanelItem,
  ContainerNode,
  ItemContentNode,
  ResponseExamplesPanelItem,
} from '../../../../types/content.js';
import type { OpenAPIDefinition } from '../../../../types/openapi.js';

import { globalStoreAtom } from '../../../../jotai/store.js';
import { activeMediaTypeAtom, mediaTypeOverrideAtom } from '../../../../jotai/app.js';
import { itemStoreAtom } from '../../../../jotai/itemStore.js';
import { normalizeOptions } from '../../../../options/normalizeOptions.js';
import { markdocParser } from '../../../markdoc/markdocParser.js';
import { processOpenApiDocument } from '../../../../adapters/openapi/index.js';
import { collectAllItems, findPanelChild } from '../../../../adapters/__tests__/utils.js';
import { ItemIdContext } from '../../../../hooks/useDeepLinkSection.js';
import { useRouterHashBridge } from '../../../../hooks/useRouterHashBridge.js';
import { routerRootHrefAtom } from '../../../../hooks/useRouterRootHref.js';
import { MarkdownAdapterProvider } from '../../../../contexts/markdownAdapter.js';
import { createMarkdocAdapter } from '../../../markdoc/markdocAdapter.js';
import { BodySection } from '../../../ItemContent/sections/BodySection.js';
import { ResponsesSection } from '../../../ItemContent/sections/ResponsesSection.js';
import { CodeSampleItem } from '../CodeSampleItem.js';
import { ResponseExampleItem } from '../ResponseExampleItem.js';

const ITEM_ID = '/api/orders/placeorder';
const ITEM_URL = `${ITEM_ID}#orders/placeorder`;

const examples = (...keys: string[]) =>
  Object.fromEntries(keys.map((key) => [key, { summary: `Example ${key}`, value: { key } }]));
const json = (...keys: string[]) => ({
  'application/json': { schema: { type: 'object' }, examples: examples(...keys) },
});

function RouterHashBridge(): null {
  useRouterHashBridge();
  return null;
}

async function renderOperation({
  request = json('card', 'bank'),
  response = json('accepted', 'queued'),
  rootHref = '',
  hydrate = false,
}: {
  request?: Record<string, unknown>;
  response?: Record<string, unknown>;
  rootHref?: string;
  hydrate?: boolean;
} = {}) {
  const options = normalizeOptions({
    specType: 'openapi',
    downloadUrls: [],
    metadata: {},
    basePath: '/api',
    markdownParser: markdocParser,
  });
  const result = await processOpenApiDocument({
    type: 'openapi',
    document: {
      openapi: '3.1.0',
      info: { title: 'Orders', version: '1.0.0' },
      paths: {
        '/orders': {
          post: {
            operationId: 'placeOrder',
            requestBody: { content: request },
            responses: {
              '200': { description: 'OK', content: response },
              '400': { description: 'Rejected', content: json('declined') },
            },
          },
        },
      },
    } as unknown as OpenAPIDefinition,
    basePath: '/api',
    options,
  });
  const items = collectAllItems(result.items);
  const sections = items
    .flatMap((item) => (item.content as { children?: ContainerNode[] })?.children ?? [])
    .flatMap((row) => (row.children ?? []) as ItemContentNode[]);
  const bodyNode = sections.find((node) => node.mediaTypeSchemas);
  const responsesNode = sections.find((node) => node.responses);
  if (!bodyNode || !responsesNode) throw new Error('No body or responses section');
  const responsePanel = findPanelChild<ResponseExamplesPanelItem>(items, 'response');
  const store = createStore();
  store.set(globalStoreAtom, { items, store: result.store, options });
  store.set(routerRootHrefAtom, rootHref);

  const page = (
    <MemoryRouter>
      <RouterHashBridge />
      <Provider store={store}>
        <MarkdownAdapterProvider value={createMarkdocAdapter()}>
          <ItemIdContext.Provider value={ITEM_ID}>
            <div data-testid="request">
              <CodeSampleItem node={findPanelChild<CodeSamplePanelItem>(items, 'code-sample')} />
            </div>
            <div data-testid="response">
              <ResponseExampleItem node={responsePanel} />
            </div>
            <BodySection node={bodyNode} />
            <ResponsesSection node={responsesNode} />
          </ItemIdContext.Provider>
        </MarkdownAdapterProvider>
      </Provider>
    </MemoryRouter>
  );
  const container = document.body.appendChild(document.createElement('div'));
  if (hydrate) container.innerHTML = renderToString(page);
  render(page, { container, hydrate });
  return store;
}

const selector = (side: string) =>
  within(screen.getByTestId(side)).getByRole('button', { name: /Example$/ });

function pick(side: string, key: string): void {
  fireEvent.click(selector(side));
  fireEvent.click(screen.getByRole('menuitem', { name: `Example ${key}` }));
}

const currentUrl = () => window.location.pathname + window.location.hash;

describe('the URL after an example pick', () => {
  beforeEach(() => window.history.replaceState(null, '', ITEM_ID));
  afterEach(() => {
    cleanup();
    window.history.replaceState(null, '', '/');
  });

  it('names the request example, and the next pick replaces it', async () => {
    await renderOperation();

    pick('request', 'bank');
    expect(currentUrl()).toBe(`${ITEM_URL}/request/body&ex=bank`);

    pick('request', 'card');
    expect(currentUrl()).toBe(`${ITEM_URL}/request/body&ex=card`);
  });

  it('starts with the router root, as a hash router needs', async () => {
    await renderOperation({ rootHref: '/docs.html#' });
    pick('request', 'bank');
    expect(currentUrl()).toBe(`/docs.html#${ITEM_URL}/request/body&ex=bank`);
  });

  it('names the media type only when no other media type has the example', async () => {
    const xml = { schema: { type: 'object' }, examples: examples('card', 'legacy') };
    const store = await renderOperation({
      request: { ...json('card', 'bank'), 'application/xml': xml },
    });
    act(() => store.set(mediaTypeOverrideAtom, 'application/xml'));

    pick('request', 'legacy');
    expect(currentUrl()).toBe(`${ITEM_URL}/request/body&ct=application/xml&ex=legacy`);

    pick('request', 'card');
    expect(currentUrl()).toBe(`${ITEM_URL}/request/body&ex=card`);
  });

  it('follows the example on screen when the reader changes the media type', async () => {
    const xml = { schema: { type: 'object' }, examples: examples('legacy') };
    const store = await renderOperation({
      request: { ...json('card', 'bank'), 'application/xml': xml },
    });
    pick('request', 'bank');

    act(() => store.set(activeMediaTypeAtom, 'application/xml'));
    expect(store.get(activeMediaTypeAtom)).toBe('application/xml');
    expect(currentUrl()).toBe(`${ITEM_URL}/request/body&ct=application/xml&ex=legacy`);

    act(() => store.set(activeMediaTypeAtom, 'application/json'));
    expect(store.get(activeMediaTypeAtom)).toBe('application/json');
  });

  it('follows the example on screen when the reader changes the response code', async () => {
    const store = await renderOperation();
    pick('response', 'queued');

    act(() => store.set(itemStoreAtom(ITEM_ID), { activeResponseCode: '400' }));
    expect(store.get(itemStoreAtom(ITEM_ID)).activeResponseCode).toBe('400');
    expect(currentUrl()).toBe(`${ITEM_URL}/response&c=400&ex=declined`);
  });

  it('keeps a URL that names something else when the example on screen changes', async () => {
    const store = await renderOperation();
    pick('response', 'queued');
    window.history.replaceState(null, '', `${ITEM_URL}/request/path`);

    act(() => store.set(itemStoreAtom(ITEM_ID), { activeResponseCode: '400' }));
    expect(currentUrl()).toBe(`${ITEM_URL}/request/path`);
  });

  it.each(['a/b', 'CARD'])(
    'names the section alone for the key %s, which a link cannot select',
    async (key) => {
      await renderOperation({ request: json('card', 'bank', key) });
      pick('request', 'bank');
      pick('request', key);

      expect(currentUrl()).toBe(`${ITEM_URL}/request/body`);
      expect(selector('request')).toHaveTextContent(`Example ${key}`);
    },
  );

  it('names the response code and its example, and selects them when the page opens again', async () => {
    await renderOperation();
    pick('response', 'queued');
    expect(currentUrl()).toBe(`${ITEM_URL}/response&c=200&ex=queued`);
    cleanup();

    await renderOperation();
    expect(selector('response')).toHaveTextContent('Example queued');
  });

  it('selects the linked example in the response too when a server-rendered page opens', async () => {
    window.history.replaceState(null, '', `${ITEM_URL}/request/body&ex=card`);
    await renderOperation({ response: json('accepted', 'card'), hydrate: true });

    expect(selector('request')).toHaveTextContent('Example card');
    expect(selector('response')).toHaveTextContent('Example card');
  });
});
