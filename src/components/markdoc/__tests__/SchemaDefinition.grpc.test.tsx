import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { MemoryRouter } from 'react-router';
import '@testing-library/jest-dom/vitest';

import { globalStoreAtom } from '../../../jotai/store.js';
import { normalizeOptions } from '../../../options/normalizeOptions.js';
import { buildItems } from '../../../adapters/build.js';
import { parseProto } from '../../../services/proto/index.js';
import { MarkdownAdapterProvider } from '../../../contexts/markdownAdapter.js';
import { createMarkdocAdapter } from '../markdocAdapter.js';
import { markdocParser } from '../markdocParser.js';
import { SchemaDefinition } from '../SchemaDefinition.js';

const FIXTURES = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../adapters/grpc/__tests__/fixtures',
);
const BASE_PATH = '/docs/grpc';

const readFixture = (path: string) => readFile(join(FIXTURES, path), 'utf8').catch(() => undefined);

async function renderMessage(fullName: string, source?: string) {
  const document = await parseProto({
    entry: source ? 'api.proto' : 'test-grpc.proto',
    read: source ? async (path) => (path === 'api.proto' ? source : undefined) : readFixture,
  });
  const { items, store } = await buildItems({
    type: 'grpc',
    document,
    basePath: BASE_PATH,
    options: {},
    markdownParser: markdocParser,
  });
  const jotaiStore = createStore();
  jotaiStore.set(globalStoreAtom, {
    items,
    store,
    options: normalizeOptions({ specType: 'grpc', basePath: BASE_PATH }),
  });

  render(
    <MemoryRouter>
      <Provider store={jotaiStore}>
        <MarkdownAdapterProvider value={createMarkdocAdapter()}>
          <SchemaDefinition schemaRef={`#/components/schemas/${fullName}`} />
        </MarkdownAdapterProvider>
      </Provider>
    </MemoryRouter>,
  );
}

describe('SchemaDefinition of a gRPC message', () => {
  it('lists the methods and fields that use the message below its sample, linked to their pages', async () => {
    await renderMessage('example.HelloRequest');

    const panelTitles = screen
      .getAllByText(/^(Message sample|Referenced in .+)$/)
      .map((title) => title.textContent);
    expect(panelTitles).toEqual(['Message sample', 'Referenced in 3 methods and 1 field']);

    const references = screen.getByText(/^Referenced in/).closest('.panel-api-docs') as HTMLElement;
    expect(
      within(references)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual([
      'GreeterService.SayHello',
      'request',
      'GreeterService.SayHelloStream',
      'request',
      'GreeterService.SayHelloToAll',
      'request',
      'UserListResponse',
      'user_profiles',
    ]);
    expect(within(references).getByRole('link', { name: 'user_profiles' })).toHaveAttribute(
      'href',
      '/docs/grpc/messages/example.userlistresponse#messages/example.userlistresponse/path=user_profiles',
    );
  });

  it('shows no Referenced in panel for a message nothing uses', async () => {
    await renderMessage(
      'acme.v1.Unused',
      `syntax = "proto3";
package acme.v1;
service Things { rpc Get(Thing) returns (Thing); }
message Thing { string id = 1; }
message Unused { string id = 1; }
`,
    );

    expect(screen.getByText('Message sample')).toBeInTheDocument();
    expect(screen.queryByText(/^Referenced in/)).not.toBeInTheDocument();
  });
});
