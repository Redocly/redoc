import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';
import { MemoryRouter } from 'react-router';
import 'jest-styled-components';

import { globalStoreAtom } from '../../../jotai/store.js';
import { buildItems } from '../../../adapters/build.js';
import { parseProto } from '../../../services/proto/index.js';
import { normalizeOptions } from '../../../options/normalizeOptions.js';
import { markdocParser } from '../../markdoc/markdocParser.js';
import { MarkdownAdapterProvider } from '../../../contexts/markdownAdapter.js';
import { createMarkdocAdapter } from '../../markdoc/markdocAdapter.js';
import { DeepLinkSectionContext, ItemIdContext } from '../../../hooks/useDeepLinkSection.js';
import { SchemaView } from '../SchemaView.js';

const SOURCE = `
syntax = "proto3";
package acme.v1;

import "google/protobuf/timestamp.proto";
import "legacy.proto";

message Invoice {
  int64 amount = 1 [(acme.v1.audit) = true];
  map<string, int32> counts = 2;
  repeated LineItem items = 3;
  Status status = 4;
  google.protobuf.Timestamp created_at = 5;
  oneof payment {
    string card_token = 6;
    string iban = 7;
    Wallet wallet = 8;
  }

  message LineItem {
    string sku = 1;
    int32 quantity = 2;
  }
}

message Wallet {
  string address = 1;
}

enum Status {
  STATUS_UNSPECIFIED = 0;
  STATUS_PAID = 1;
}

service Billing {
  rpc Get(Invoice) returns (Invoice);
  rpc GetLegacy(acme.legacy.v1.Legacy) returns (Invoice);
}
`;

const LEGACY = `
syntax = "proto2";
package acme.legacy.v1;

message Legacy {
  optional Tier tier = 1 [default = TIER_GOLD];
  optional string note = 2 [default = "none"];
}

enum Tier {
  TIER_UNSPECIFIED = 0;
  TIER_GOLD = 1;
}
`;

const INVOICE = 'components/schemas/acme.v1.Invoice';
const STATUS = 'components/schemas/acme.v1.Status';
const LEGACY_MESSAGE = 'components/schemas/acme.legacy.v1.Legacy';

async function renderInvoice(
  section?: 'request' | 'response',
  expandByDefault = true,
  schemaId = INVOICE,
): Promise<void> {
  const document = await parseProto({
    entry: 'api.proto',
    read: async (path) => ({ 'api.proto': SOURCE, 'legacy.proto': LEGACY })[path],
  });
  const options = { showExtensions: true };
  const { items, store } = await buildItems({
    type: 'grpc',
    document,
    basePath: '/docs',
    options,
    markdownParser: markdocParser,
  });
  const jotaiStore = createStore();
  jotaiStore.set(globalStoreAtom, {
    items,
    store,
    options: { ...normalizeOptions(options), markdownParser: markdocParser },
  });

  render(
    <MemoryRouter>
      <JotaiProvider store={jotaiStore}>
        <MarkdownAdapterProvider value={createMarkdocAdapter()}>
          <ItemIdContext.Provider value="invoice">
            <DeepLinkSectionContext.Provider
              value={section ? { t: section, schemaId: INVOICE } : null}
            >
              <SchemaView schemaId={schemaId} expandByDefault={expandByDefault} />
            </DeepLinkSectionContext.Provider>
          </ItemIdContext.Provider>
        </MarkdownAdapterProvider>
      </JotaiProvider>
    </MemoryRouter>,
  );
}

function fieldRow(name: string): HTMLElement {
  const row = screen
    .getAllByText(name)
    .find((element) => element.classList.contains('schema-name'))
    ?.closest<HTMLElement>('.schema-property-item');
  if (!row) throw new Error(`No field row for ${name}`);
  return row;
}

