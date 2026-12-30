import { expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';
import { MemoryRouter } from 'react-router';

import type { ItemContentNode } from '../../../../types/content.js';

import { globalStoreAtom } from '../../../../jotai/store.js';
import { nodeTypes, schemaKind } from '../../../../types/common.js';
import { normalizeOptions } from '../../../../options/normalizeOptions.js';
import { ParametersSection } from '../ParametersSection.js';

it('shows a parameter with an empty schema next to a typed one', () => {
  const jotaiStore = createStore();
  jotaiStore.set(globalStoreAtom, {
    items: [],
    store: {
      schemaStore: {
        typed: { id: 'typed', kind: schemaKind.JSON_SCHEMA, data: { type: 'integer' } },
        empty: { id: 'empty', kind: schemaKind.JSON_SCHEMA, data: {} },
      },
      exampleStore: {},
      securitySchemeStore: {},
    },
    options: normalizeOptions({
      specType: 'openapi',
      downloadUrls: [],
      metadata: {},
      basePath: '',
    }),
  });
  const node: ItemContentNode = {
    nodeType: nodeTypes.ITEM,
    variant: 'query',
    parameters: [
      { name: 'limit', in: 'query', schemaId: 'typed' },
      { name: 'filter', in: 'query', schemaId: 'empty' },
    ],
  };

  const { getByText } = render(
    <MemoryRouter>
      <JotaiProvider store={jotaiStore}>
        <ParametersSection node={node} />
      </JotaiProvider>
    </MemoryRouter>,
  );

  expect(getByText('limit')).toBeTruthy();
  expect(getByText('integer')).toBeTruthy();
  expect(getByText('filter')).toBeTruthy();
  expect(getByText('any')).toBeTruthy();
});
