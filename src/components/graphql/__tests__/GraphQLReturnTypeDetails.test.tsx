import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import 'jest-styled-components';
import { MemoryRouter } from 'react-router';

import type * as Jotai from 'jotai';
import type { GraphqlTypeRef } from '../../../types/graphql-store.js';

import { GraphQLReturnTypeDetails } from '../GraphQLReturnTypeDetails.js';

const mocks = vi.hoisted(() => ({
  graphqlTypeSlugMapAtom: Symbol('graphqlTypeSlugMapAtom'),
  useAtomValue: vi.fn(),
  normalizeUrl: vi.fn((value: string) => `/n${value}`),
}));

vi.mock('jotai', async (importOriginal) => {
  const jotai = await importOriginal<typeof Jotai>();
  return {
    ...jotai,
    useAtomValue: (...args: unknown[]) => mocks.useAtomValue(...args),
  };
});

vi.mock('../../../jotai/graphql.js', () => ({
  graphqlTypeSlugMapAtom: mocks.graphqlTypeSlugMapAtom,
}));

vi.mock('../../../hooks/useNormalizeUrl.js', () => ({
  useNavigationUrlNormalizer: () => mocks.normalizeUrl,
}));

vi.mock('../../../hooks/useTranslate.js', () => ({
  useSpecTranslate: () => (_key: string, defaultValue: string) => defaultValue,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function typeRef(name: string): GraphqlTypeRef {
  return { display: name, name, isList: false, isNonNull: false, isListNonNull: false };
}

function listTypeRef(
  display: string,
  name: string,
  flags: Pick<GraphqlTypeRef, 'isNonNull' | 'isListNonNull'>,
): GraphqlTypeRef {
  return { display, name, isList: true, ...flags };
}

describe('GraphQLReturnTypeDetails', () => {
  it('renders a link when the type has a slug', () => {
    mocks.useAtomValue.mockImplementation((atom: unknown) => {
      if (atom === mocks.graphqlTypeSlugMapAtom) return { User: '/types/user' };
      return undefined;
    });

    render(
      <MemoryRouter>
        <GraphQLReturnTypeDetails typeRef={typeRef('User')} />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'User' })).toHaveAttribute('href', '/n/types/user');
  });

  it('underlines the type link at rest, so it stays distinguishable from the non-null label next to it', () => {
    mocks.useAtomValue.mockImplementation((atom: unknown) => {
      if (atom === mocks.graphqlTypeSlugMapAtom) return { User: '/types/user' };
      return undefined;
    });

    render(
      <MemoryRouter>
        <GraphQLReturnTypeDetails typeRef={{ ...typeRef('User'), display: 'User!' }} />
      </MemoryRouter>,
    );

    expect(screen.getByText('non-null')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'User!' })).toHaveStyleRule(
      'text-decoration',
      'var(--link-decoration, underline)',
    );
  });

  it('keeps a space between the type and the deprecated label', () => {
    mocks.useAtomValue.mockReturnValue({});

    render(<GraphQLReturnTypeDetails typeRef={typeRef('String')} deprecated />);

    expect(screen.getByTestId('deprecated')).toHaveStyleRule(
      'margin-left',
      'var(--spacing-xxs, 4px)',
    );
  });

  it('renders plain text without a link when the type has no slug (hidden built-in scalar)', () => {
    mocks.useAtomValue.mockImplementation((atom: unknown) => {
      if (atom === mocks.graphqlTypeSlugMapAtom) return {};
      return undefined;
    });

    render(
      <MemoryRouter>
        <GraphQLReturnTypeDetails typeRef={typeRef('String')} />
      </MemoryRouter>,
    );

    expect(screen.getByText('String')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it.each([
    {
      display: '[String!]',
      typeRef: listTypeRef('[String!]', 'String', { isNonNull: true, isListNonNull: false }),
      nonNull: false,
    },
    {
      display: '[String!]!',
      typeRef: listTypeRef('[String!]!', 'String', { isNonNull: true, isListNonNull: true }),
      nonNull: true,
    },
    {
      display: '[[Int!]!]!',
      typeRef: listTypeRef('[[Int!]!]!', 'Int', { isNonNull: true, isListNonNull: true }),
      nonNull: true,
    },
  ])('renders $display with non-null label: $nonNull', ({ display, typeRef, nonNull }) => {
    mocks.useAtomValue.mockImplementation((atom: unknown) => {
      if (atom === mocks.graphqlTypeSlugMapAtom) return {};
      return undefined;
    });

    render(
      <MemoryRouter>
        <GraphQLReturnTypeDetails typeRef={typeRef} />
      </MemoryRouter>,
    );

    expect(screen.getByText(display)).toBeInTheDocument();
    expect(screen.queryByText('non-null') !== null).toBe(nonNull);
  });
});
