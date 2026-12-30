import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { createThemeHooksStub } from '@redocly/theme/testing';

import type { ItemContentNode } from '../../../../types/content.js';

import { nodeTypes } from '../../../../types/common.js';
import { graphqlFixture, renderWithFixture } from '../../../__tests__/harness.js';
import { ItemContentRenderer } from '../../../ItemContent/ItemContentRenderer.js';

vi.mock('@redocly/theme/core/hooks/use-theme-hooks', () => ({
  useThemeHooks: () => createThemeHooksStub(),
}));

afterEach(() => {
  cleanup();
});

describe('AppliedDirectivesSection', () => {
  it('lists the directives of the operation, not of a query with the same name', () => {
    const fixture = graphqlFixture(`
      directive @cost(weight: Int!) on FIELD_DEFINITION
      directive @tag(name: String!) on FIELD_DEFINITION

      type Mutation {
        archiveThread(id: ID!): Boolean @cost(weight: 5) @tag(name: "public")
      }

      type Query {
        archiveThread: String @cost(weight: 1)
      }
    `);
    const node: ItemContentNode = {
      nodeType: nodeTypes.ITEM,
      variant: 'applied-directives',
      graphqlTypeName: 'Mutation',
      graphqlFieldName: 'archiveThread',
      graphqlOperationType: 'mutation',
    };

    renderWithFixture(<ItemContentRenderer node={node} />, fixture);

    expect(screen.getAllByText(/^@/).map((name) => name.closest('div')?.textContent)).toEqual([
      '@cost weight: 5',
      '@tag name: "public"',
    ]);
  });
});
