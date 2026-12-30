import { describe, expect, it } from 'vitest';

import type { CodeSamplePanelItem, ResponsePanelItem } from '../../../types/content.js';
import type { RawApiDocsOptions } from '../../../types/options.js';
import type { ApiItem, ApiStore } from '../../../types/store.js';

import { panelKind } from '../../../types/common.js';
import { buildItems } from '../../build.js';
import { collectAllItems } from '../../__tests__/utils.js';
import { validateContentLinks } from '../../__tests__/validateContentLinks.js';
import { parseProto } from '../../../services/proto/index.js';
import { markdocParser } from '../../../components/markdoc/markdocParser.js';

const PROTO = `
  syntax = "proto3";
  package shop.v1;

  service Orders {
    rpc GetOrder(GetOrderRequest) returns (Order) {
      option idempotency_level = NO_SIDE_EFFECTS;
    }
    rpc CreateOrder(Order) returns (Order);
    rpc WatchOrder(GetOrderRequest) returns (stream Order);
  }

  message GetOrderRequest { string order_id = 1; }

  message Order {
    string order_id = 1;
    string note = 2;
    string sku = 3 [json_name = "SKU"];
  }
`;

const SERVER = { url: 'https://api.example.com' };
const GRPC_SERVER = { url: 'grpcs://grpc.example.com:443' };

const BEARER = { type: 'http', scheme: 'bearer' } as const;
const API_KEY = { type: 'apiKey', in: 'header', name: 'x-api-key' } as const;

type Built = { items: ApiItem[]; store: ApiStore };

async function build(options: Partial<RawApiDocsOptions> = {}): Promise<Built> {
  const document = await parseProto({
    entry: 'orders.proto',
    read: async (path) => (path === 'orders.proto' ? PROTO : undefined),
  });
  return buildItems({
    type: 'grpc',
    document,
    basePath: 'docs/orders',
    options: { protocols: ['connect'], servers: [SERVER], ...options },
    markdownParser: markdocParser,
  });
}

const pageOf = ({ items }: Built, label: string) =>
  collectAllItems(items).find((item) => item.label === label);

function findAll(value: unknown, matches: (node: Record<string, unknown>) => boolean): unknown[] {
  if (Array.isArray(value)) return value.flatMap((entry) => findAll(entry, matches));
  if (!value || typeof value !== 'object') return [];
  const node = value as Record<string, unknown>;
  const nested = Object.values(node).flatMap((entry) => findAll(entry, matches));
  return matches(node) ? [node, ...nested] : nested;
}

const panels = <T>(built: Built, label: string, kind: string) =>
  findAll(pageOf(built, label)?.content, (node) => node.kind === kind && 'examples' in node) as T[];

const requestOf = (built: Built, label: string) =>
  panels<CodeSamplePanelItem>(built, label, panelKind.CODE_SAMPLE)[0];

const headerNames = (built: Built, label: string) =>
  findAll(pageOf(built, label)?.content, (node) => node.variant === 'headers').flatMap((node) =>
    (node as { parameters: { name: string }[] }).parameters.map(({ name }) => name),
  );

const textOf = (built: Built, label: string) => JSON.stringify(pageOf(built, label)?.content);

const propertyNames = ({ store }: Built, message: string) => {
  const { data } = store.schemaStore[`components/schemas/shop.v1.${message}`];
  return Object.keys((data as { properties: object }).properties);
};

describe('Connect calls', () => {
  it('show a unary method as a JSON POST to the method path', async () => {
    const built = await build();
    const { source, mediaTypeSchemas } = requestOf(built, 'CreateOrder');

    expect(source).toMatchObject({
      method: 'POST',
      path: '/shop.v1.Orders/CreateOrder',
      servers: [SERVER],
    });
    expect(mediaTypeSchemas).toEqual({
      'application/json': { schemaId: 'components/schemas/shop.v1.Order' },
    });
    expect(headerNames(built, 'CreateOrder')).toEqual(['Content-Type', 'Connect-Protocol-Version']);
    validateContentLinks(built.items);
  });

  it('name the fields as proto3 JSON does and keep the proto name of a renamed field', async () => {
    const built = await build();
    expect(propertyNames(built, 'Order')).toEqual(['orderId', 'note', 'SKU']);
    expect(built.store.schemaStore['components/schemas/shop.v1.Order'].data).toMatchObject({
      properties: { orderId: { 'x-proto-name': 'order_id' }, SKU: { 'x-proto-name': 'sku' } },
    });
  });

  it('answer with the response message or the error body', async () => {
    const built = await build();
    const [response] = panels<ResponsePanelItem>(built, 'CreateOrder', panelKind.RESPONSE);
    const schemaIds = response.responseCodes?.map(({ code, mediaTypeContent }) => [
      code,
      mediaTypeContent?.['application/json'].schemaId,
    ]);

    expect(schemaIds).toEqual([
      ['200', 'components/schemas/shop.v1.Order'],
      ['default', 'connect-error'],
    ]);
    expect(built.store.schemaStore['connect-error'].data).toMatchObject({ required: ['code'] });
  });

  it('offer GET only for a method without side effects', async () => {
    const built = await build();
    expect(textOf(built, 'GetOrder')).toContain('GET /shop.v1.Orders/GetOrder');
    expect(textOf(built, 'CreateOrder')).not.toContain('GET /');
  });

  it('keep the gRPC request of a streaming method, without the headers of a unary call', async () => {
    const built = await build({ headers: [{ name: 'X-Request-Id' }] });
    expect(requestOf(built, 'WatchOrder')).toBeUndefined();
    expect(panels(built, 'WatchOrder', panelKind.GRPC_REQUEST)).toHaveLength(1);
    expect(headerNames(built, 'WatchOrder')).toEqual(['X-Request-Id']);
  });

  it('go to the HTTP servers of a mixed list, or to a local address without one', async () => {
    const mixed = requestOf(await build({ servers: [GRPC_SERVER, SERVER] }), 'CreateOrder');
    expect(mixed.servers).toEqual([SERVER]);
    expect(mixed.source.servers).toEqual([SERVER]);

    const none = requestOf(await build({ servers: undefined }), 'CreateOrder');
    expect(none.source.servers).toEqual([{ url: 'http://localhost:8080' }]);
  });

  it('list the protocols and the error codes on the overview', async () => {
    const built = await build({
      info: { title: 'Orders API' },
      protocols: ['connect', 'grpc', 'grpc-web'],
    });
    const overview = textOf(built, 'Orders API');
    expect(overview).toContain('Connect, gRPC, gRPC-Web');
    expect(overview).toContain('failed_precondition');
  });
});

