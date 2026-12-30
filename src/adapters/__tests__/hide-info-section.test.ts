import { parse as parseGraphQL } from 'graphql';
import { describe, it, expect } from 'vitest';

import type { ApiItem } from '../../types/store.js';
import type { RawApiDocsOptions } from '../../types/options.js';

import { buildItems } from '../build.js';
import { parseProto } from '../../services/proto/index.js';
import { markdocParser } from '../../components/markdoc/markdocParser.js';

const BASE_PATH = '/cafe';
const DESCRIPTION = 'Order coffee.\n\n# Authentication\n\nUse a token.';

type Input = Omit<Parameters<typeof buildItems>[0], 'options' | 'markdownParser' | 'basePath'> & {
  options: Partial<RawApiDocsOptions>;
};

const inputs: Array<[string, () => Promise<Input>]> = [
  [
    'openapi',
    async () => ({
      type: 'openapi',
      document: {
        openapi: '3.1.0',
        info: { title: 'Cafe', version: '1.0', description: DESCRIPTION },
        servers: [{ url: 'https://cafe.example.com' }],
        tags: [{ name: 'Orders' }],
        paths: {
          '/orders': {
            get: { tags: ['Orders'], operationId: 'listOrders', responses: { 200: {} } },
          },
        },
      },
      options: { specType: 'openapi' },
    }),
  ],
  [
    'asyncapi',
    async () => ({
      type: 'asyncapi',
      document: {
        asyncapi: '3.0.0',
        info: { title: 'Cafe', version: '1.0', description: DESCRIPTION },
        channels: { orders: { address: 'orders', messages: { placed: { payload: {} } } } },
        operations: {
          onOrder: {
            action: 'receive',
            channel: { $ref: '#/channels/orders' },
            messages: [{ $ref: '#/channels/orders/messages/placed' }],
          },
        },
      },
      options: { specType: 'asyncapi' },
    }),
  ],
  [
    'graphql',
    async () => ({
      type: 'graphql',
      document: parseGraphQL('type Query { orders: [String] }'),
      options: { specType: 'graphql', info: { title: 'Cafe', description: DESCRIPTION } },
    }),
  ],
  [
    'grpc',
    async () => ({
      type: 'grpc',
      document: await parseProto({
        entry: 'cafe.proto',
        read: async () =>
          'syntax = "proto3"; package cafe; service Orders { rpc Get (Req) returns (Res); } message Req {} message Res {}',
      }),
      options: { specType: 'grpc', info: { title: 'Cafe', description: DESCRIPTION } },
    }),
  ],
];

function build(input: Input, hideInfoSection: boolean) {
  return buildItems({
    ...input,
    basePath: BASE_PATH,
    options: { ...input.options, hideInfoSection } as RawApiDocsOptions,
    markdownParser: markdocParser,
  });
}

const isSectionPointer = (item: ApiItem) => item.link?.startsWith(`${BASE_PATH}/section/`);

describe.each(inputs)('hideInfoSection: %s', (specType, load) => {
  it('keeps the overview at the base path with no content and drops the description sections', async () => {
    const input = await load();
    const shown = await build(input, false);
    const hidden = await build(input, true);

    const [shownOverview, ...shownRest] = shown.items;
    expect(shownOverview.content?.children.length).toBeGreaterThan(0);
    // A .proto description has no Markdown sections of its own.
    expect(shownRest.some(isSectionPointer)).toBe(specType !== 'grpc');

    expect(hidden.items[0]).toEqual({
      type: 'link',
      label: shownOverview.label,
      labelTranslationKey: undefined,
      link: BASE_PATH,
      routeSlug: BASE_PATH,
      content: { contentType: 'overview', children: [] },
    });
    expect(hidden.items.slice(1)).toEqual(shownRest.filter((item) => !isSectionPointer(item)));
  });
});
