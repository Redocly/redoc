import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeAll } from 'vitest';

import type { ApiItem, ApiStore } from '../../../types/store.js';
import type { ProtoDefinition } from '../../../types/proto.js';
import type { RawApiDocsOptions } from '../../../types/options.js';

import { schemaDialect, schemaKind } from '../../../types/common.js';
import { buildItems } from '../../build.js';
import { processGrpcDocument } from '../index.js';
import { parseProto } from '../../../services/proto/index.js';
import { normalizeOptions } from '../../../options/normalizeOptions.js';
import { markdocParser } from '../../../components/markdoc/markdocParser.js';
import { buildGrpcReferenceMap } from '../../../utils/grpc-reference-map.js';
import { collectAllItems } from '../../__tests__/utils.js';
import { validateContentLinks } from '../../__tests__/validateContentLinks.js';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
const BASE_PATH = 'docs/grpc';

const parseFixture = (entry: string) =>
  parseProto({
    entry,
    read: (path) => readFile(join(FIXTURES, path), 'utf8').catch(() => undefined),
  });

const parseSource = (source: string) =>
  parseProto({
    entry: 'api.proto',
    read: async (path) => (path === 'api.proto' ? source : undefined),
  });

const build = (document: ProtoDefinition) =>
  buildItems({
    type: 'grpc',
    document,
    basePath: BASE_PATH,
    options: { info: { title: 'Greeter API' } },
    markdownParser: markdocParser,
  });

type NavNode = {
  type?: string;
  label?: string;
  link?: string;
  httpVerb?: string;
  items?: NavNode[];
};

function navTree(items: ApiItem[]): NavNode[] {
  return items.map((item) => ({
    type: item.type,
    label: item.label,
    link: item.link,
    httpVerb: item.httpVerb,
    items:
      'items' in item && Array.isArray(item.items) ? navTree(item.items as ApiItem[]) : undefined,
  }));
}

function collectValues(value: unknown, key: string, found: string[] = []): string[] {
  if (Array.isArray(value)) {
    value.forEach((entry) => collectValues(entry, key, found));
  } else if (value && typeof value === 'object') {
    for (const [entryKey, entry] of Object.entries(value)) {
      if (entryKey === key && typeof entry === 'string') found.push(entry);
      else collectValues(entry, key, found);
    }
  }
  return found;
}

function markdocContents(value: unknown, found: unknown[] = []): unknown[] {
  if (Array.isArray(value)) {
    value.forEach((entry) => markdocContents(entry, found));
  } else if (value && typeof value === 'object') {
    const node = value as { nodeType?: unknown; content?: unknown };
    if (node.nodeType === 'markdoc') found.push(node.content);
    else Object.values(value).forEach((entry) => markdocContents(entry, found));
  }
  return found;
}

type HeaderNode = { label?: string; showPageActions?: boolean };

function firstHeader(nodes: readonly unknown[]): HeaderNode | undefined {
  for (const node of nodes) {
    if (!node || typeof node !== 'object') continue;
    const { nodeType, children } = node as { nodeType?: string; children?: unknown[] };
    if (nodeType === 'header') return node;
    const nested = Array.isArray(children) ? firstHeader(children) : undefined;
    if (nested) return nested;
  }
  return undefined;
}