describe('gRPC first', () => {
  it.each([undefined, ['grpc', 'connect']] as RawApiDocsOptions['protocols'][])(
    'shows the gRPC request and the proto field names for protocols %j',
    async (protocols) => {
      const built = await build({ protocols });
      expect(panels(built, 'CreateOrder', panelKind.GRPC_REQUEST)).toHaveLength(1);
      expect(requestOf(built, 'CreateOrder')).toBeUndefined();
      expect(propertyNames(built, 'Order')).toEqual(['order_id', 'note', 'sku']);
      expect(headerNames(built, 'CreateOrder')).toEqual([]);
    },
  );
});

describe.each(['connect', 'grpc'] as const)('security and headers with %s first', (protocol) => {
  const securitySchemes = { bearer: BEARER, apiKey: API_KEY };

  const requirements = (built: Built) =>
    findAll(pageOf(built, 'CreateOrder')?.content, (node) => 'requirements' in node).flatMap(
      (node) => (node as { requirements: unknown[] }).requirements,
    );

  it('accept any one of the schemes without `security`', async () => {
    const built = await build({ protocols: [protocol], securitySchemes });
    expect(requirements(built)).toEqual([
      { schemes: [{ id: 'bearer', scopes: [] }] },
      { schemes: [{ id: 'apiKey', scopes: [] }] },
    ]);
    expect(built.store.securitySchemeStore.apiKey).toMatchObject({
      type: 'apiKey',
      in: 'header',
      paramName: 'x-api-key',
    });
  });

  it('follow `security` when it is set', async () => {
    const both = [{ bearer: [], apiKey: [] }];
    expect(
      requirements(await build({ protocols: [protocol], securitySchemes, security: both })),
    ).toEqual([
      {
        schemes: [
          { id: 'bearer', scopes: [] },
          { id: 'apiKey', scopes: [] },
        ],
      },
    ]);
  });

  it.each([[[]], [[{}]]])('show no security section for `security` %j', async (security) => {
    expect(requirements(await build({ protocols: [protocol], securitySchemes, security }))).toEqual(
      [],
    );
  });

  it('skip the unfinished entries of a config', async () => {
    const built = await build({
      protocols: [protocol],
      securitySchemes: { bearer: null, apiKey: API_KEY },
      headers: [null, {}, { name: 'X-Request-Id' }],
    } as unknown as RawApiDocsOptions);
    expect(requirements(built)).toEqual([{ schemes: [{ id: 'apiKey', scopes: [] }] }]);
    expect(headerNames(built, 'CreateOrder')).toContain('X-Request-Id');
    expect(headerNames(built, 'CreateOrder')).not.toContain(undefined);

    const security = [null, { apiKey: [] }] as unknown as RawApiDocsOptions['security'];
    expect(
      requirements(await build({ protocols: [protocol], securitySchemes, security })),
    ).toHaveLength(1);
  });

  it('list the configured headers', async () => {
    const headers = [{ name: 'X-Request-Id', description: 'Request ID.', required: true }];
    const built = await build({ protocols: [protocol], headers });
    expect(headerNames(built, 'CreateOrder')).toContain('X-Request-Id');
    expect(built.store.schemaStore['grpc-header']).toBeDefined();
  });
});

it('puts the security and headers of a Connect call into its code sample', async () => {
  const { source } = requestOf(
    await build({ securitySchemes: { bearer: BEARER }, headers: [{ name: 'X-Request-Id' }] }),
    'CreateOrder',
  );
  expect(source.parameters.header.map(({ name }) => name)).toEqual([
    'Connect-Protocol-Version',
    'X-Request-Id',
  ]);
  expect(source.security).toHaveLength(1);
});
