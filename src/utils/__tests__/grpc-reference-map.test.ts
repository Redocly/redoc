import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

import type { GrpcTypeReference } from '../grpc-reference-map.js';
import type { SchemaEntry } from '../../types/store.js';

import { buildGrpcReferenceMap } from '../grpc-reference-map.js';
import { schemaDialect } from '../../types/common.js';
import { buildItems } from '../../adapters/build.js';
import { parseProto } from '../../services/proto/index.js';
import { markdocParser } from '../../components/markdoc/markdocParser.js';
import { collectAllItems } from '../../adapters/__tests__/utils.js';

const FIXTURES = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../adapters/grpc/__tests__/fixtures',
);
const BASE_PATH = '/docs/grpc';

describe('buildGrpcReferenceMap', () => {
  let references: Record<string, GrpcTypeReference[]>;
  let routes: Set<string>;

  beforeAll(async () => {
    const document = await parseProto({
      entry: 'test-grpc.proto',
      read: (path) => readFile(join(FIXTURES, path), 'utf8').catch(() => undefined),
    });
    const { items, store } = await buildItems({
      type: 'grpc',
      document,
      basePath: BASE_PATH,
      options: {},
      markdownParser: markdocParser,
    });
    const pages = collectAllItems(items);
    const pageOf = Object.fromEntries(
      pages
        .filter((item) => item.httpVerb === 'schema')
        .map((item) => [item.content?.meta?.name, item.routeSlug]),
    );
    references = buildGrpcReferenceMap(store.schemaStore, items, pageOf, BASE_PATH);
    routes = new Set(pages.map((item) => item.routeSlug ?? ''));
  });

  const usesOf = (fullName: string) =>
    references[fullName]?.map(({ name, field }) => `${name}.${field}`);

  it('lists the methods that take or return a message, then the fields that use it', () => {
    expect(usesOf('example.HelloRequest')).toEqual([
      'GreeterService.SayHello.request',
      'GreeterService.SayHelloStream.request',
      'GreeterService.SayHelloToAll.request',
      'UserListResponse.user_profiles',
    ]);
    expect(usesOf('example.ChatMessage')).toEqual([
      'GreeterService.Chat.request',
      'GreeterService.Chat.response',
    ]);
  });

  it('finds oneof members, map values, repeated and nested fields, across imported files', () => {
    expect(usesOf('common.Error')).toEqual(['HelloResponse.error']);
    expect(usesOf('example.UserStatus')).toEqual(['UserListResponse.user_statuses']);
    expect(usesOf('example.Order.LineItem')).toEqual(['Order.items']);
    expect(usesOf('example.Order.LineItem.Price')).toEqual([
      'Order.LineItem.unit_price',
      'Order.LineItem.total_price',
    ]);
    expect(usesOf('example.Order.Status')).toEqual([
      'Order.status',
      'UpdateOrderStatusRequest.new_status',
    ]);
  });

  it('links each use to its page and to the anchor of the field or the method part', () => {
    const all = Object.values(references).flat();

    expect(all.length).toBeGreaterThan(0);
    for (const { link } of all) expect(routes).toContain(link);
    expect(references['common.Error']).toEqual([
      {
        kind: 'field',
        name: 'HelloResponse',
        field: 'error',
        link: '/docs/grpc/messages/example.helloresponse',
        fieldLink:
          '/docs/grpc/messages/example.helloresponse#messages/example.helloresponse/path=error',
      },
    ]);
    expect(references['example.ChatMessage']?.[0]).toMatchObject({
      kind: 'method',
      link: '/docs/grpc/example.greeterservice/chat',
      fieldLink: '/docs/grpc/example.greeterservice/chat#example.greeterservice/chat/request',
    });
  });

  it('gives the package apart from the name of a message outside the entry package', () => {
    const entry = (fullName: string, title: string): SchemaEntry => ({
      id: `components/schemas/${fullName}`,
      kind: 'json-schema',
      dialect: schemaDialect.PROTOBUF,
      data: { title, properties: { amount: { $ref: '#/components/schemas/cafe.v1.Money' } } },
    });
    const store = {
      a: entry('cafe.billing.v2.Invoice.Line', 'cafe.billing.v2.Invoice.Line'),
      b: entry('cafe.v1.Order', 'Order'),
      c: entry('Legacy.Charge', 'Legacy.Charge'),
    };
    const pageOf = {
      'cafe.billing.v2.Invoice.Line': '/p/line',
      'cafe.v1.Order': '/p/order',
      'Legacy.Charge': '/p/charge',
    };

    const uses = buildGrpcReferenceMap(store, [], pageOf, '/p')['cafe.v1.Money'];

    expect(uses?.map(({ name, package: pkg }) => [name, pkg])).toEqual([
      ['Invoice.Line', 'cafe.billing.v2'],
      ['Order', undefined],
      ['Legacy.Charge', undefined],
    ]);
  });
});
