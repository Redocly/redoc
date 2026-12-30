import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';
import { MemoryRouter } from 'react-router';

import type { ItemContentNode, ParameterData } from '../../../../types/content.js';
import type { ApiStore } from '../../../../types/store.js';

import { globalStoreAtom } from '../../../../jotai/store.js';
import { nodeTypes, schemaKind } from '../../../../types/common.js';
import { normalizeOptions } from '../../../../options/normalizeOptions.js';
import { ParametersSection } from '../ParametersSection.js';

function renderParameter(parameter: Partial<ParameterData>) {
  const jotaiStore = createStore();
  const store: ApiStore = {
    schemaStore: {
      'schema-1': {
        id: 'schema-1',
        kind: schemaKind.JSON_SCHEMA,
        data: { type: 'string', examples: ['LIST-VALUE'] },
      },
    },
    exampleStore: {},
    securitySchemeStore: {},
  };
  jotaiStore.set(globalStoreAtom, {
    items: [],
    store,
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
    parameters: [{ name: 'trace', in: 'query', schemaId: 'schema-1', ...parameter }],
  };

  return render(
    <MemoryRouter>
      <JotaiProvider store={jotaiStore}>
        <ParametersSection node={node} />
      </JotaiProvider>
    </MemoryRouter>,
  );
}

describe('ParametersSection named examples', () => {
  it('shows a parameter with an empty examples map like one without named examples', () => {
    const withoutMap = renderParameter({}).container.innerHTML;
    const withEmptyMap = renderParameter({ examples: {} }).container.innerHTML;

    expect(withoutMap).toContain('LIST-VALUE');
    expect(withEmptyMap).toBe(withoutMap);
  });

  it('writes each named example in the style of the parameter', () => {
    const { container } = renderParameter({
      style: 'deepObject',
      examples: {
        rock: { value: { category: { genre: 'rock' } } },
        jazz: { value: { category: { genre: 'jazz' } } },
      },
    });

    expect(container.textContent).toContain('trace[category][genre]=rock');
    expect(container.textContent).toContain('trace[category][genre]=jazz');
  });
});