describe('gRPC adapter', () => {
  let items: ApiItem[];
  let store: ApiStore;

  beforeAll(async () => {
    ({ items, store } = await build(await parseFixture('test-grpc.proto')));
  });

  it('builds an overview, a group per service, and message and enum pages', async () => {
    await expect(navTree(items)).toMatchFileSnapshot('__snapshots__/nav.test.snap');
  });

  it('emits relative, lowercase content links only', () => {
    expect(() => validateContentLinks(collectAllItems(items), BASE_PATH)).not.toThrow();
  });

  it('points every body, sample and reference at a registered schema', () => {
    const schemaIds = collectValues(items, 'schemaId');
    const refs = collectValues(store.schemaStore, '$ref').map((ref) => ref.slice('#/'.length));

    expect(schemaIds.length).toBeGreaterThan(0);
    expect([...schemaIds, ...refs].filter((id) => !store.schemaStore[id])).toEqual([]);
  });

  it('registers every message and enum as JSON Schema in the protobuf dialect', () => {
    const entries = Object.values(store.schemaStore);

    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      expect(entry).toMatchObject({
        kind: schemaKind.JSON_SCHEMA,
        dialect: schemaDialect.PROTOBUF,
      });
    }
  });

  it('builds a method page with its streaming kind, signature, request and response', async () => {
    const method = collectAllItems(items).find((item) => item.label === 'SayHelloStream');

    expect(JSON.stringify(method?.content)).toContain(
      JSON.stringify({
        kind: 'server-stream',
        request: 'example.HelloRequest',
        response: 'example.HelloResponse',
      }),
    );
  });

  it('names the call of a method page in its meta', () => {
    const method = collectAllItems(items).find((item) => item.label === 'SayHelloStream');

    expect(method?.content?.meta?.grpcCall).toEqual({
      service: 'example.GreeterService',
      method: 'SayHelloStream',
      kind: 'server-stream',
      file: 'test-grpc.proto',
    });
  });

  it('shows the page actions in the title header of every page', () => {
    const titleHeaders = collectAllItems(items).map((item) =>
      firstHeader(item.content?.children ?? []),
    );

    expect(titleHeaders.length).toBeGreaterThan(0);
    expect(
      titleHeaders.filter((header) => header?.showPageActions !== true).map((h) => h?.label),
    ).toEqual([]);
  });

  it('gives each enum page that a field uses a Referenced in panel named by the enum, and message pages none', () => {
    const enums = items.find((item) => item.label === 'Enums');
    const messages = items.find((item) => item.label === 'Messages');
    const enumPages = collectAllItems(enums ? [enums] : []).filter((item) => item.content?.meta);
    const panelTypeNames = enumPages.map((item) =>
      collectValues(item.content?.children, 'grpcTypeName'),
    );

    expect(enumPages.length).toBeGreaterThan(0);
    expect(panelTypeNames).toEqual(enumPages.map((item) => [item.content?.meta?.name]));
    expect(collectValues(messages, 'grpcTypeName')).toEqual([]);
  });

  it('builds nav items without content or store entries', async () => {
    const definition = await parseFixture('test-grpc.proto');
    const options = { ...normalizeOptions({}), markdownParser: markdocParser };
    const full = processGrpcDocument({
      type: 'grpc',
      document: definition,
      basePath: BASE_PATH,
      options,
    });
    const navOnly = processGrpcDocument({
      type: 'grpc',
      document: definition,
      basePath: BASE_PATH,
      options,
      processContent: false,
    });

    expect(navTree(navOnly.items)).toEqual(navTree(full.items));
    expect(collectAllItems(navOnly.items).every((item) => item.content === null)).toBe(true);
    expect(navOnly.store.schemaStore).toEqual({});
  });
});

