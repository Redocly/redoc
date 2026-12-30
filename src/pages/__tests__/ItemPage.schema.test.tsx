import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ApiItemContent } from '../../types/content.js';

import { collectAllItems } from '../../adapters/__tests__/utils.js';
import { buildItems } from '../../adapters/build.js';
import { createMarkdocAdapter } from '../../components/markdoc/markdocAdapter.js';
import { markdocParser } from '../../components/markdoc/markdocParser.js';
import { MarkdownAdapterProvider } from '../../contexts/markdownAdapter.js';
import { globalStoreAtom } from '../../jotai/store.js';
import { normalizeOptions } from '../../options/normalizeOptions.js';
import { parseProto } from '../../services/proto/index.js';
import { itemVariant } from '../../types/common.js';
import { ItemPage } from '../ItemPage.js';

const BASE_PATH = '/docs';
// The JSON sample has its own "Expand all" button.
const EXPAND_ALL_BUTTON = 'schema-expand-all-button';

const OPENAPI_DOCUMENT = {
  openapi: '3.1.0',
  info: { title: 'Shop', version: '1.0.0' },
  paths: {},
  components: {
    schemas: {
      Order: {
        type: 'object',
        properties: {
          customer: {
            type: 'object',
            properties: {
              address: { type: 'object', properties: { street: { type: 'string' } } },
            },
          },
        },
      },
      Flat: { type: 'object', properties: { id: { type: 'string' } } },
      'Q&A#1': {
        type: 'object',
        properties: { answer: { type: 'object', properties: { text: { type: 'string' } } } },
      },
    },
  },
};

const PROTO = `syntax = "proto3";
package shop.v1;
service Orders { rpc Get(Flat) returns (Order); }
message Order { Customer customer = 1; }
message Customer { Address address = 1; }
message Address { string street = 1; }
message Flat { string id = 1; }
`;

async function renderSchemaPage(type: 'openapi' | 'grpc', schemaName: string) {
  const options = { schemaDefinitionsTagName: 'Schemas' };
  const common = { basePath: BASE_PATH, options, markdownParser: markdocParser };
  const { items, store } =
    type === 'grpc'
      ? await buildItems({
          ...common,
          type,
          document: await parseProto({
            entry: 'api.proto',
            read: async (path) => (path === 'api.proto' ? PROTO : undefined),
          }),
        })
      : await buildItems({ ...common, type, document: OPENAPI_DOCUMENT });

  const content = collectAllItems(items)
    .map((item) => item.content as ApiItemContent | null | undefined)
    .find((c) => c?.itemVariant === itemVariant.SCHEMA && c.meta?.name === schemaName);
  if (!content) throw new Error(`No page for the schema ${schemaName}`);

  const jotaiStore = createStore();
  jotaiStore.set(globalStoreAtom, {
    items,
    store,
    options: normalizeOptions({ ...options, specType: type, basePath: BASE_PATH }),
  });
  render(
    <MemoryRouter>
      <Provider store={jotaiStore}>
        <MarkdownAdapterProvider value={createMarkdocAdapter()}>
          <ItemPage content={content} itemPath={`${BASE_PATH}/schemas/${schemaName}`} />
        </MarkdownAdapterProvider>
      </Provider>
    </MemoryRouter>,
  );
  // Collapsible fields register in a microtask after the commit.
  await act(async () => {});
}

// Expanded fields mount at once, not when they scroll into view.
beforeEach(() => vi.stubGlobal('IntersectionObserver', undefined));
afterEach(() => vi.unstubAllGlobals());

it('expands the fields of a schema whose name has the separators of section keys', async () => {
  await renderSchemaPage('openapi', 'Q&A#1');

  fireEvent.click(screen.getByTestId(EXPAND_ALL_BUTTON));
  expect(await screen.findByText('text')).toBeInTheDocument();
});

describe.each([
  { type: 'openapi' as const, nested: 'Order', flat: 'Flat' },
  { type: 'grpc' as const, nested: 'shop.v1.Order', flat: 'shop.v1.Flat' },
])('schema page of an $type description', ({ type, nested, flat }) => {
  it('expands and collapses the fields of every level with one button in the page header', async () => {
    await renderSchemaPage(type, nested);
    expect(screen.queryByText('street')).not.toBeInTheDocument();

    const button = screen.getByTestId(EXPAND_ALL_BUTTON);
    expect(button).toHaveTextContent('Expand all');

    fireEvent.click(button);
    expect(await screen.findByText('street')).toBeInTheDocument();
    await waitFor(() => expect(button).toHaveTextContent('Collapse all'));

    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByText('address')).not.toBeInTheDocument());
    expect(button).toHaveTextContent('Expand all');
  });

  it('shows no button when no field has nested fields', async () => {
    await renderSchemaPage(type, flat);

    expect(screen.getByText('id')).toBeInTheDocument();
    expect(screen.queryByTestId(EXPAND_ALL_BUTTON)).not.toBeInTheDocument();
  });
});
