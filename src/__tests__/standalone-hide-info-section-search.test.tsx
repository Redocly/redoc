import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import type { RawApiDocsOptions } from '../types/options.js';

import RedoclyApiDocsStandalone from '../RedoclyApiDocsStandalone.js';
import { buildItems } from '../adapters/build.js';
import { markdocParser } from '../components/markdoc/markdocParser.js';

const OPTIONS = { specType: 'openapi' } as RawApiDocsOptions;

async function searchFor(query: string, hideInfoSection: boolean): Promise<HTMLElement> {
  const { items, store } = await buildItems({
    type: 'openapi',
    document: {
      openapi: '3.1.0',
      info: { title: 'Zanzibar Cafe', version: '1.0' },
      tags: [{ name: 'Orders' }],
      paths: { '/orders': { get: { tags: ['Orders'], summary: 'List orders', responses: {} } } },
    },
    basePath: '/',
    options: OPTIONS,
    markdownParser: markdocParser,
  });
  await act(async () => {
    render(
      <RedoclyApiDocsStandalone
        items={items}
        store={store}
        basePath="/"
        options={{ ...OPTIONS, hideInfoSection }}
        telemetryConfig={{ disabled: true }}
      />,
    );
  });
  fireEvent.click(screen.getByTestId('search-trigger'));
  fireEvent.change(await screen.findByPlaceholderText('Search docs...'), {
    target: { value: query },
  });
  return screen.getByTestId('search-dialog');
}

afterEach(() => {
  cleanup();
});

describe('standalone search with hideInfoSection', () => {
  it('finds the API itself only when the overview is shown', async () => {
    const shown = await searchFor('Zanzibar', false);
    await waitFor(() => expect(shown).toHaveTextContent('Zanzibar Cafe'));
    cleanup();

    const hidden = await searchFor('Zanzibar', true);
    await waitFor(() => expect(hidden).toHaveTextContent('No results'));
  });

  it('still finds the operations', async () => {
    const hidden = await searchFor('orders', true);
    await waitFor(() => expect(hidden).toHaveTextContent('List orders'));
  });
});
