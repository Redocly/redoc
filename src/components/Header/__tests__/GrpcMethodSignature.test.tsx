import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';
import { MemoryRouter } from 'react-router';
import 'jest-styled-components';

import type { GrpcCallKind } from '../../../types/proto.js';

import { globalStoreAtom } from '../../../jotai/store.js';
import { buildItems } from '../../../adapters/build.js';
import { parseProto } from '../../../services/proto/index.js';
import { normalizeOptions } from '../../../options/normalizeOptions.js';
import { markdocParser } from '../../markdoc/markdocParser.js';
import { GrpcMethodSignature } from '../GrpcMethodSignature.js';

const SOURCE = `
syntax = "proto3";
package acme.v1;

import "google/protobuf/empty.proto";

message Invoice {
  int64 amount = 1;
}

service Billing {
  rpc Watch(google.protobuf.Empty) returns (stream Invoice);
}
`;

async function renderWithDefinition(): Promise<void> {
  const document = await parseProto({
    entry: 'api.proto',
    read: async (path) => (path === 'api.proto' ? SOURCE : undefined),
  });
  const { items, store } = await buildItems({
    type: 'grpc',
    document,
    basePath: '/docs',
    options: {},
    markdownParser: markdocParser,
  });
  const jotaiStore = createStore();
  jotaiStore.set(globalStoreAtom, {
    items,
    store,
    options: { ...normalizeOptions({}), markdownParser: markdocParser },
  });

  render(
    <MemoryRouter>
      <JotaiProvider store={jotaiStore}>
        <GrpcMethodSignature
          name="Watch"
          signature={{
            kind: 'server-stream',
            request: 'google.protobuf.Empty',
            response: 'acme.v1.Invoice',
          }}
        />
      </JotaiProvider>
    </MemoryRouter>,
  );
}

describe('GrpcMethodSignature', () => {
  it.each<[GrpcCallKind, string]>([
    ['unary', 'rpc Get(GetRequest) returns (GetReply)'],
    ['server-stream', 'rpc Get(GetRequest) returns (stream GetReply)'],
    ['client-stream', 'rpc Get(stream GetRequest) returns (GetReply)'],
    ['bidi-stream', 'rpc Get(stream GetRequest) returns (stream GetReply)'],
  ])('a %s signature is the rpc line of the .proto, every space in an element', (kind, text) => {
    render(
      <GrpcMethodSignature
        name="Get"
        signature={{ kind, request: 'GetRequest', response: 'GetReply' }}
      />,
    );
    const signature = screen.getByTestId('grpc-method-signature');
    const textNextToElements = [signature, ...signature.querySelectorAll('*')]
      .filter((element) => element.children.length > 0)
      .flatMap((element) => Array.from(element.childNodes))
      .filter((node) => node.nodeType === Node.TEXT_NODE);

    expect(signature.textContent).toBe(text);
    expect(textNextToElements).toEqual([]);
  });

  it('draws the rpc and returns keywords in the description colour, which meets WCAG AA', () => {
    render(
      <GrpcMethodSignature
        name="Get"
        signature={{ kind: 'unary', request: 'GetRequest', response: 'GetReply' }}
      />,
    );

    for (const keyword of ['rpc', 'returns']) {
      expect(screen.getByText(keyword)).toHaveStyleRule('color', 'var(--text-color-description)');
    }
  });

  it('links message names to their pages and leaves well-known types as text', async () => {
    await renderWithDefinition();

    expect(screen.getByText('Invoice').closest('a')).toHaveAttribute(
      'href',
      '/docs/messages/acme.v1.invoice',
    );
    expect(screen.getByText('google.protobuf.Empty').closest('a')).toBeNull();
  });
});
