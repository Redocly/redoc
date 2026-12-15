import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createStore } from 'jotai';
import '@testing-library/jest-dom/vitest';

import type { PayloadExamplesPanelItem } from '../../../../types/content.js';

import { activeMediaTypeAtom } from '../../../../jotai/app.js';
import { itemStoreAtom } from '../../../../jotai/itemStore.js';
import { options, renderWithFixture } from '../../../__tests__/harness.js';
import { PayloadExampleItem } from '../PayloadExampleItem.js';

const ITEM_ID = 'test/channel';

const exampleStore = Object.fromEntries(
  [
    ['json-1', 'Json first'],
    ['json-2', 'Json second'],
    ['xml-1', 'Xml first'],
    ['xml-2', 'Xml second'],
  ].map(([id, summary]) => [id, { id, key: id, summary, value: { id } }]),
);

const node: PayloadExamplesPanelItem = {
  kind: 'payload',
  examples: [],
  mediaTypeSchemas: {
    'application/json': { exampleIds: ['json-1', 'json-2'] },
    'application/xml': { exampleIds: ['xml-1', 'xml-2'] },
  },
};

afterEach(() => {
  cleanup();
});

function renderItem() {
  const store = createStore();
  store.set(activeMediaTypeAtom, 'application/json');
  return renderWithFixture(
    <PayloadExampleItem node={node} />,
    {
      items: [],
      store: { schemaStore: {}, exampleStore, securitySchemeStore: {} },
      options: options('openapi', { specType: 'asyncapi' }),
    },
    { itemId: ITEM_ID, store },
  );
}

function pick(buttonName: string, label: string): void {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`${buttonName}$`) }));
  const item = screen.getAllByText(label).find((el) => el.closest('[role="menuitem"]'));
  if (!item) throw new Error(`Menu item "${label}" not found`);
  fireEvent.click(item);
}

describe('PayloadExampleItem example selection', () => {
  it('restores the picked example after switching media type and back', () => {
    const { container } = renderItem();
    pick('Example', 'Json second');
    pick('Payload media type', 'application/xml');
    pick('Payload media type', 'application/json');

    expect(within(container).getByRole('button', { name: /Example$/ })).toHaveTextContent(
      'Json second',
    );
  });

  it('keeps its pick out of the shared example selection of the item', () => {
    const { jotaiStore } = renderItem();
    pick('Example', 'Json second');

    expect(jotaiStore.get(itemStoreAtom(ITEM_ID)).activeExampleKey).toBe('');
  });
});