describe('gRPC overview', () => {
  const buildOverview = async (info?: Record<string, unknown>) => {
    const { items } = await buildItems({
      type: 'grpc',
      document: await parseFixture('test-grpc.proto'),
      basePath: BASE_PATH,
      options: info ? { info } : {},
      markdownParser: markdocParser,
    });
    return items[0];
  };

  it('lists the configured servers after the languages, and carries them in the store, a bare host:port as grpc://', async () => {
    const servers = [
      { url: 'grpcs://grpc.example.com:443', description: 'Production' },
      { url: 'grpc://localhost:50051' },
      { url: '10.0.0.5:8443', description: 'Bare host' },
    ];
    const stored = [
      servers[0],
      servers[1],
      { url: 'grpc://10.0.0.5:8443', description: 'Bare host' },
    ];
    const { items, store } = await buildItems({
      type: 'grpc',
      document: await parseFixture('test-grpc.proto'),
      basePath: BASE_PATH,
      options: { info: { title: 'Greeter API', contact: { email: 'api@example.com' } }, servers },
      markdownParser: markdocParser,
    });

    const panelTitles = ['Overview', 'Servers'];
    expect(
      collectValues(items[0].content?.children, 'title').filter((title) =>
        panelTitles.includes(title),
      ),
    ).toEqual(panelTitles);
    expect(collectValues(items[0].content?.children, 'url')).toEqual(stored.map(({ url }) => url));
    expect(store.servers).toEqual(stored);

    const { store: withoutServers } = await build(await parseFixture('test-grpc.proto'));
    expect(withoutServers.servers).toBeUndefined();
  });

  it('takes the title, version and description from the info option', async () => {
    const overview = await buildOverview({
      title: 'Greeter API',
      version: 'v1',
      description: 'Says **hello**.',
    });

    expect(overview.label).toBe('Greeter API');
    expect(firstHeader(overview.content?.children ?? [])?.label).toBe('Greeter API (v1)');
    expect(JSON.stringify(markdocContents(overview.content))).toContain('hello');
  });

  it('falls back to the package name without the info option', async () => {
    const overview = await buildOverview();

    expect(overview.label).toBe('example');
    expect(firstHeader(overview.content?.children ?? [])?.label).toBe('example');
    expect(markdocContents(overview.content)).toEqual([]);
  });

  it('shows the contact, license and terms of service in an Overview panel', async () => {
    const panelTitles = (item: ApiItem) =>
      collectValues(item.content?.children, 'title').filter((title) => title === 'Overview');

    const withContact = await buildOverview({
      title: 'Greeter API',
      contact: { email: 'api@example.com' },
      license: { name: 'MIT' },
      termsOfService: 'https://example.com/terms',
    });
    const titleOnly = await buildOverview({ title: 'Greeter API' });

    expect(panelTitles(withContact)).toEqual(['Overview']);
    expect(collectValues(withContact.content?.children, 'email')).toEqual(['api@example.com']);
    expect(collectValues(withContact.content?.children, 'url')).toContain(
      'https://example.com/terms',
    );
    expect(panelTitles(titleOnly)).toEqual([]);
  });

  describe('panels', () => {
    const TYPES_ONLY = 'syntax = "proto3";\npackage acme.v1;\nmessage Invoice { string id = 1; }\n';

    const overviewContainer = async (source: string, options: RawApiDocsOptions) => {
      const { items } = await buildItems({
        type: 'grpc',
        document: await parseSource(source),
        basePath: BASE_PATH,
        options,
        markdownParser: markdocParser,
      });
      return items[0].content?.children[0];
    };

    it('leave an overview without a method, a download or an info panel one full-width column', async () => {
      const container = await overviewContainer(TYPES_ONLY, {});

      expect(container).toMatchObject({ fullWidth: true });
      expect(container).not.toHaveProperty('panels');
    });
  });
});