describe('SchemaView on a gRPC page', () => {
  afterEach(() => {
    window.location.hash = '';
  });

  it('labels fields with proto types and links the ones that have a page', async () => {
    await renderInvoice();

    expect(screen.getByText('int64')).toBeInTheDocument();
    expect(screen.getByText('map<string, int32>')).toBeInTheDocument();
    expect(screen.getByText('repeated')).toBeInTheDocument();
    expect(screen.getByText('Invoice.LineItem').closest('a')).toHaveAttribute(
      'href',
      '/docs/messages/acme.v1.invoice.lineitem',
    );
    expect(screen.getByText('Status').closest('a')).toHaveAttribute(
      'href',
      '/docs/enums/acme.v1.status',
    );
    // Well-known types have no page.
    expect(screen.getByText('google.protobuf.Timestamp').closest('a')).toBeNull();
  });

  it('prints enum values as a .proto writes them: one per line, without JSON quotes', async () => {
    await renderInvoice();

    const values = within(fieldRow('status')).getByTestId('schema-enum-values');
    expect(within(values).getByText('STATUS_UNSPECIFIED')).toBeInTheDocument();
    expect(within(values).getByText('STATUS_PAID')).toBeInTheDocument();
    expect(screen.queryByText('"STATUS_UNSPECIFIED"')).toBeNull();
    expect(values).toHaveStyleRule('display', 'grid');
    expect(values).toHaveStyleRule('grid-column', '2', { modifier: '& > :not(:first-child)' });
  });

  it('prints the values of an enum shown on its own without JSON quotes', async () => {
    await renderInvoice(undefined, true, STATUS);

    expect(screen.getByText('STATUS_UNSPECIFIED')).toBeInTheDocument();
    expect(screen.queryByText('"STATUS_UNSPECIFIED"')).toBeNull();
  });

  it('prints an enum default as a .proto writes it, and a string default with its quotes', async () => {
    await renderInvoice(undefined, true, LEGACY_MESSAGE);

    expect(within(fieldRow('tier')).getByText('Default:').nextSibling).toHaveTextContent(
      /^TIER_GOLD$/,
    );
    expect(within(fieldRow('note')).getByText('Default:').nextSibling).toHaveTextContent(
      /^"none"$/,
    );
  });

  it('counts the nested fields of a repeated message and of a map as fields', async () => {
    await renderInvoice(undefined, false);

    expect(within(fieldRow('items')).getByText('Show 2 fields')).toBeInTheDocument();
    expect(within(fieldRow('counts')).getByText('Show field')).toBeInTheDocument();
    expect(screen.queryByText(/propert|array/)).toBeNull();
  });

  it('shows one member of a oneof at a time', async () => {
    await renderInvoice();

    // A member's name is its switcher tab, plus its field row while it is the one shown.
    expect(screen.getByText('oneof payment')).toBeInTheDocument();
    expect(screen.getAllByText('card_token')).toHaveLength(2);
    expect(screen.getAllByText('iban')).toHaveLength(1);

    fireEvent.click(screen.getByText('iban'));

    expect(screen.getAllByText('iban')).toHaveLength(2);
    expect(screen.getAllByText('card_token')).toHaveLength(1);
  });

  it('shows the oneof member that a deep link points at', async () => {
    window.location.hash = '#invoice/t=request&path=iban';
    await renderInvoice('request');

    expect(screen.getAllByText('iban')).toHaveLength(2);
    expect(screen.getAllByText('card_token')).toHaveLength(1);
  });

  it('shows the oneof member that holds the field a deep link points at', async () => {
    window.location.hash = '#invoice/t=request&path=wallet/address';
    await renderInvoice('request');

    expect(screen.getAllByText('wallet')).toHaveLength(2);
    expect(screen.getByText('address')).toBeInTheDocument();
  });

  it.each([
    ['another page', '#refund/t=request&path=iban'],
    ['the other message of the method', '#invoice/t=response&path=iban'],
    ['a field whose name starts with a member name', '#invoice/t=request&path=ibans'],
  ])('keeps the first oneof member for a link to %s', async (_, hash) => {
    window.location.hash = hash;
    await renderInvoice('request');

    expect(screen.getAllByText('card_token')).toHaveLength(2);
    expect(screen.getAllByText('iban')).toHaveLength(1);
  });

  it('keeps the proto extensions out of the extensions list', async () => {
    await renderInvoice();

    expect(screen.queryByText(/proto-field-number|proto-oneof|proto-type/)).toBeNull();
  });
});
