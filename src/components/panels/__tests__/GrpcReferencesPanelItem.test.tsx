import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router';

import type { ReferencesNode } from '../../../types/content.js';
import type { SchemaEntry } from '../../../types/store.js';
import type { GrpcTypeReference } from '../../../utils/grpc-reference-map.js';
import type * as Jotai from 'jotai';

import { panelKind, schemaKind } from '../../../types/common.js';
import { TelemetryContext } from '../../../contexts/telemetry.js';
import { ReferencesPanelItem } from '../ReferencesPanelItem.js';

const mocks = vi.hoisted(() => ({
  grpcReferenceMapAtom: Symbol('grpcReferenceMapAtom'),
  schemaStoreAtom: Symbol('schemaStoreAtom'),
  referenceMap: {} as Record<string, GrpcTypeReference[]>,
  schemaStore: {} as Record<string, SchemaEntry>,
}));

vi.mock('jotai', async (importOriginal) => ({
  ...(await importOriginal<typeof Jotai>()),
  useAtomValue: (atom: unknown) =>
    atom === mocks.grpcReferenceMapAtom ? mocks.referenceMap : mocks.schemaStore,
}));

vi.mock('../../../jotai/grpc.js', () => ({
  grpcReferenceMapAtom: mocks.grpcReferenceMapAtom,
}));

vi.mock('../../../jotai/schema.js', () => ({
  schemaStoreAtom: mocks.schemaStoreAtom,
}));

vi.mock('../../../hooks/useNormalizeUrl.js', () => ({
  useNavigationUrlNormalizer: () => (value: string) => `/n${value}`,
}));

afterEach(() => {
  cleanup();
  mocks.referenceMap = {};
  mocks.schemaStore = {};
});

const method = (name: string, field: 'request' | 'response'): GrpcTypeReference => {
  const link = `/grpc/${name.toLowerCase().replace('.', '/')}`;
  return { kind: 'method', name, field, link, fieldLink: `${link}#${field}` };
};

const field = (name: string, fieldName: string, pkg?: string): GrpcTypeReference => {
  const link = `/grpc/messages/${name.toLowerCase()}`;
  return {
    kind: 'field',
    name,
    package: pkg,
    field: fieldName,
    link,
    fieldLink: `${link}#path=${fieldName}`,
  };
};

const schemaStoreOf = (name: string, data: SchemaEntry['data']): Record<string, SchemaEntry> => {
  const id = `components/schemas/${name}`;
  return { [id]: { id, kind: schemaKind.JSON_SCHEMA, data } };
};

function renderPanel(typeName: string, telemetry?: { sendReferencedInClickedMessage: unknown }) {
  const node = {
    kind: panelKind.REFERENCES,
    title: 'Referenced in',
    children: [{ kind: panelKind.REFERENCES, grpcTypeName: typeName, references: [] }],
  } as ReferencesNode;

  const panel = <ReferencesPanelItem node={node} />;
  render(
    <MemoryRouter>
      {telemetry ? (
        <TelemetryContext.Provider value={telemetry as never}>{panel}</TelemetryContext.Provider>
      ) : (
        panel
      )}
    </MemoryRouter>,
  );
}

describe('GrpcReferencesPanelItem', () => {
  it('counts the methods and fields in the heading, lists methods first, one row per method', () => {
    mocks.referenceMap = {
      'cafe.v1.Money': [
        method('OrderService.PlaceOrder', 'request'),
        method('OrderService.PlaceOrder', 'response'),
        method('OrderService.GetOrder', 'response'),
        field('Order', 'total'),
        field('Invoice', 'amount', 'cafe.billing.v2'),
      ],
    };

    renderPanel('cafe.v1.Money');

    expect(screen.getByText('Referenced in 2 methods and 2 fields')).toBeInTheDocument();
    expect(screen.getAllByText(/^(Methods|Fields)$/).map((title) => title.textContent)).toEqual([
      'Methods',
      'Fields',
    ]);
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'OrderService.PlaceOrder',
      'request',
      'response',
      'OrderService.GetOrder',
      'response',
      'Order',
      'total',
      'Invoice',
      'amount',
    ]);
    expect(
      screen.getByRole('link', { name: 'OrderService.PlaceOrder' }).parentElement,
    ).toHaveTextContent('OrderService.PlaceOrder.request and .response');
    expect(screen.getAllByRole('link', { name: 'response' })[0]).toHaveAttribute(
      'href',
      '/n/grpc/orderservice/placeorder#response',
    );
    expect(screen.getAllByRole('link', { name: 'amount' })[0]).toHaveAttribute(
      'href',
      '/n/grpc/messages/invoice#path=amount',
    );
  });

  it('shows the package only under a message from another package', () => {
    mocks.referenceMap = {
      'cafe.v1.Money': [field('Order', 'total'), field('Invoice', 'amount', 'cafe.billing.v2')],
    };

    renderPanel('cafe.v1.Money');

    expect(screen.getByText('cafe.billing.v2')).toHaveAttribute('title', 'cafe.billing.v2');
    expect(screen.getAllByTitle(/./)).toHaveLength(1);
  });

  it('names only the kinds that have references and titles no group when there is one', () => {
    mocks.referenceMap = { 'cafe.v1.Money': [field('Order', 'total')] };

    renderPanel('cafe.v1.Money');

    expect(screen.getByText('Referenced in 1 field')).toBeInTheDocument();
    expect(screen.queryByText(/^(Methods|Fields)$/)).not.toBeInTheDocument();
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['Order', 'total']);
  });

  it('sends a referencedIn click with the kind of the page and of the clicked row', () => {
    mocks.referenceMap = {
      'cafe.v1.Size': [method('OrderService.PlaceOrder', 'request'), field('Order', 'size')],
    };
    mocks.schemaStore = schemaStoreOf('cafe.v1.Size', { type: 'string', enum: ['SMALL', 'LARGE'] });
    const telemetry = { sendReferencedInClickedMessage: vi.fn() };

    renderPanel('cafe.v1.Size', telemetry);
    fireEvent.click(screen.getByRole('link', { name: 'OrderService.PlaceOrder' }));
    fireEvent.click(screen.getByRole('link', { name: 'size' }));

    expect(telemetry.sendReferencedInClickedMessage.mock.calls).toEqual([
      [
        [
          {
            id: 'grpcDocsReferencedInLink',
            object: 'link',
            uri: 'urn:redocly:redoc:ui:link:grpcDocsReferencedInLink',
            fromKind: 'enum',
            toKind: 'operation',
          },
        ],
      ],
      [
        [
          {
            id: 'grpcDocsReferencedInLink',
            object: 'link',
            uri: 'urn:redocly:redoc:ui:link:grpcDocsReferencedInLink',
            fromKind: 'enum',
            toKind: 'message',
          },
        ],
      ],
    ]);
  });

  it('reports a message page as the page kind', () => {
    mocks.referenceMap = { 'cafe.v1.Money': [field('Order', 'total')] };
    mocks.schemaStore = schemaStoreOf('cafe.v1.Money', { type: 'object', properties: {} });
    const telemetry = { sendReferencedInClickedMessage: vi.fn() };

    renderPanel('cafe.v1.Money', telemetry);
    fireEvent.click(screen.getByRole('link', { name: 'total' }));

    expect(telemetry.sendReferencedInClickedMessage.mock.calls[0][0][0]).toMatchObject({
      fromKind: 'message',
      toKind: 'message',
    });
  });

  it('renders nothing for a type that nothing uses', () => {
    renderPanel('cafe.v1.Money');

    expect(screen.queryByText(/Referenced in/)).not.toBeInTheDocument();
  });
});
