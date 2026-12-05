import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';
import { MemoryRouter } from 'react-router';

import type { ItemContentNode } from '../../../../types/content.js';
import type { ApiStore } from '../../../../types/store.js';

import { globalStoreAtom } from '../../../../jotai/store.js';
import { nodeTypes, schemaKind } from '../../../../types/common.js';
import { normalizeOptions } from '../../../../options/normalizeOptions.js';
import { ParametersSection } from '../ParametersSection.js';

function renderParameter(serializationMime?: string) {
  const jotaiStore = createStore();
  const options = normalizeOptions({
    specType: 'openapi',
    downloadUrls: [],
    metadata: {},
    maxDisplayedEnumValues: 10,
    basePath: '',
  });
  const store: ApiStore = {
    schemaStore: {
      'schema-1': { id: 'schema-1', kind: schemaKind.JSON_SCHEMA, data: { type: 'string' } },
    },
    exampleStore: {},
    securitySchemeStore: {},
  };
  jotaiStore.set(globalStoreAtom, { items: [], store, options });

  const node: ItemContentNode = {
    nodeType: nodeTypes.ITEM,
    variant: 'query',
    parameters: [{ name: 'filter', in: 'query', schemaId: 'schema-1', serializationMime }],
  };

  return render(
    <MemoryRouter>
      <JotaiProvider store={jotaiStore}>
        <ParametersSection node={node} />
      </JotaiProvider>
    </MemoryRouter>,
  );
}

describe('ParametersSection media type', () => {
  it('shows the media type of a parameter described by `content`', () => {
    const { getByText } = renderParameter('application/vnd.filter+json');

    expect(getByText('Content type:')).toBeTruthy();
    expect(getByText('application/vnd.filter+json')).toBeTruthy();
  });

  it('shows none for a parameter described by `schema`', () => {
    const { queryByText } = renderParameter();

    expect(queryByText('Content type:')).toBeNull();
  });
});
