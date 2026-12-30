import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createStore, Provider } from 'jotai';

import type { ReactElement } from 'react';
import type { ChannelAddressNode, ItemContentNode } from '../../types/content.js';
import type { ApiDocsOptions } from '../../types/options.js';
import type { ApiStore } from '../../types/store.js';

import { globalStoreAtom } from '../../jotai/store.js';
import { graphqlTypeEntryId } from '../../types/graphql-store.js';
import { ChannelAddressItem } from '../ChannelAddressItem.js';
import { GraphQLEnumEmbedded } from '../graphql/GraphQLEnumEmbedded.js';
import { ValuesSection } from '../ItemContent/sections/ValuesSection.js';

function renderWithStore(ui: ReactElement, schemaStore: Record<string, unknown> = {}): void {
  const store = createStore();
  store.set(globalStoreAtom, {
    items: [],
    store: { specType: 'graphql', schemaStore } as unknown as ApiStore,
    options: {} as ApiDocsOptions,
  });
  render(<Provider store={store}>{ui}</Provider>);
}

describe('translate markers', () => {
  it('covers the channel address, and not the label before it', () => {
    renderWithStore(
      <ChannelAddressItem node={{ address: 'cafe.orders.placed' } as ChannelAddressNode} />,
    );

    expect(screen.getByText('cafe.orders.placed')).toHaveAttribute('translate', 'no');
    expect(screen.getByText(/name:/).closest('[translate]')).toBeNull();
  });

  it('covers the value names of an enum page, and not the descriptions', () => {
    renderWithStore(
      <ValuesSection
        node={
          {
            values: [{ name: 'IN_STOCK', description: 'Ready to ship', deprecated: true }],
          } as ItemContentNode
        }
      />,
    );

    expect(screen.getByText('IN_STOCK')).toHaveAttribute('translate', 'no');
    expect(screen.getByText('Ready to ship').closest('[translate]')).toBeNull();
    expect(screen.getByText('deprecated').closest('[translate]')).toBeNull();
  });

  it('covers the values of an embedded GraphQL enum, and not the descriptions', () => {
    renderWithStore(<GraphQLEnumEmbedded name="Stock" />, {
      [graphqlTypeEntryId('Stock')]: {
        data: {
          variant: 'enum',
          enumValues: [{ name: 'IN_STOCK', description: 'Ready to ship' }],
        },
      },
    });

    expect(screen.getByText('IN_STOCK')).toHaveAttribute('translate', 'no');
    expect(screen.getByText('Ready to ship').closest('[translate]')).toBeNull();
  });
});
