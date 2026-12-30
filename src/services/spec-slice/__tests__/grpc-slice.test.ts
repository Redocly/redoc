import { describe, expect, it } from 'vitest';

import type { ApiItem } from '../../../types/store.js';
import type { ProtoDefinition } from '../../../types/proto.js';

import { parseProto } from '../../proto/index.js';
import { processGrpcDocument } from '../../../adapters/grpc/index.js';
import { normalizeOptions } from '../../../options/normalizeOptions.js';
import { markdocParser } from '../../../components/markdoc/markdocParser.js';
import { collectAllItems } from '../../../adapters/__tests__/utils.js';
import { buildSpecSlice, describeSliceTarget, resolveSpecSliceScope } from '../index.js';

const FILES: Record<string, string> = {
  'cafe/v1/cafe.proto': `syntax = "proto3";
package cafe.v1;

import "google/protobuf/timestamp.proto";
import "money/v1/money.proto";

// Takes orders.
service OrderService {
  // Places an order.
  rpc CreateOrder(CreateOrderRequest) returns (Order);
  rpc WatchOrders(WatchOrdersRequest) returns (stream Order);
}

// A new order.
message CreateOrderRequest {
  // Who orders.
  string customer = 1;
  repeated Line lines = 2;
  oneof pickup {
    string table = 3;
    string counter = 4;
  }
  map<string, string> labels = 5;
  optional int32 tip = 6 [deprecated = true];

  // One line of an order.
  message Line {
    string sku = 1;
    Size size = 2;
  }
}

// A cup size.
enum Size {
  SIZE_UNSPECIFIED = 0;
  // 250 ml.
  SMALL = 1;
}

message WatchOrdersRequest {}

message Order {
  string id = 1;
  CreateOrderRequest request = 2;
  money.v1.Money total = 3;
  google.protobuf.Timestamp created_at = 4;
}
`,
  'money/v1/money.proto': `syntax = "proto3";
package money.v1;

message Money {
  int64 units = 1;
  Currency currency = 2;
}

message Currency {
  string code = 1;
}
`,
};

async function parse(): Promise<ProtoDefinition> {
  return parseProto({
    entry: 'cafe/v1/cafe.proto',
    importPaths: [''],
    read: async (path) => FILES[path],
  });
}

async function pageScopes(definition: ProtoDefinition) {
  const { items } = processGrpcDocument({
    type: 'grpc',
    document: definition,
    basePath: '/cafe',
    options: { ...normalizeOptions({}), markdownParser: markdocParser },
  });
  return (label: string) => {
    const item = collectAllItems(items).find((entry: ApiItem) => entry.label === label);
    const scope = resolveSpecSliceScope('grpc', item?.content, item?.label);
    if (scope === undefined) throw new Error(`No slice scope for the "${label}" page`);
    return scope;
  };
}

