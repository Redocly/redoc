import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { createThemeHooksStub } from '@redocly/theme/testing';

import type { Fixture } from '../../__tests__/harness.js';

import { graphqlFixture, renderWithFixture } from '../../__tests__/harness.js';
import { GraphQLTypeViewByName } from '../GraphQLTypeView.js';

vi.mock('@redocly/theme/core/hooks/use-theme-hooks', () => ({
  useThemeHooks: () => createThemeHooksStub(),
}));

let fixture: Fixture;

beforeAll(() => {
  fixture = graphqlFixture(
    `
      directive @cost(weight: Int!) on FIELD_DEFINITION
      directive @tag(name: String!) on FIELD_DEFINITION

      type Thread {
        messages: [String] @cost(weight: 1) @tag(name: "public")
      }

      type Query {
        tag: String
      }
    `,
    {
      menu: {
        groups: [
          { name: 'Directives', directives: { includeByName: ['cost', 'tag'] } },
          { name: 'Queries', queries: { includeByName: ['tag'] } },
        ],
      },
    },
  );
});

afterEach(() => {
  cleanup();
});

const renderFields = (pages: Fixture['items']) =>
  renderWithFixture(<GraphQLTypeViewByName typeName="Thread" fieldExpandLevel={0} />, {
    ...fixture,
    items: pages,
  });

describe('directives in a field row', () => {
  it('shows each directive with its arguments on its own line', () => {
    renderFields(fixture.items);

    expect(screen.getAllByText(/^@/).map((name) => name.closest('div')?.textContent)).toEqual([
      '@cost weight: 1',
      '@tag name: "public"',
    ]);
  });

  it('marks the name and the arguments translate="no"', () => {
    renderFields(fixture.items);

    for (const text of ['@tag', 'name: "public"']) {
      expect(screen.getByText(text).closest('[translate="no"]')).toBeInTheDocument();
    }
  });

  it('links a directive to the page of its definition, not to a query with the same name', () => {
    renderFields(fixture.items);

    expect(screen.getByRole('link', { name: '@tag' })).toHaveAttribute('href', '/directives/tag');
  });

  it('shows a directive whose definition has no page without a link', () => {
    renderFields([]);

    expect(screen.getByText('@tag')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '@tag' })).not.toBeInTheDocument();
  });
});