describe('gRPC schemas', () => {
  it('map messages to proto3 JSON, keeping oneof members as tagged properties', async () => {
    const { items, store } = await build(
      await parseSource(`
syntax = "proto3";
package acme.v1;

import "google/protobuf/timestamp.proto";

option go_package = "github.com/acme/gen/acme/v1;acmev1";

// An invoice.
message Invoice {
  // Invoice id.
  string id = 1;
  int64 amount = 2;
  bytes signature = 3 [deprecated = true];
  repeated LineItem items = 4;
  map<string, int32> counts = 5;
  oneof payment {
    string card_token = 6;
    string iban = 7 [json_name = "IBAN"];
  }
  Status status = 8;
  google.protobuf.Timestamp created_at = 9;
  optional string note = 10;

  message LineItem {
    string sku = 1;
  }
}

enum Status {
  // Not set.
  STATUS_UNSPECIFIED = 0;
  PAID = 1;
}

service Billing {
  rpc Get(Invoice) returns (Invoice);
}
`),
    );

    expect(store.schemaStore['components/schemas/acme.v1.Invoice'].data).toEqual({
      type: 'object',
      title: 'Invoice',
      description: 'An invoice.',
      properties: {
        id: { type: 'string', description: 'Invoice id.' },
        amount: { type: 'string', format: 'int64', examples: ['0'] },
        signature: {
          type: 'string',
          format: 'bytes',
          examples: ['SGVsbG8='],
          deprecated: true,
        },
        items: {
          type: 'array',
          items: { $ref: '#/components/schemas/acme.v1.Invoice.LineItem' },
        },
        counts: {
          type: 'object',
          additionalProperties: {
            type: 'integer',
            format: 'int32',
            'x-additionalPropertiesName': 'key',
          },
          'x-proto-type': 'map<string, int32>',
        },
        card_token: { type: 'string', 'x-proto-oneof': 'payment' },
        iban: {
          type: 'string',
          'x-proto-oneof': 'payment',
        },
        status: { $ref: '#/components/schemas/acme.v1.Status' },
        created_at: {
          $ref: '#/components/schemas/google.protobuf.Timestamp',
        },
        note: { type: 'string', 'x-proto-optional': true },
      },
      'x-proto-file': 'api.proto',
    });
    expect(store.schemaStore['components/schemas/acme.v1.Status'].data).toEqual({
      type: 'string',
      title: 'Status',
      enum: ['STATUS_UNSPECIFIED', 'PAID'],
      'x-proto-file': 'api.proto',
    });
    expect(store.grpcFiles).toEqual({
      'api.proto': {
        package: 'acme.v1',
        goPackage: 'github.com/acme/gen/acme/v1;acmev1',
        importRoot: '',
      },
      'google/protobuf/timestamp.proto': { package: 'google.protobuf' },
    });
    expect(store.schemaStore['components/schemas/google.protobuf.Timestamp'].data).toEqual({
      type: 'string',
      format: 'date-time',
    });
    expect(collectAllItems(items).map((item) => item.label)).not.toContain(
      'google.protobuf.Timestamp',
    );
  });

  it('name a field type that a missing import declares', async () => {
    const { store } = await build(
      await parseProto({
        entry: 'api.proto',
        read: async (path) =>
          path === 'api.proto'
            ? 'syntax = "proto3";\npackage shop;\nimport "money.proto";\n' +
              'message Order { shop.money.Money total = 1; repeated shop.money.Money refunds = 2; }\n' +
              'service Orders { rpc Get(Order) returns (Order); }\n'
            : undefined,
        onMissingImport: () => {},
      }),
    );

    expect(store.schemaStore['components/schemas/shop.Order'].data).toMatchObject({
      properties: {
        total: { format: 'shop.money.Money' },
        refunds: { type: 'array', items: { format: 'shop.money.Money' } },
      },
    });
  });

  it('list the values of an enum on its page', async () => {
    const { items } = await build(
      await parseSource(`
syntax = "proto3";
package acme.v1;

enum Status {
  // Not set.
  STATUS_UNSPECIFIED = 0;
  PAID = 1 [deprecated = true];
}
`),
    );
    const page = collectAllItems(items).find((item) => item.label === 'Status');
    const [container] = page?.content?.children ?? [];

    expect(container).toMatchObject({
      children: expect.arrayContaining([
        expect.objectContaining({
          variant: 'values',
          values: [
            expect.objectContaining({
              name: 'STATUS_UNSPECIFIED',
              number: 0,
              description: 'Not set.',
            }),
            expect.objectContaining({ name: 'PAID', number: 1, deprecated: true }),
          ],
        }),
      ]),
    });
  });

  it('gives an enum page that a message field uses a Referenced in panel, and any other enum page one full-width column', async () => {
    const { items, store } = await build(
      await parseSource(`
syntax = "proto3";
package acme.v1;

enum Unused { UNUSED_UNSPECIFIED = 0; }
enum Status { STATUS_UNSPECIFIED = 0; }
enum Tag { TAG_UNSPECIFIED = 0; }
enum Grade { GRADE_UNSPECIFIED = 0; }

message Invoice {
  Status status = 1;
  repeated Tag tags = 2;
  map<string, Grade> grades = 3;
}
`),
    );
    const pages = collectAllItems(items);
    const pageOf = Object.fromEntries(
      pages
        .filter((item) => item.httpVerb === 'schema')
        .map((item) => [item.content?.meta?.name, item.routeSlug]),
    );
    const containerOf = (label: string) =>
      pages.find((item) => item.label === label)?.content?.children[0];

    expect(containerOf('Unused')).toMatchObject({ fullWidth: true });
    expect(containerOf('Unused')).not.toHaveProperty('panels');
    for (const label of ['Status', 'Tag', 'Grade']) {
      expect(containerOf(label)).toMatchObject({
        panels: [{ title: 'Referenced in', children: [{ grpcTypeName: `acme.v1.${label}` }] }],
      });
    }
    expect(
      Object.keys(buildGrpcReferenceMap(store.schemaStore, items, pageOf, BASE_PATH)).sort(),
    ).toEqual(['acme.v1.Grade', 'acme.v1.Status', 'acme.v1.Tag']);
  });

  it('marks fields with (google.api.field_behavior) = REQUIRED as required', async () => {
    const { store } = await build(
      await parseSource(`
syntax = "proto3";
package acme.v1;

import "google/api/field_behavior.proto";

message Order {
  string id = 1 [(google.api.field_behavior) = REQUIRED];
  string name = 2 [(google.api.field_behavior) = IMMUTABLE, (google.api.field_behavior) = REQUIRED];
  repeated string tags = 3 [(google.api.field_behavior) = REQUIRED];
  string etag = 4 [(google.api.field_behavior) = OUTPUT_ONLY];
  string note = 5;
}

service Orders {
  rpc Get(Order) returns (Order);
}
`),
    );

    expect(store.schemaStore['components/schemas/acme.v1.Order'].data).toMatchObject({
      required: ['id', 'name', 'tags'],
    });
  });
});

