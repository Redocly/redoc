import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';
import { MemoryRouter } from 'react-router';

import type { GlobalStoreAtom } from '../../../jotai/store.js';

import { globalStoreAtom } from '../../../jotai/store.js';
import { normalizeOptions } from '../../../options/normalizeOptions.js';
import { MarkdownAdapterProvider } from '../../../contexts/markdownAdapter.js';
import { createMarkdocAdapter } from '../../markdoc/markdocAdapter.js';
import type * as SchemaService from '../../../services/schema/index.js';
import { processSchema } from '../../../services/schema/index.js';
import { SchemaView } from '../SchemaView.js';

vi.mock('../../../services/schema/index.js', async (importOriginal) => {
  const original = await importOriginal<typeof SchemaService>();
  return { ...original, processSchema: vi.fn(original.processSchema) };
});

const store = {
  schemaStore: {
    'components/schemas/Cup': {
      data: { type: 'object', properties: { size: { type: 'string' } } },
    },
    'components/schemas/Lid': {
      data: { type: 'object', properties: { color: { type: 'string' } } },
    },
  },
  exampleStore: {},
  securitySchemeStore: {},
} as unknown as GlobalStoreAtom['store'];

describe('SchemaView document', () => {
  it('gives every schema panel of a page the same document object', () => {
    const jotaiStore = createStore();
    jotaiStore.set(globalStoreAtom, {
      items: [],
      store,
      options: normalizeOptions({ specType: 'openapi' }),
    });

    render(
      <MemoryRouter>
        <JotaiProvider store={jotaiStore}>
          <MarkdownAdapterProvider value={createMarkdocAdapter()}>
            <SchemaView schemaId="components/schemas/Cup" />
            <SchemaView schemaId="components/schemas/Lid" />
          </MarkdownAdapterProvider>
        </JotaiProvider>
      </MemoryRouter>,
    );

    const documents = vi.mocked(processSchema).mock.calls.map(([, document]) => document);
    expect(documents).toHaveLength(2);
    expect(documents[1]).toBe(documents[0]);
  });
});