describe('gRPC slices', () => {
  it('slices a method page to its rpc, its messages and the types they use', async () => {
    const definition = await parse();
    const scope = (await pageScopes(definition))('CreateOrder');

    expect(scope).toEqual({
      kind: 'grpc-method',
      service: 'cafe.v1.OrderService',
      method: 'CreateOrder',
      callKind: 'unary',
    });
    expect(await buildSpecSlice('grpc', definition, scope)).toMatchInlineSnapshot(`
      "// cafe/v1/cafe.proto
      syntax = "proto3";

      package cafe.v1;

      import "google/protobuf/timestamp.proto";
      import "money/v1/money.proto";

      // Takes orders.
      service OrderService {
        // Places an order.
        rpc CreateOrder(CreateOrderRequest) returns (Order);
      }

      // A new order.
      message CreateOrderRequest {
        // Who orders.
        string customer = 1;
        repeated Line lines = 2;
        oneof pickup {
          string table = 3;
          string counter = 4;
        }
        map<string, string> labels = 5;
        optional int32 tip = 6 [deprecated = true];

        // One line of an order.
        message Line {
          string sku = 1;
          Size size = 2;
        }
      }

      message Order {
        string id = 1;
        CreateOrderRequest request = 2;
        money.v1.Money total = 3;
        google.protobuf.Timestamp created_at = 4;
      }

      // A cup size.
      enum Size {
        SIZE_UNSPECIFIED = 0;
        // 250 ml.
        SMALL = 1;
      }

      // money/v1/money.proto
      syntax = "proto3";

      package money.v1;

      message Money {
        int64 units = 1;
        Currency currency = 2;
      }

      message Currency {
        string code = 1;
      }"
    `);
  });

  it('names a method by its call kind and path', async () => {
    const definition = await parse();
    const scopeOf = await pageScopes(definition);

    expect(describeSliceTarget(scopeOf('CreateOrder'), definition)).toBe(
      'unary /cafe.v1.OrderService/CreateOrder',
    );
    expect(describeSliceTarget(scopeOf('WatchOrders'), definition)).toBe(
      'server-stream /cafe.v1.OrderService/WatchOrders',
    );
  });

  it('slices a message page to the message and the types it uses', async () => {
    const definition = await parse();
    const scope = (await pageScopes(definition))('money.v1.Money');

    expect(scope).toEqual({ kind: 'grpc-type', name: 'money.v1.Money' });
    expect(await buildSpecSlice('grpc', definition, scope)).toMatchInlineSnapshot(`
      "// money/v1/money.proto
      syntax = "proto3";

      package money.v1;

      message Money {
        int64 units = 1;
        Currency currency = 2;
      }

      message Currency {
        string code = 1;
      }"
    `);
  });

  it('wraps a nested message in its parent, without the fields of the parent', async () => {
    const definition = await parse();
    const scope = (await pageScopes(definition))('CreateOrderRequest.Line');

    const slice = await buildSpecSlice('grpc', definition, scope);

    expect(slice).toContain(
      'message CreateOrderRequest {\n  // Other fields are not shown.\n\n  // One line of an order.\n  message Line {',
    );
    expect(slice).not.toContain('customer');
  });

  it('leaves out the types past the reference limit and names them', async () => {
    const definition = await parse();
    const scope = (await pageScopes(definition))('Order');

    const slice = await buildSpecSlice('grpc', definition, scope, { maxRefDepth: 1 });

    expect(slice).toContain('message Order {');
    expect(slice).toContain('message Money {');
    expect(slice).not.toContain('message Currency {');
    expect(slice).toContain(
      '// Types more than 1 reference away are not included: cafe.v1.CreateOrderRequest.Line, money.v1.Currency',
    );
  });

  it('copies every file, service, method and type of the API on the overview page', async () => {
    const definition = await parse();

    const slice = await buildSpecSlice('grpc', definition, { kind: 'document' });

    expect(slice?.match(/^\/\/ \S+\.proto$/gm)).toEqual([
      '// cafe/v1/cafe.proto',
      '// money/v1/money.proto',
    ]);
    expect(slice).toContain(
      [
        '// Takes orders.',
        'service OrderService {',
        '  // Places an order.',
        '  rpc CreateOrder(CreateOrderRequest) returns (Order);',
        '',
        '  rpc WatchOrders(WatchOrdersRequest) returns (stream Order);',
        '}',
      ].join('\n'),
    );
    expect((await expectSameDeclarations(slice, definition)).sort()).toEqual(
      [...definition.services, ...definition.messages, ...definition.enums]
        .map((entry) => entry.fullName)
        .filter((name) => !name.startsWith('google.'))
        .sort(),
    );
  });

  it('prints proto2 labels, enum defaults and enum aliases as valid proto2', async () => {
    const source = `syntax = "proto2";
package shop;

enum Color {
  option allow_alias = true;
  RED = 0;
  GREEN = 1;
  VERDE = 1;
}

message Item {
  optional string name = 1;
  required int32 id = 2;
  optional Color color = 3 [default = GREEN];
  optional double weight = 4 [default = inf];
  oneof price {
    int32 cents = 5;
  }
}
`;
    const definition = await parseProto({ entry: 'shop.proto', read: async () => source });

    const slice = await buildSpecSlice('grpc', definition, {
      kind: 'grpc-type',
      name: 'shop.Item',
    });

    expect(slice).toContain('  optional string name = 1;');
    expect(slice).toContain('  required int32 id = 2;');
    expect(slice).toContain('  optional Color color = 3 [default = GREEN];');
    expect(slice).toContain('  optional double weight = 4 [default = inf];');
    expect(slice).toContain('    int32 cents = 5;');
    expect(slice).toContain('enum Color {\n  option allow_alias = true;\n');
    await expect(reparse(slice)).resolves.toBeDefined();
  });

  it('qualifies a name where a nested type would hide the package type', async () => {
    const source = `syntax = "proto3";
package p;

enum Status {
  STATUS_UNSPECIFIED = 0;
}

message Outer {
  enum Status {
    OUTER_STATUS_UNSPECIFIED = 0;
  }
  p.Status top = 1;
  Status inner = 2;
}
`;
    const definition = await parseProto({ entry: 'p.proto', read: async () => source });

    const slice = await buildSpecSlice('grpc', definition, { kind: 'grpc-type', name: 'p.Outer' });

    expect(slice).toContain('  p.Status top = 1;');
    expect(slice).toContain('  Status inner = 2;');
    const fields = (await reparse(slice)).messages.find((m) => m.fullName === 'p.Outer')?.fields;
    expect(fields?.map((field) => field.type)).toEqual(['p.Status', 'p.Outer.Status']);
  });

  it('prints no comment for a description that is not text', async () => {
    const definition = await parse();
    const parsedDescription = { type: 'document', children: [] };
    const money = definition.messages.find((message) => message.fullName === 'money.v1.Money');
    Object.assign(money ?? {}, { description: parsedDescription });

    const slice = await buildSpecSlice('grpc', definition, {
      kind: 'grpc-type',
      name: 'money.v1.Money',
    });

    expect(slice).toContain('package money.v1;\n\nmessage Money {');
  });
});