describe('gRPC descriptions', () => {
  it('keeps descriptions that the host gives as parsed Markdoc', async () => {
    const definition = await parseSource(`
syntax = "proto3";
package acme.v1;

service Billing {
  rpc Pay(Invoice) returns (Invoice);
}

message Invoice {
  string id = 1;
  Status status = 2;
}

enum Status {
  STATUS_UNSPECIFIED = 0;
  PAID = 1;
}
`);
    const [service] = definition.services;
    const [invoice] = definition.messages;
    const [status] = definition.enums;
    const method = markdocParser('Pays an **invoice**.');
    const message = markdocParser('An *invoice*.');
    const field = markdocParser('The `id`.');
    const value = markdocParser('Paid in **full**.');
    service.methods[0].description = method;
    invoice.description = message;
    invoice.fields[0].description = field;
    status.values[1].description = value;

    const { items, store } = await build(definition);
    const schema = (name: string) => store.schemaStore[`components/schemas/acme.v1.${name}`].data;
    const allItems = collectAllItems(items);

    expect(markdocContents(allItems.find((item) => item.label === 'Pay')?.content)).toContain(
      method,
    );
    expect(JSON.stringify(allItems.find((item) => item.label === 'Billing')?.content)).toContain(
      '"summary":"Pays an invoice."',
    );
    expect(schema('Invoice').description).toBe(message);
    expect(
      (schema('Invoice').properties as Record<string, { description?: unknown }>).id.description,
    ).toBe(field);
    const [statusContainer] =
      allItems.find((item) => item.label === 'Status')?.content?.children ?? [];
    expect(statusContainer).toMatchObject({
      children: expect.arrayContaining([
        expect.objectContaining({
          variant: 'values',
          values: [
            expect.objectContaining({ name: 'STATUS_UNSPECIFIED' }),
            expect.objectContaining({ name: 'PAID', description: value }),
          ],
        }),
      ]),
    });
  });
});
