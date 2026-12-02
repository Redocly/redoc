import { describe, it, expect } from 'vitest';
import { renderToString } from 'react-dom/server';
import { useAtomValue } from 'jotai';
import { LayoutVariant } from '@redocly/config';

import type { ApiItem, ApiStore } from '../../types/store.js';
import type { RawApiDocsOptions } from '../../types/options.js';

import { withStoreProvider } from '../withStoreProvider.js';
import { globalItemsAtom } from '../../jotai/store.js';
import { layoutAtom } from '../../jotai/app.js';

const EMPTY_STORE: ApiStore = { schemaStore: {}, exampleStore: {}, securitySchemeStore: {} };
const TWO_ITEMS = [{ id: 'one' }, { id: 'two' }] as unknown as ApiItem[];

type InspectorProps = {
  items: ApiItem[];
  store: ApiStore;
  options: RawApiDocsOptions;
  layout?: LayoutVariant;
};

function Inspector(_props: InspectorProps) {
  const items = useAtomValue(globalItemsAtom);
  const layout = useAtomValue(layoutAtom);
  return <span>{`${items.length}:${layout}`}</span>;
}

const Wrapped = withStoreProvider(Inspector);

describe('withStoreProvider first render', () => {
  it('gives the server render, where no effect runs, the seeded items and layout', () => {
    const html = renderToString(
      <Wrapped
        items={TWO_ITEMS}
        store={EMPTY_STORE}
        options={{ specType: 'openapi' } as RawApiDocsOptions}
        layout={LayoutVariant.STACKED}
      />,
    );

    expect(html).toContain(`2:${LayoutVariant.STACKED}`);
  });
});
