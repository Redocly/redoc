import { parse as parseGraphQL } from 'graphql';
import { describe, it, expect } from 'vitest';

import type { ApiItem } from '../../types/store.js';
import type { RawApiDocsOptions } from '../../types/options.js';

import { buildItems } from '../build.js';
import { parseProto } from '../../services/proto/index.js';
import { markdocParser } from '../../components/markdoc/markdocParser.js';

type Input = Pick<Parameters<typeof buildItems>[0], 'type' | 'document'> & {
  options?: Partial<RawApiDocsOptions>;
};

const channelRef = (id: string) => ({ $ref: `#/channels/${id}` });

const asyncapi: Input = {
  type: 'asyncapi',
  document: {
    asyncapi: '3.0.0',
    info: { title: 'Cafe', version: '1.0' },
    channels: {
      refunds: { address: 'refunds', title: 'Refunds', tags: [{ name: 'Money' }] },
      invoices: { address: 'invoices', title: 'invoices', tags: [{ name: 'Money' }] },
      tables: { address: 'tables', title: 'Tables' },
      menus: { address: 'menus', title: 'Menus' },
    },
    operations: {
      sendUpdate: { action: 'send', title: 'Update', channel: channelRef('refunds') },
      onReject: { action: 'receive', title: 'Reject', channel: channelRef('refunds') },
      sendCancel: { action: 'send', summary: 'Cancel', channel: channelRef('refunds') },
      accept: { action: 'receive', channel: channelRef('refunds') },
    },
    components: { tags: { Money: { name: 'Money', description: '# About money\n\nText.' } } },
  },
};

const graphql: Input = {
  type: 'graphql',
  document: parseGraphQL(`
    type Query { tables: Zone Orders: Zone orders: Zone }
    type Mutation { pay: Zone cancel: Zone }
    type Subscription { served: Zone called: Zone }
    type Zone { id: ID }
    type Area { id: ID }
  `),
};

const graphqlWithMenu: Input = {
  ...graphql,
  options: {
    menu: {
      requireExactGroups: false,
      groups: [
        {
          name: 'Service',
          mutations: { includeByName: ['pay', 'cancel'] },
          queries: { includeByName: ['tables', 'orders'] },
        },
      ],
      otherItemsGroupName: 'Other',
    },
  },
};

async function grpc(): Promise<Input> {
  return {
    type: 'grpc',
    document: await parseProto({
      entry: 'cafe.proto',
      read: async () =>
        `syntax = "proto3"; package cafe;
         service Orders { rpc Watch (Req) returns (stream Res); rpc Create (Req) returns (Res); }
         service Menus { rpc List (Req) returns (Res); rpc Get (Req) returns (Res); }
         message Res {} message Req {}`,
    }),
  };
}

async function build(
  { type, document, options }: Input,
  sortOperationsAlphabetically: boolean,
): Promise<ApiItem[]> {
  const { items } = await buildItems({
    type,
    document,
    basePath: '/cafe',
    options: { ...options, specType: type, sortOperationsAlphabetically } as RawApiDocsOptions,
    markdownParser: markdocParser,
  });
  return items;
}

const groupOf = (items: ApiItem[], label: string) => items.find((item) => item.label === label);

const labelsIn = (items: ApiItem[], label: string) =>
  ((groupOf(items, label)?.items ?? []) as ApiItem[]).map((item) => item.label);

/** The rows of the group page, in order. */
const pageTitles = (items: ApiItem[], label: string) => {
  const container = groupOf(items, label)?.content?.children[0];
  const panels = container && 'panels' in container ? (container.panels ?? []) : [];
  return panels.flatMap((panel) =>
    panel.children.flatMap((child) =>
      'items' in child ? (child.items as { title: string }[]).map(({ title }) => title) : [],
    ),
  );
};

const linksWithLabels = (items: ApiItem[]): string[] =>
  items
    .flatMap((item) => [
      `${item.link} ${item.label}`,
      ...linksWithLabels((item.items ?? []) as ApiItem[]),
    ])
    .sort();