describe('gRPC slices of every proto syntax', () => {
  const SHOP: Record<string, string> = {
    'shop/v1/shop.proto': `syntax = "proto3";
package shop.v1;

import "google/api/annotations.proto";
import "legacy/v1/legacy.proto";
import weak "audit/v1/audit.proto";

service Inventory {
  option deprecated = true;
  rpc GetItem(GetItemRequest) returns (legacy.v1.Item) {
    option deprecated = true;
    option idempotency_level = NO_SIDE_EFFECTS;
    option (google.api.http) = {
      get: "/v1/items/{id}"
      additional_bindings { post: "/v1/items:get" body: "*" }
      additional_bindings { custom: { kind: "HEAD" path: "/v1/items/{id}" } }
    };
  }
}

message GetItemRequest {
  option deprecated = true;
  string id = 1 [json_name = "itemId"];
  Color color = 2;
  reserved 3, 5 to 7, 100 to max;
  reserved "old_name";
}

enum Color {
  option deprecated = true;
  COLOR_UNSPECIFIED = 0;
  reserved 9;
  reserved "PURPLE";
}
`,
    'legacy/v1/legacy.proto': `syntax = "proto2";
package legacy.v1;

message Item {
  required string id = 1;
  optional group Result = 2 {
    optional string url = 3;
  }
  extensions 100 to 199;
}
`,
  };

  it('prints the declaration options of a method page, and the copy parses back to them', async () => {
    const definition = await parseFiles(SHOP, 'shop/v1/shop.proto');

    const slice = await buildSpecSlice('grpc', definition, {
      kind: 'grpc-method',
      service: 'shop.v1.Inventory',
      method: 'GetItem',
      callKind: 'unary',
    });

    expect(slice).toContain(
      [
        'service Inventory {',
        '  option deprecated = true;',
        '  rpc GetItem(GetItemRequest) returns (legacy.v1.Item) {',
        '    option deprecated = true;',
        '    option idempotency_level = NO_SIDE_EFFECTS;',
        '    option (google.api.http) = {',
        '      get: "/v1/items/{id}"',
        '      additional_bindings {',
        '        post: "/v1/items:get"',
        '        body: "*"',
        '      }',
        '      additional_bindings {',
        '        custom {',
        '          kind: "HEAD"',
        '          path: "/v1/items/{id}"',
        '        }',
        '      }',
        '    };',
        '  }',
        '}',
      ].join('\n'),
    );
    expect(slice).toContain('  string id = 1 [json_name = "itemId"];');
    expect(slice).toContain('  reserved 3, 5 to 7, 100 to max;\n  reserved "old_name";');
    expect(slice).toContain('enum Color {\n  option deprecated = true;');
    await expectSameDeclarations(slice, definition);
  });

  it('prints each file with its own syntax: a proto2 import keeps its labels and groups', async () => {
    const definition = await parseFiles(SHOP, 'shop/v1/shop.proto');

    const slice = await buildSpecSlice('grpc', definition, {
      kind: 'grpc-type',
      name: 'shop.v1.GetItemRequest',
    });
    const itemSlice = await buildSpecSlice('grpc', definition, {
      kind: 'grpc-type',
      name: 'legacy.v1.Item',
    });

    expect(slice).toMatch(/^\/\/ shop\/v1\/shop\.proto\nsyntax = "proto3";\n/);
    expect(slice).toContain(
      'import "legacy/v1/legacy.proto";\nimport weak "audit/v1/audit.proto";',
    );
    expect(itemSlice).toContain(
      [
        '// legacy/v1/legacy.proto',
        'syntax = "proto2";',
        '',
        'package legacy.v1;',
        '',
        'message Item {',
        '  required string id = 1;',
        '  optional group Result = 2 {',
        '    optional string url = 3;',
        '  }',
        '  extensions 100 to 199;',
        '}',
      ].join('\n'),
    );
    await expectSameDeclarations(itemSlice, definition);
  });

  it('prints an editions file with its features, so presence survives the copy', async () => {
    const definition = await parseFiles(
      {
        'orders.proto': `edition = "2023";
package orders.v1;

option features.field_presence = IMPLICIT;

message Order {
  int32 id = 1 [features.field_presence = LEGACY_REQUIRED];
  string note = 2 [features.field_presence = EXPLICIT];
  string label = 3;
  repeated string tags = 4;
  reserved old_note;
}
`,
      },
      'orders.proto',
    );

    const slice = await buildSpecSlice('grpc', definition, {
      kind: 'grpc-type',
      name: 'orders.v1.Order',
    });

    expect(slice).toContain(
      [
        '// orders.proto',
        'edition = "2023";',
        '',
        'package orders.v1;',
        '',
        'option features.field_presence = IMPLICIT;',
        '',
        'message Order {',
        '  int32 id = 1 [features.field_presence = LEGACY_REQUIRED];',
        '  string note = 2 [features.field_presence = EXPLICIT];',
        '  string label = 3;',
        '  repeated string tags = 4;',
        '  reserved old_note;',
        '}',
      ].join('\n'),
    );
    await expectSameDeclarations(slice, definition);
  });

  it('prints the visibility keywords of messages and enums', async () => {
    const definition = await parseFiles(
      {
        'orders.proto': `edition = "2024";
package orders.v1;

export message Order {
  Status status = 1;
  Note note = 2;
  export enum Status {
    STATUS_UNKNOWN = 0;
  }
  local message Note {
    string text = 1;
  }
}
`,
      },
      'orders.proto',
    );

    const slice = await buildSpecSlice('grpc', definition, {
      kind: 'grpc-type',
      name: 'orders.v1.Order',
    });

    expect(slice).toContain('\nexport message Order {');
    expect(slice).toContain('\n  export enum Status {');
    expect(slice).toContain('\n  local message Note {');
    await expectSameDeclarations(slice, definition);
  });
});

