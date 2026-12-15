import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';
import { MemoryRouter } from 'react-router';

import type { ApiItem } from '../../../../types/store.js';
import type { GrpcRequestPanelItem } from '../../../../types/content.js';
import type { RawApiDocsOptions } from '../../../../types/options.js';

import { ClipboardService } from '@redocly/theme/core/utils/clipboard-service';

import { panelKind } from '../../../../types/common.js';
import { globalStoreAtom } from '../../../../jotai/store.js';
import { itemStoreAtom } from '../../../../jotai/itemStore.js';
import { buildItems } from '../../../../adapters/build.js';
import { parseProto } from '../../../../services/proto/index.js';
import { normalizeOptions } from '../../../../options/normalizeOptions.js';
import { markdocParser } from '../../../markdoc/markdocParser.js';
import { ItemIdContext } from '../../../../hooks/useDeepLinkSection.js';
import { GrpcRequestItem } from '../GrpcRequestItem.js';

const SOURCE = `
syntax = "proto3";
package shop.v1;

service Orders {
  rpc Place(PlaceRequest) returns (PlaceRequest);
}

message PlaceRequest {
  oneof payment {
    string card_token = 1;
    bool cash = 2;
  }
}
`;

const ITEM_ID = '/docs/shop.v1.orders/place';

function requestPanelOf(items: ApiItem[]): GrpcRequestPanelItem {
  const method = items
    .flatMap((item) => (item.items ?? []) as ApiItem[])
    .find((item) => item.link === ITEM_ID);
  for (const node of method?.content?.children ?? []) {
    const panel = 'panels' in node ? node.panels?.[0]?.children[0] : undefined;
    if (panel?.kind === panelKind.GRPC_REQUEST) return panel;
  }
  throw new Error('no request panel');
}

async function renderRequest(
  options: Partial<RawApiDocsOptions>,
  setup?: (jotaiStore: ReturnType<typeof createStore>) => void,
) {
  const document = await parseProto({
    entry: 'shop.proto',
    read: async (path) => (path === 'shop.proto' ? SOURCE : undefined),
  });
  const { items, store } = await buildItems({
    type: 'grpc',
    document,
    basePath: '/docs',
    options,
    markdownParser: markdocParser,
  });
  const jotaiStore = createStore();
  jotaiStore.set(globalStoreAtom, { items, store, options: normalizeOptions(options) });
  setup?.(jotaiStore);
  const node = requestPanelOf(items);

  render(
    <MemoryRouter>
      <JotaiProvider store={jotaiStore}>
        <ItemIdContext.Provider value={ITEM_ID}>
          <GrpcRequestItem node={node} />
        </ItemIdContext.Provider>
      </JotaiProvider>
    </MemoryRouter>,
  );
}

const payload = () => screen.getByTestId('json-viewer').textContent ?? '';

describe('GrpcRequestItem', () => {
  it('shows only the payload, whatever code sample languages are configured', async () => {
    await renderRequest({ codeSamples: { languages: [{ lang: 'curl' }, { lang: 'Go' }] } });

    expect(payload()).toContain('card_token');
    expect(screen.queryByRole('button', { name: /curl|Go|Payload/ })).not.toBeInTheDocument();
  });

  it('builds the request from the oneof member picked in the request section', async () => {
    await renderRequest({}, (jotaiStore) => {
      jotaiStore.set(itemStoreAtom(`${ITEM_ID}#schema=components/schemas/shop.v1.PlaceRequest`), {
        activeOneOf: { 'oneof payment': 1 },
      });
    });

    expect(payload()).toContain('cash');
    expect(payload()).not.toContain('card_token');
  });

  it('shows the whole method path on hover and copies it from the header', async () => {
    const copy = vi.spyOn(ClipboardService, 'copyCustom').mockReturnValue(true);
    await renderRequest({});
    const path = screen.getByText('/shop.v1.Orders/Place');

    fireEvent.click(screen.getAllByRole('button', { name: 'Copy' })[0]);

    expect(path).toHaveAttribute('title', '/shop.v1.Orders/Place');
    expect(copy).toHaveBeenCalledExactlyOnceWith('/shop.v1.Orders/Place');
    copy.mockRestore();
  });

  it('lists the configured servers with the method path', async () => {
    await renderRequest({
      servers: [
        { url: 'grpcs://grpc.example.com:443', description: 'Production' },
        { url: 'grpc://localhost:50051', description: 'Local' },
      ],
    });

    fireEvent.click(screen.getByRole('button', { name: /\/shop\.v1\.Orders\/Place/ }));

    expect(
      screen.getByText('grpcs://grpc.example.com:443/shop.v1.Orders/Place'),
    ).toBeInTheDocument();
    expect(screen.getByText('Local')).toBeInTheDocument();
  });
});
