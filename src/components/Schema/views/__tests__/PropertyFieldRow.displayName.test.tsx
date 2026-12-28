import { expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { MemoryRouter } from 'react-router';

import type { GlobalStoreAtom } from '../../../../jotai/store.js';

import { globalStoreAtom } from '../../../../jotai/store.js';
import { normalizeOptions } from '../../../../options/normalizeOptions.js';
import { DeepLinkSectionContext, ItemIdContext } from '../../../../hooks/useDeepLinkSection.js';
import { PropertyFieldRow } from '../PropertyFieldRow.js';

const LABEL = '<"prepare" | "publish">';

function renderRow(displayName?: string) {
  const jotaiStore = createStore();
  jotaiStore.set(globalStoreAtom, {
    items: [],
    store: {
      schemaStore: {},
      exampleStore: {},
      securitySchemeStore: {},
    } as GlobalStoreAtom['store'],
    options: normalizeOptions({
      specType: 'openapi',
      downloadUrls: [],
      metadata: {},
      basePath: '',
    }),
  });

  const { container, unmount } = render(
    <MemoryRouter>
      <Provider store={jotaiStore}>
        <ItemIdContext.Provider value="tasks/create">
          <DeepLinkSectionContext.Provider value={{ t: 'request' }}>
            <PropertyFieldRow
              name="<property name>"
              property={{
                type: 'object',
                displayName,
                isAdditionalProperty: true,
                properties: { note: { type: 'string' } },
              }}
              level={2}
              fieldParentsName={['steps']}
            />
          </DeepLinkSectionContext.Provider>
        </ItemIdContext.Provider>
      </Provider>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { expanded: false }));
  const ids = [...container.querySelectorAll('.schema-property-item')].map((row) => row.id);
  const labels = screen.queryAllByText(LABEL).length;
  unmount();
  return { ids, labels };
}

it('shows displayName once and leaves it out of the links of the row and its nested fields', () => {
  const { ids, labels } = renderRow(LABEL);

  expect(labels).toBe(1);
  expect(ids).toEqual([
    'tasks/create/t=request&path=steps/<property name>',
    'tasks/create/t=request&path=steps/<property name>/note',
  ]);
  expect(renderRow()).toEqual({ ids, labels: 0 });
});