/** The slice of a single-file API parsed again: it rejects text that is not valid `.proto`. */
function reparse(slice: string | undefined): Promise<ProtoDefinition> {
  return parseProto({ entry: 'slice.proto', read: async () => slice ?? '' });
}

function parseFiles(files: Record<string, string>, entry: string): Promise<ProtoDefinition> {
  return parseProto({ entry, importPaths: [''], read: async (path) => files[path] });
}

/**
 * Parses each file part of a copy, from its path comment to the next one, and expects every
 * service, message and enum it declares to equal the one in `definition`. Returns their full names.
 */
async function expectSameDeclarations(
  slice: string | undefined,
  definition: ProtoDefinition,
): Promise<string[]> {
  const parts = (slice ?? '').split(/^\/\/ (\S+\.proto)\n(?=syntax |edition )/m);
  const files: Record<string, string> = {};
  for (let part = 1; part < parts.length; part += 2) files[parts[part]] = parts[part + 1];
  const again = await parseFiles(files, parts[1]);
  const declared = (list: Array<{ fullName: string }>) =>
    list.filter((entry) => !entry.fullName.startsWith('google.'));
  const byName = new Map(
    [...definition.services, ...definition.messages, ...definition.enums].map((entry) => [
      entry.fullName,
      entry,
    ]),
  );

  const printed = declared([...again.services, ...again.messages, ...again.enums]);
  expect(printed.length).toBeGreaterThan(0);
  for (const entry of printed) expect(entry).toEqual(byName.get(entry.fullName));
  return printed.map((entry) => entry.fullName);
}
