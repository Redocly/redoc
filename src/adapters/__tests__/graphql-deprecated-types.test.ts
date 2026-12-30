import { parse as parseGraphQL } from 'graphql';
import { describe, it, expect } from 'vitest';

import type { ApiItem } from '../../types/store.js';
import type { ContainerNode, HeaderNode } from '../../types/content.js';

import { processGraphqlDocument } from '../graphql/index.js';
import { collectAllItems } from './utils.js';
import { normalizeOptions } from '../../options/normalizeOptions.js';
import { markdocParser } from '../../components/markdoc/markdocParser.js';

const document = parseGraphQL(`
  type Query {
    current: Current
  }
  type Retired {
    a: String @deprecated
    b: Int @deprecated
  }
  interface RetiredShape {
    id: ID @deprecated
  }
  input RetiredFilter {
    q: String @deprecated
  }
  enum RetiredMood {
    HAPPY @deprecated
  }
  type Current {
    a: String @deprecated
    b: Int
  }
  type BlankReason {
    a: String @deprecated(reason: "")
  }
  type Empty
`);

function buildItems(processContent: boolean): ApiItem[] {
  const { items } = processGraphqlDocument({
    type: 'graphql',
    document,
    basePath: 'graphql',
    options: { ...normalizeOptions({ specType: 'graphql' }), markdownParser: markdocParser },
    processContent,
  });
  return collectAllItems(items);
}

const navItems = buildItems(false);
const pageItems = buildItems(true);

function findItem(items: ApiItem[], name: string): ApiItem {
  const item = items.find(({ label }) => label === name);
  if (!item) throw new Error(`No item for ${name}`);
  return item;
}

function deprecatedFlags(name: string) {
  const { content } = findItem(pageItems, name);
  const container = content?.children[0] as ContainerNode | undefined;
  const header = container?.children[0] as HeaderNode | undefined;
  return {
    sidebar: findItem(navItems, name).deprecated,
    heading: header?.graphqlDeprecated,
    search: content?.meta?.deprecated,
  };
}

describe('GraphQL type deprecation', () => {
  it.each(['Retired', 'RetiredShape', 'RetiredFilter', 'RetiredMood'])(
    'marks %s, whose every field or value is deprecated',
    (name) => {
      expect(deprecatedFlags(name)).toEqual({ sidebar: true, heading: true, search: true });
    },
  );

  it.each([
    ['one of its fields is not deprecated', 'Current'],
    ['a deprecation reason is empty', 'BlankReason'],
    ['it has no fields', 'Empty'],
  ])('does not mark a type when %s', (_rule, name) => {
    expect(deprecatedFlags(name)).toEqual({});
  });
});
