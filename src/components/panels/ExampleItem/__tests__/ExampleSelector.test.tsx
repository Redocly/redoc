import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';

import type { OpenAPIDefinition } from '../../../../types/openapi.js';

import { processOpenApiDocument } from '../../../../adapters/openapi/index.js';
import { globalStoreAtom } from '../../../../jotai/store.js';
import { normalizeOptions } from '../../../../options/normalizeOptions.js';
import { markdocParser } from '../../../markdoc/markdocParser.js';
import { ExampleSelector } from '../selectors.js';

const options = {
  ...normalizeOptions({ specType: 'openapi', downloadUrls: [], metadata: {} }),
  markdownParser: markdocParser,
};

async function renderSelectorFor(mediaType: Record<string, unknown>) {
  const document = {
    openapi: '3.1.0',
    info: { title: 'T', version: '1' },
    paths: {
      '/cart': {
        get: {
          responses: {
            '200': { description: 'ok', content: { 'application/json': mediaType } },
          },
        },
      },
    },
  } as unknown as OpenAPIDefinition;
  const { items, store } = await processOpenApiDocument({
    type: 'openapi',
    document,
    basePath: '/api',
    options,
  });
  const exampleIds = Object.keys(store.exampleStore);
  const jotaiStore = createStore();
  jotaiStore.set(globalStoreAtom, { items, store, options });

  return render(
    <JotaiProvider store={jotaiStore}>
      <ExampleSelector exampleIds={exampleIds} selectedIdx={0} onSelect={() => {}} />
    </JotaiProvider>,
  );
}

describe('ExampleSelector with a single example', () => {
  it.each([
    ['name', { 'Cart cleared': { value: {} } }, 'Cart cleared'],
    ['summary', { cleared: { summary: 'All items deleted', value: {} } }, 'All items deleted'],
  ])('shows the %s of the only `examples` entry', async (_case, examples, label) => {
    const { getByRole } = await renderSelectorFor({ examples });
    const select = getByRole('combobox', { name: 'Example' }) as HTMLSelectElement;

    expect(select.disabled).toBe(true);
    expect(select.value).toBe(label);
    expect(select.title).toBe(label);
  });

  it('shows nothing for the singular `example`', async () => {
    const { container } = await renderSelectorFor({ example: { id: 1 } });

    expect(container.innerHTML).toBe('');
  });
});
