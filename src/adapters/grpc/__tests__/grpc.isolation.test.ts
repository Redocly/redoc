import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ParseMarkdownModule from '../../utils/parseMarkdown.js';
import type { ApiItem } from '../../../types/store.js';

import { buildItems } from '../../build.js';
import { parseProto } from '../../../services/proto/index.js';
import { markdocParser } from '../../../components/markdoc/markdocParser.js';

// A comment that throws in the Markdown parser stands in for any value a builder cannot read.
vi.mock('../../utils/parseMarkdown.js', async (importOriginal) => {
  const original = await importOriginal<typeof ParseMarkdownModule>();
  return {
    ...original,
    parseMarkdown: vi.fn((...args: Parameters<typeof original.parseMarkdown>) => {
      if (args[0] === 'x-broken') throw new TypeError('n is not iterable');
      return original.parseMarkdown(...args);
    }),
  };
});

const SOURCE = `
syntax = "proto3";
package shop.v1;

service Orders {
  // x-broken
  rpc Broken(Order) returns (Order);
  rpc Fine(Order) returns (Order);
}

message Order {
  string id = 1;
}
`;

async function build() {
  const document = await parseProto({
    entry: 'shop.proto',
    read: async (path) => (path === 'shop.proto' ? SOURCE : undefined),
  });
  return buildItems({
    type: 'grpc',
    document,
    basePath: '/docs',
    options: {},
    markdownParser: markdocParser,
  });
}

const method = (items: ApiItem[], label: string) =>
  items.flatMap((item) => (item.items ?? []) as ApiItem[]).find((item) => item.label === label);

describe('a gRPC page whose content fails to build', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is emptied and reported, and the other pages still build', async () => {
    const { items, store } = await build();

    expect(method(items, 'Broken')?.content).toEqual(expect.objectContaining({ children: [] }));
    expect(method(items, 'Fine')?.content?.children.length).toBeGreaterThan(0);
    expect(store.buildErrors).toContainEqual({
      id: 'buildItem',
      name: 'TypeError',
      message: 'n is not iterable',
    });
    expect(console.error).toHaveBeenCalledWith(
      '[api-docs] %s:',
      'Could not build "/shop.v1.Orders/Broken" from the API description',
      expect.any(TypeError),
    );
  });
});
