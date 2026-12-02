import { parse } from 'graphql';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ApiItem } from '../../types/store.js';

import { buildItems } from '../build.js';
import { collectAllItems } from './utils.js';
import { markdocParser } from '../../components/markdoc/markdocParser.js';

const build = (sdl: string) =>
  buildItems({
    type: 'graphql',
    document: parse(sdl),
    basePath: '/',
    options: { specType: 'graphql', downloadUrls: [], metadata: {} },
    markdownParser: markdocParser,
  });

const labels = (items: ApiItem[]) => collectAllItems(items).map((item) => item.label);

describe('a GraphQL schema with Apollo Federation directives that it does not declare', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds the docs without those directives and reports them', async () => {
    const { items, store } = await build(`
      extend schema @link(url: "https://specs.apollo.dev/federation/v2.3", import: ["@key"])
      type Query { me: User }
      type User @key(fields: "id") { id: ID! @federation__shareable }
    `);

    expect(labels(items)).toEqual(expect.arrayContaining(['me', 'User']));
    expect(store.buildErrors).toEqual([
      {
        id: 'federationSchema',
        name: 'Error',
        message: 'Skipped Apollo Federation directives: @federation__shareable, @key, @link',
      },
    ]);
  });

  it('defines an object type that the schema only extends', async () => {
    const { items } = await build(`
      extend type Query { me: User }
      extend type User @key(fields: "id") { id: ID! }
      extend type User { reviews: [String!] }
    `);

    expect(labels(items)).toEqual(expect.arrayContaining(['me', 'User']));
  });

  it('leaves out the fields and types that are marked as inaccessible', async () => {
    const { items } = await build(`
      type Query { order: Order }
      type Order @key(fields: "id") { id: ID! internalCost: Int @inaccessible }
      type AuditRecord @inaccessible { id: ID! }
    `);

    expect(labels(items)).toEqual(expect.arrayContaining(['order', 'Order']));
    expect(JSON.stringify(items)).not.toMatch(/internalCost|AuditRecord/);
  });

  it.each([
    [
      'another directive that the schema does not declare',
      'type Query { a: Int @deprected }',
      'Unknown directive "@deprected".',
    ],
    [
      'a type that a schema without Federation directives only extends',
      'type Query { a: Int }\nextend type Usr { id: ID! }',
      'Cannot extend type "Usr" because it is not defined.',
    ],
    [
      'a Federation directive that the schema declares for another place',
      'directive @key on OBJECT\ntype Query { a: Int @key }',
      'Directive "@key" may not be used on FIELD_DEFINITION.',
    ],
  ])('still fails the build for %s', async (_, sdl, message) => {
    const { store } = await build(sdl);

    expect(store.buildErrors).toEqual([{ id: 'buildDocument', name: 'Error', message }]);
  });
});