describe('sortOperationsAlphabetically', () => {
  it('sorts the channels of an AsyncAPI tag and keeps its description sections last', async () => {
    expect(labelsIn(await build(asyncapi, false), 'Money')).toEqual([
      'Refunds',
      'invoices',
      'About money',
    ]);

    const sorted = await build(asyncapi, true);
    expect(labelsIn(sorted, 'Money')).toEqual(['invoices', 'Refunds', 'About money']);
    expect(pageTitles(sorted, 'Money').slice(0, 2)).toEqual(['invoices', 'Refunds']);
  });

  it('sorts AsyncAPI channels without a tag', async () => {
    const labels = (items: ApiItem[]) => items.map(({ label }) => label).slice(-2);
    expect(labels(await build(asyncapi, false))).toEqual(['Tables', 'Menus']);
    expect(labels(await build(asyncapi, true))).toEqual(['Menus', 'Tables']);
  });

  it('sorts the operations of an AsyncAPI channel, with send before receive', async () => {
    const operations = async (sort: boolean) =>
      labelsIn(
        (groupOf(await build(asyncapi, sort), 'Money')?.items ?? []) as ApiItem[],
        'Refunds',
      );
    expect(await operations(false)).toEqual(['Update', 'Cancel', 'Reject', 'accept']);
    expect(await operations(true)).toEqual(['Cancel', 'Update', 'accept', 'Reject']);
  });

  it('keeps the heading of an AsyncAPI action above its first operation, and no divider after the last', async () => {
    const layout = async (sort: boolean) => {
      const channels = (groupOf(await build(asyncapi, sort), 'Money')?.items ?? []) as ApiItem[];
      const operations = (groupOf(channels, 'Refunds')?.items ?? []) as ApiItem[];
      return operations.map(({ content }) => {
        const container = content?.children[0];
        const nodes = container && 'children' in container ? (container.children ?? []) : [];
        const headers = (nodes as { nodeType: string; label?: string }[])
          .filter(({ nodeType }) => nodeType === 'header')
          .map(({ label }) => label);
        return { headers, divider: content?.showDivider };
      });
    };

    expect(await layout(false)).toEqual([
      { headers: ['Send', 'Update'], divider: true },
      { headers: ['Cancel'], divider: true },
      { headers: ['Receive', 'Reject'], divider: true },
      { headers: ['accept'], divider: false },
    ]);
    expect(await layout(true)).toEqual([
      { headers: ['Send', 'Cancel'], divider: true },
      { headers: ['Update'], divider: true },
      { headers: ['Receive', 'accept'], divider: true },
      { headers: ['Reject'], divider: false },
    ]);
  });

  it('sorts GraphQL queries, mutations and subscriptions, but not types', async () => {
    expect(labelsIn(await build(graphql, false), 'Queries')).toEqual([
      'tables',
      'Orders',
      'orders',
    ]);

    const sorted = await build(graphql, true);
    expect(labelsIn(sorted, 'Queries')).toEqual(['orders', 'Orders', 'tables']);
    expect(pageTitles(sorted, 'Queries')).toEqual(['orders', 'Orders', 'tables']);
    expect(labelsIn(sorted, 'Mutations')).toEqual(['cancel', 'pay']);
    expect(labelsIn(sorted, 'Subscriptions')).toEqual(['called', 'served']);
    expect(labelsIn(sorted, 'Objects')).toEqual(labelsIn(await build(graphql, false), 'Objects'));
  });

  it('sorts each kind of operation in a custom GraphQL menu group', async () => {
    expect(labelsIn(await build(graphqlWithMenu, false), 'Service')).toEqual([
      'tables',
      'orders',
      'pay',
      'cancel',
    ]);
    expect(labelsIn(await build(graphqlWithMenu, true), 'Service')).toEqual([
      'orders',
      'tables',
      'cancel',
      'pay',
    ]);
  });

  it('sorts the methods of each gRPC service, but not services or messages', async () => {
    const input = await grpc();
    expect(labelsIn(await build(input, false), 'Orders')).toEqual(['Watch', 'Create']);

    const sorted = await build(input, true);
    expect(labelsIn(sorted, 'Orders')).toEqual(['Create', 'Watch']);
    expect(pageTitles(sorted, 'Orders')).toEqual(['Create', 'Watch']);
    expect(labelsIn(sorted, 'Menus')).toEqual(['Get', 'List']);
    expect(sorted.map(({ label }) => label)).toEqual(
      (await build(input, false)).map(({ label }) => label),
    );
    expect(labelsIn(sorted, 'Messages')).toEqual(labelsIn(await build(input, false), 'Messages'));
  });

  it.each([
    ['asyncapi', async () => asyncapi],
    ['graphql', async () => graphql],
    ['graphql with a menu', async () => graphqlWithMenu],
    ['grpc', grpc],
  ])('changes no URL: %s', async (_name, load) => {
    const input = await load();
    expect(linksWithLabels(await build(input, true))).toEqual(
      linksWithLabels(await build(input, false)),
    );
  });
});
