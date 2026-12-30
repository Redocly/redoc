import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, vi } from 'vitest';

import type { ProtoReader } from '../parse-proto.js';

import { parseProto } from '../parse-proto.js';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');

function memoryReader(files: Record<string, string>, requested: string[] = []): ProtoReader {
  return async (path) => {
    requested.push(path);
    return files[path];
  };
}

const fixtureReader: ProtoReader = async (path) => {
  try {
    return await readFile(join(FIXTURES, path), 'utf8');
  } catch {
    return undefined;
  }
};

const parseSource = (source: string) =>
  parseProto({ entry: 'api.proto', read: memoryReader({ 'api.proto': source }) });

describe('parseProto', () => {
  it('resolves imports against each import path, loading a file once whatever path names it', async () => {
    // order.proto imports "shared/types.proto" while user.proto imports "proto/shared/types.proto".
    const definition = await parseProto({
      entry: 'ecommerce-api.proto',
      read: fixtureReader,
      importPaths: ['', 'proto'],
    });

    expect(definition.files.map((file) => file.path)).toEqual([
      'ecommerce-api.proto',
      'proto/shared/types.proto',
      'proto/models/user.proto',
      'proto/models/product.proto',
      'proto/services/v1/order.proto',
    ]);
    expect(
      definition.services[0].methods.map((method) => [method.requestType, method.responseType]),
    ).toEqual([
      ['ecommerce.CreateUserRequest', 'models.User'],
      ['ecommerce.GetUserRequest', 'models.User'],
      ['ecommerce.ListProductsRequest', 'ecommerce.ListProductsResponse'],
      ['ecommerce.GetProductRequest', 'models.Product'],
      ['ecommerce.CreateOrderRequest', 'services.v1.Order'],
      ['ecommerce.GetOrderRequest', 'services.v1.Order'],
      ['ecommerce.ListOrdersRequest', 'ecommerce.ListOrdersResponse'],
    ]);

    const messages = definition.messages.map((message) => message.fullName);
    expect(messages.slice(0, 10)).toEqual([
      'ecommerce.CreateUserRequest',
      'ecommerce.GetUserRequest',
      'ecommerce.ListProductsRequest',
      'ecommerce.ListProductsResponse',
      'ecommerce.GetProductRequest',
      'ecommerce.CreateOrderRequest',
      'ecommerce.OrderItemRequest',
      'ecommerce.GetOrderRequest',
      'ecommerce.ListOrdersRequest',
      'ecommerce.ListOrdersResponse',
    ]);
    expect(messages.slice(10).sort()).toEqual([
      'models.Category',
      'models.Product',
      'models.User',
      'models.UserProfile',
      'services.v1.Order',
      'services.v1.OrderItem',
      'shared.Address',
      'shared.Money',
    ]);
    expect(definition.enums.map((protoEnum) => protoEnum.fullName).sort()).toEqual([
      'services.v1.OrderStatus',
      'shared.Status',
    ]);
  });

  it('keeps each file its own options, also when files share a package', async () => {
    const definition = await parseProto({
      entry: 'a.proto',
      read: memoryReader({
        'a.proto':
          'syntax = "proto3";\noption java_multiple_files = true;\npackage p;\nimport "b.proto";\noption go_package = "example.com/a;a";\n',
        'b.proto': 'syntax = "proto3";\npackage p;\noption go_package = "example.com/b;b";\n',
      }),
    });

    expect(definition.files.map(({ path, options }) => ({ path, options }))).toEqual([
      { path: 'a.proto', options: { java_multiple_files: true, go_package: 'example.com/a;a' } },
      { path: 'b.proto', options: { go_package: 'example.com/b;b' } },
    ]);
  });

  it('records the syntax of each file, which can differ from the entry file', async () => {
    const definition = await parseProto({
      entry: 'a.proto',
      read: memoryReader({
        'a.proto':
          'syntax = "proto3";\npackage p;\nimport "b.proto";\nimport "c.proto";\nimport "google/protobuf/descriptor.proto";\n',
        'b.proto': 'syntax = "proto2";\npackage p;\n',
        'c.proto': 'edition = "2023";\npackage p;\n',
      }),
    });

    expect(
      definition.files.map(({ path, syntax, edition }) => ({ path, syntax, edition })),
    ).toEqual([
      { path: 'a.proto', syntax: 'proto3' },
      { path: 'b.proto', syntax: 'proto2' },
      { path: 'c.proto', syntax: 'editions', edition: '2023' },
      { path: 'google/protobuf/descriptor.proto', syntax: 'proto2' },
    ]);
  });

  it('loads each file of an import cycle once, the entry included', async () => {
    const definition = await parseProto({
      entry: './protos/a.proto',
      read: memoryReader({
        'protos/a.proto':
          'syntax = "proto3";\npackage p;\nimport "b.proto";\nmessage A { B b = 1; }\n',
        'protos/b.proto':
          'syntax = "proto3";\npackage p;\nimport "a.proto";\nmessage B { A a = 1; }\n',
      }),
    });

    expect(definition.files.map((file) => file.path)).toEqual(['protos/a.proto', 'protos/b.proto']);
    expect(definition.messages.map((message) => message.fullName)).toEqual(['p.A', 'p.B']);
  });

  it('reports an import that is not found, naming the file that imports it, and keeps parsing', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const definition = await parseSource(
      'syntax = "proto3";\npackage shop;\nimport "validate/validate.proto";\n' +
        'message Order { string id = 1 [(validate.rules).string.min_len = 1]; }\n',
    );

    expect(definition.messages.map((message) => message.fullName)).toEqual(['shop.Order']);
    expect(consoleError).toHaveBeenCalledWith(
      '[api-docs] %s:',
      'invalidValue',
      expect.objectContaining({
        name: 'ProtoParseError',
        file: 'api.proto',
        message:
          'Import "validate/validate.proto" in "api.proto" was not found ' +
          '(looked for validate/validate.proto).',
      }),
    );
    consoleError.mockRestore();
  });

  it('gives an import that is not found to onMissingImport instead of reporting it', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onMissingImport = vi.fn();
    await parseProto({
      entry: 'api/cafe.proto',
      read: memoryReader({
        'api/cafe.proto': 'syntax = "proto3";\npackage cafe;\nimport "menu.proto";\nmessage A {}\n',
      }),
      importPaths: ['protos'],
      onMissingImport,
    });

    expect(onMissingImport).toHaveBeenCalledExactlyOnceWith({
      importName: 'menu.proto',
      file: 'api/cafe.proto',
      searched: ['protos/menu.proto', 'api/menu.proto', 'menu.proto'],
      message:
        'Import "menu.proto" in "api/cafe.proto" was not found (looked for protos/menu.proto, api/menu.proto, menu.proto).',
    });
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('resolves an import from the nearest parent folder that has it', async () => {
    const definition = await parseProto({
      entry: 'protos/acme/orders/v1/orders.proto',
      read: memoryReader({
        'protos/acme/orders/v1/orders.proto':
          'syntax = "proto3";\npackage acme.orders.v1;\nimport "acme/common/v1/money.proto";\n' +
          'import "acme/orders/v1/status.proto";\n' +
          'message Order { acme.common.v1.Money total = 1; Status status = 2; }\n',
        'protos/acme/common/v1/money.proto':
          'syntax = "proto3";\npackage acme.common.v1;\nimport "acme/common/v1/currency.proto";\n' +
          'message Money { Currency currency = 1; }\n',
        'protos/acme/common/v1/currency.proto':
          'syntax = "proto3";\npackage acme.common.v1;\nenum Currency { CURRENCY_UNSPECIFIED = 0; }\n',
        'protos/acme/orders/v1/status.proto':
          'syntax = "proto3";\npackage acme.orders.v1;\nenum Status { STATUS_UNSPECIFIED = 0; }\n',
      }),
      importPaths: [''],
    });

    expect(definition.files.map((file) => file.path)).toEqual([
      'protos/acme/orders/v1/orders.proto',
      'protos/acme/common/v1/money.proto',
      'protos/acme/common/v1/currency.proto',
      'protos/acme/orders/v1/status.proto',
    ]);
  });

  it('keeps the import paths and the folder of the importing file ahead of its parent folders', async () => {
    const definition = await parseProto({
      entry: 'protos/acme/v1/api.proto',
      read: memoryReader({
        'protos/acme/v1/api.proto':
          'syntax = "proto3";\nimport "acme/v1/money.proto";\nimport "local.proto";\nmessage A {}\n',
        'vendor/acme/v1/money.proto': 'syntax = "proto3";\nmessage VendorMoney {}\n',
        'protos/acme/v1/money.proto': 'syntax = "proto3";\nmessage ProtosMoney {}\n',
        'protos/acme/v1/local.proto': 'syntax = "proto3";\nmessage Local {}\n',
        'protos/local.proto': 'syntax = "proto3";\nmessage RootLocal {}\n',
      }),
      importPaths: ['vendor'],
    });

    expect(definition.files.map((file) => file.path)).toEqual([
      'protos/acme/v1/api.proto',
      'vendor/acme/v1/money.proto',
      'protos/acme/v1/local.proto',
    ]);
  });

  it('uses the copy in the nearest parent folder and reports the others whose text differs', async () => {
    const onAmbiguousImport = vi.fn();
    const money = 'syntax = "proto3";\npackage common;\nmessage Money { int64 units = 1; }\n';
    const definition = await parseProto({
      entry: 'protos/billing/v1/invoice.proto',
      read: memoryReader({
        'protos/billing/v1/invoice.proto':
          'syntax = "proto3";\npackage billing.v1;\nimport "common/money.proto";\n' +
          'message Invoice { common.Money total = 1; }\n',
        'protos/billing/common/money.proto': money,
        'protos/common/money.proto': money.replace('int64 units', 'string units'),
        'common/money.proto': money,
      }),
      onAmbiguousImport,
    });

    expect(definition.files.map((file) => file.path)).toEqual([
      'protos/billing/v1/invoice.proto',
      'protos/billing/common/money.proto',
    ]);
    expect(onAmbiguousImport).toHaveBeenCalledExactlyOnceWith({
      importName: 'common/money.proto',
      file: 'protos/billing/v1/invoice.proto',
      found: ['protos/billing/common/money.proto', 'protos/common/money.proto'],
      message:
        'Import "common/money.proto" in "protos/billing/v1/invoice.proto" matches 2 files; ' +
        'using protos/billing/common/money.proto.',
    });
  });

  it('resolves each import from the parent folders of its importing file, whatever folder an earlier import came from', async () => {
    const onAmbiguousImport = vi.fn();
    const money = 'syntax = "proto3";\npackage common;\nmessage Money { int64 units = 1; }\n';
    const definition = await parseProto({
      entry: 'protos/billing/v1/invoice.proto',
      read: memoryReader({
        'protos/billing/v1/invoice.proto':
          'syntax = "proto3";\npackage billing.v1;\nimport "other/x.proto";\n' +
          'import "common/money.proto";\nmessage Invoice { common.Money total = 1; }\n',
        'protos/other/x.proto': 'syntax = "proto3";\npackage other;\nmessage X {}\n',
        'protos/billing/common/money.proto': money,
        'protos/common/money.proto': money.replace('int64 units', 'string units'),
      }),
      importPaths: [''],
      onAmbiguousImport,
    });

    expect(definition.files.map((file) => file.path)).toEqual([
      'protos/billing/v1/invoice.proto',
      'protos/other/x.proto',
      'protos/billing/common/money.proto',
    ]);
    expect(onAmbiguousImport).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        importName: 'common/money.proto',
        found: ['protos/billing/common/money.proto', 'protos/common/money.proto'],
      }),
    );
  });

  it('never reads an import path that has a backslash, which can leave the root on Windows', async () => {
    const requested: string[] = [];
    const onMissingImport = vi.fn();
    await parseProto({
      entry: 'api.proto',
      read: memoryReader(
        { 'api.proto': 'syntax = "proto3";\nimport "..\\\\secret.proto";\nmessage A {}\n' },
        requested,
      ),
      onMissingImport,
    });

    expect(requested).toEqual(['api.proto']);
    expect(onMissingImport).toHaveBeenCalledWith(expect.objectContaining({ searched: [] }));
  });

  it('keeps the written name of a type that only a missing import declares, and resolves the rest', async () => {
    const definition = await parseProto({
      entry: 'api.proto',
      read: memoryReader({
        'api.proto':
          'syntax = "proto3";\npackage shop;\nimport "money.proto";\nimport "item.proto";\n' +
          'message Order { Money total = 1; Item item = 2; }\n' +
          'service Orders { rpc Get(Order) returns (Receipt); }\n' +
          'extend Ledger { string note = 50000; }\n',
        'item.proto': 'syntax = "proto3";\npackage shop;\nmessage Item { string id = 1; }\n',
      }),
      onMissingImport: () => {},
    });

    expect(definition.messages.map((message) => message.fullName)).toEqual([
      'shop.Order',
      'shop.Item',
    ]);
    expect(definition.messages[0].fields).toMatchObject([
      { name: 'total', type: 'Money' },
      { name: 'item', type: 'shop.Item', typeKind: 'message' },
    ]);
    expect(definition.services[0].methods[0]).toMatchObject({
      requestType: 'shop.Order',
      responseType: 'Receipt',
    });
  });

  it('resolves the response type of a method whose request type only a missing import declares', async () => {
    const definition = await parseProto({
      entry: 'api.proto',
      read: memoryReader({
        'api.proto':
          'syntax = "proto3";\npackage shop;\nimport "money.proto";\nimport "receipt.proto";\n' +
          'service Payments { rpc Pay(common.Money) returns (Receipt); }\n',
        'receipt.proto': 'syntax = "proto3";\npackage shop;\nmessage Receipt { string id = 1; }\n',
      }),
      onMissingImport: () => {},
    });

    expect(definition.services[0].methods[0]).toMatchObject({
      requestType: 'common.Money',
      responseType: 'shop.Receipt',
    });
    expect(definition.messages.map((message) => message.fullName)).toEqual(['shop.Receipt']);
  });

  it('keeps proto2 required fields required when an import is missing', async () => {
    const definition = await parseProto({
      entry: 'api.proto',
      read: memoryReader({
        'api.proto':
          'syntax = "proto2";\npackage shop;\nimport "money.proto";\n' +
          'message Order { required string id = 1; optional Money total = 2; }\n',
      }),
      onMissingImport: () => {},
    });

    expect(definition.messages[0].fields).toMatchObject([
      { name: 'id', cardinality: 'required' },
      { name: 'total', type: 'Money' },
    ]);
  });

  it.each([
    {
      problem: 'a missing entry file',
      files: {},
      message: 'Cannot read "api.proto".',
      file: 'api.proto',
    },
    {
      problem: 'a syntax error',
      files: { 'api.proto': 'syntax = "proto3";\nmessage A {\n  string = 1;\n}\n' },
      message: "illegal name '=' (api.proto, line 3)",
      file: 'api.proto',
    },
    {
      problem: 'a type that does not resolve',
      files: {
        'api.proto': 'syntax = "proto3";\npackage shop;\nimport "order.proto";\n',
        'order.proto': 'syntax = "proto3";\npackage shop;\nmessage Order { Money total = 1; }\n',
      },
      message: "no such Type or Enum 'Money' in Type .shop.Order (order.proto)",
      file: 'order.proto',
    },
    {
      problem: 'a method type that does not resolve',
      files: {
        'api.proto':
          'syntax = "proto3";\npackage shop;\nservice Orders { rpc Get(Missing) returns (Missing); }\n',
      },
      message: 'no such type: Missing (api.proto)',
      file: 'api.proto',
    },
    {
      problem: 'an extension of a type that is not imported',
      files: {
        'api.proto': 'syntax = "proto3";\npackage shop;\nimport "options.proto";\nmessage A {}\n',
        'options.proto':
          'syntax = "proto3";\npackage shop;\nextend google.protobuf.MethodOptions { string tag = 50000; }\n',
      },
      message: 'Cannot resolve "extend google.protobuf.MethodOptions" (options.proto)',
      file: 'options.proto',
    },
  ])('reports $problem with the file it is in', async ({ files, message, file }) => {
    await expect(
      parseProto({ entry: 'api.proto', read: memoryReader(files) }),
    ).rejects.toMatchObject({ name: 'ProtoParseError', message, file });
  });

  it('never reads above the root', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const requested: string[] = [];
    await parseProto({
      entry: 'protos/api.proto',
      read: memoryReader(
        { 'protos/api.proto': 'syntax = "proto3";\nimport "../../secret.proto";\n' },
        requested,
      ),
      importPaths: ['..'],
    });

    expect(consoleError).toHaveBeenCalledWith(
      '[api-docs] %s:',
      'invalidValue',
      expect.objectContaining({
        message: 'Import "../../secret.proto" in "protos/api.proto" was not found.',
      }),
    );
    expect(requested).toEqual(['protos/api.proto']);
    consoleError.mockRestore();
  });

  it('models proto3 messages: presence, maps, oneofs, JSON names, comments and reserved', async () => {
    const definition = await parseSource(`
syntax = "proto3";

package acme.billing.v1;

// An invoice.
message Invoice {
  // Leading comment.
  string invoice_id = 1;
  int64 amount_cents = 2 [json_name = "amount", deprecated = true]; // Trailing comment.
  optional string note = 3;
  map<string, LineItem> items = 4;
  oneof payment {
    // Card token.
    string card = 5;
    string bank_account = 6;
  }
  Status status = 7;
  repeated int32 codes = 8 [packed = false];

  reserved 9, 20 to 30, 100 to max;
  reserved "legacy_id";

  message LineItem {
    string sku = 1;
  }

  enum Status {
    STATUS_UNSPECIFIED = 0;
  }
}
`);

    expect(definition).toMatchObject({ syntax: 'proto3', package: 'acme.billing.v1' });
    expect(definition.messages).toEqual([
      {
        name: 'Invoice',
        fullName: 'acme.billing.v1.Invoice',
        file: 'api.proto',
        description: 'An invoice.',
        fields: [
          {
            name: 'invoice_id',
            jsonName: 'invoiceId',
            number: 1,
            type: 'string',
            typeKind: 'scalar',
            cardinality: 'singular',
            description: 'Leading comment.',
          },
          {
            name: 'amount_cents',
            jsonName: 'amount',
            number: 2,
            type: 'int64',
            typeKind: 'scalar',
            cardinality: 'singular',
            description: 'Trailing comment.',
            deprecated: true,
          },
          {
            name: 'note',
            jsonName: 'note',
            number: 3,
            type: 'string',
            typeKind: 'scalar',
            cardinality: 'optional',
          },
          {
            name: 'items',
            jsonName: 'items',
            number: 4,
            type: 'acme.billing.v1.Invoice.LineItem',
            typeKind: 'message',
            cardinality: 'map',
            keyType: 'string',
          },
          {
            name: 'card',
            jsonName: 'card',
            number: 5,
            type: 'string',
            typeKind: 'scalar',
            cardinality: 'singular',
            oneof: 'payment',
            description: 'Card token.',
          },
          {
            name: 'bank_account',
            jsonName: 'bankAccount',
            number: 6,
            type: 'string',
            typeKind: 'scalar',
            cardinality: 'singular',
            oneof: 'payment',
          },
          {
            name: 'status',
            jsonName: 'status',
            number: 7,
            type: 'acme.billing.v1.Invoice.Status',
            typeKind: 'enum',
            cardinality: 'singular',
          },
          {
            name: 'codes',
            jsonName: 'codes',
            number: 8,
            type: 'int32',
            typeKind: 'scalar',
            cardinality: 'repeated',
            options: { packed: false },
          },
        ],
        oneofs: [{ name: 'payment', fields: ['card', 'bank_account'] }],
        reserved: {
          ranges: [
            { start: 9, end: 9 },
            { start: 20, end: 30 },
            { start: 100, end: 'max' },
          ],
          names: ['legacy_id'],
        },
      },
      {
        name: 'LineItem',
        fullName: 'acme.billing.v1.Invoice.LineItem',
        file: 'api.proto',
        parent: 'acme.billing.v1.Invoice',
        fields: [
          {
            name: 'sku',
            jsonName: 'sku',
            number: 1,
            type: 'string',
            typeKind: 'scalar',
            cardinality: 'singular',
          },
        ],
        oneofs: [],
      },
    ]);
    expect(definition.enums).toEqual([
      {
        name: 'Status',
        fullName: 'acme.billing.v1.Invoice.Status',
        file: 'api.proto',
        parent: 'acme.billing.v1.Invoice',
        values: [{ name: 'STATUS_UNSPECIFIED', number: 0 }],
      },
    ]);
  });

  it('models proto2 required fields, defaults and extension ranges, leaving extensions out', async () => {
    const definition = await parseSource(`
syntax = "proto2";
package legacy;

message Account {
  required string id = 1;
  optional int32 retries = 2 [default = 3];
  extensions 100 to max;
}

extend Account {
  optional string nickname = 100;
}
`);

    expect(definition.syntax).toBe('proto2');
    expect(definition.messages).toEqual([
      {
        name: 'Account',
        fullName: 'legacy.Account',
        file: 'api.proto',
        fields: [
          {
            name: 'id',
            jsonName: 'id',
            number: 1,
            type: 'string',
            typeKind: 'scalar',
            cardinality: 'required',
          },
          {
            name: 'retries',
            jsonName: 'retries',
            number: 2,
            type: 'int32',
            typeKind: 'scalar',
            cardinality: 'singular',
            defaultValue: 3,
          },
        ],
        oneofs: [],
        extensionRanges: [{ start: 100, end: 'max' }],
      },
    ]);
  });

  it('marks the field a proto2 group declares, not another field of the group type', async () => {
    const definition = await parseSource(`
syntax = "proto2";
package legacy;

message Item {
  optional group Result = 1 {
    optional string url = 2;
  }
  optional Result other = 3;
}
`);

    const item = definition.messages.find((message) => message.fullName === 'legacy.Item');
    expect(item?.fields.map(({ name, type, group }) => ({ name, type, group }))).toEqual([
      { name: 'result', type: 'legacy.Item.Result', group: true },
      { name: 'other', type: 'legacy.Item.Result' },
    ]);
  });

  it('models enums: aliases, value comments and deprecation, and reserved values', async () => {
    const definition = await parseSource(`
syntax = "proto3";
package shop;

// Where an order is.
enum State {
  option allow_alias = true;
  STATE_UNSPECIFIED = 0; // Not set.
  // Paid in full.
  PAID = 1;
  SETTLED = 1 [deprecated = true];
  reserved 5, 10 to max;
  reserved "REFUNDED";
}
`);

    expect(definition.enums).toEqual([
      {
        name: 'State',
        fullName: 'shop.State',
        file: 'api.proto',
        description: 'Where an order is.',
        values: [
          { name: 'STATE_UNSPECIFIED', number: 0, description: 'Not set.' },
          { name: 'PAID', number: 1, description: 'Paid in full.' },
          { name: 'SETTLED', number: 1, deprecated: true, aliasOf: 'PAID' },
        ],
        reserved: {
          ranges: [
            { start: 5, end: 5 },
            { start: 10, end: 'max' },
          ],
          names: ['REFUNDED'],
        },
      },
    ]);
  });

  it('resolves the bundled google.api option files without a copy on the import path', async () => {
    const requested: string[] = [];
    const onMissingImport = vi.fn();
    const definition = await parseProto({
      entry: 'library.proto',
      read: memoryReader(
        {
          'library.proto': `
syntax = "proto3";
package acme.v1;

import "google/api/client.proto";
import "google/api/field_behavior.proto";
import "google/api/resource.proto";

service Library {
  option (google.api.default_host) = "library.example.com";

  rpc GetShelf(GetShelfRequest) returns (Shelf) {
    option (google.api.method_signature) = "name";
  }
}

message GetShelfRequest {
  string name = 1 [
    (google.api.field_behavior) = REQUIRED,
    (google.api.resource_reference).type = "library.example.com/Shelf"
  ];
}

message Shelf {
  option (google.api.resource) = {
    type: "library.example.com/Shelf"
    pattern: "shelves/{shelf}"
  };

  string name = 1 [(google.api.field_behavior) = IDENTIFIER];
  google.api.LaunchStage stage = 2;
}
`,
        },
        requested,
      ),
      onMissingImport,
    });

    expect(requested).toEqual(['library.proto']);
    expect(onMissingImport).not.toHaveBeenCalled();
    expect(definition.files.filter((file) => file.bundled).map((file) => file.path)).toEqual([
      'google/api/launch_stage.proto',
      'google/protobuf/descriptor.proto',
      'google/protobuf/duration.proto',
      'google/api/client.proto',
      'google/api/field_behavior.proto',
      'google/api/resource.proto',
    ]);
    const request = definition.messages.find(
      (message) => message.fullName === 'acme.v1.GetShelfRequest',
    );
    expect(request?.fields[0].options?.['(google.api.field_behavior)']).toBe('REQUIRED');
    expect(definition.enums.map((protoEnum) => [protoEnum.fullName, protoEnum.file])).toEqual([
      ['google.api.LaunchStage', 'google/api/launch_stage.proto'],
    ]);
  });

  it('models methods with HTTP bindings from the bundled google.api annotations', async () => {
    const requested: string[] = [];
    const definition = await parseProto({
      entry: 'library.proto',
      read: memoryReader(
        {
          'library.proto': `
syntax = "proto3";
package acme.v1;

import "google/api/annotations.proto";
import "google/protobuf/empty.proto";

// Manages shelves.
service Library {
  // Gets a shelf.
  rpc GetShelf(Shelf) returns (Shelf) {
    option idempotency_level = NO_SIDE_EFFECTS;
    option (google.api.http) = {
      get: "/v1/{name=shelves/*}"
      additional_bindings { get: "/v1/legacy/{name=shelves/*}" }
      additional_bindings { custom: { kind: "HEAD" path: "/v1/{name=shelves/*}" } }
    };
  }
  rpc Upload(stream Shelf) returns (google.protobuf.Empty) {
    option deprecated = true;
    option (google.api.http) = { post: "/v1/shelves:upload" body: "*" };
  }
  rpc Watch(Shelf) returns (stream Shelf);
  rpc Sync(stream Shelf) returns (stream Shelf);
}

message Shelf {
  string name = 1;
}
`,
        },
        requested,
      ),
    });

    expect(requested).toEqual(['library.proto']);
    expect(definition.files.filter((file) => file.bundled).map((file) => file.path)).toEqual([
      'google/api/http.proto',
      'google/protobuf/descriptor.proto',
      'google/api/annotations.proto',
      'google/protobuf/empty.proto',
    ]);
    expect(definition.messages.map((message) => [message.fullName, message.file])).toEqual([
      ['acme.v1.Shelf', 'library.proto'],
      ['google.protobuf.Empty', 'google/protobuf/empty.proto'],
    ]);
    expect(definition.services).toEqual([
      {
        name: 'Library',
        fullName: 'acme.v1.Library',
        file: 'library.proto',
        description: 'Manages shelves.',
        methods: [
          {
            name: 'GetShelf',
            path: '/acme.v1.Library/GetShelf',
            description: 'Gets a shelf.',
            requestType: 'acme.v1.Shelf',
            responseType: 'acme.v1.Shelf',
            requestStream: false,
            responseStream: false,
            idempotencyLevel: 'NO_SIDE_EFFECTS',
            http: [
              { method: 'GET', path: '/v1/{name=shelves/*}' },
              { method: 'GET', path: '/v1/legacy/{name=shelves/*}' },
              { method: 'HEAD', path: '/v1/{name=shelves/*}' },
            ],
          },
          {
            name: 'Upload',
            path: '/acme.v1.Library/Upload',
            deprecated: true,
            requestType: 'acme.v1.Shelf',
            responseType: 'google.protobuf.Empty',
            requestStream: true,
            responseStream: false,
            http: [{ method: 'POST', path: '/v1/shelves:upload', body: '*' }],
          },
          {
            name: 'Watch',
            path: '/acme.v1.Library/Watch',
            requestType: 'acme.v1.Shelf',
            responseType: 'acme.v1.Shelf',
            requestStream: false,
            responseStream: true,
          },
          {
            name: 'Sync',
            path: '/acme.v1.Library/Sync',
            requestType: 'acme.v1.Shelf',
            responseType: 'acme.v1.Shelf',
            requestStream: true,
            responseStream: true,
          },
        ],
      },
    ]);
  });

  it('keeps custom options with their structure, repeated ones as arrays', async () => {
    const definition = await parseSource(`
syntax = "proto3";
package acme.v1;

import "google/protobuf/descriptor.proto";

extend google.protobuf.FieldOptions {
  Rules rules = 50001;
  repeated string behavior = 50002;
}

message Rules {
  int32 min_len = 1;
}

message User {
  string email = 1 [(rules).min_len = 3, (behavior) = "REQUIRED", (behavior) = "IMMUTABLE"];
}
`);

    expect(definition.messages.find((message) => message.name === 'User')?.fields).toEqual([
      expect.objectContaining({
        name: 'email',
        options: { '(rules)': { min_len: 3 }, '(behavior)': ['REQUIRED', 'IMMUTABLE'] },
      }),
    ]);
  });

  it('does not load a file that is imported for its options only', async () => {
    const onMissingImport = vi.fn();
    const definition = await parseProto({
      entry: 'a.proto',
      read: memoryReader({
        'a.proto':
          'edition = "2024";\npackage p;\nimport option "rules.proto";\nmessage A { string id = 1 [(rules).min_len = 3]; }\n',
      }),
      onMissingImport,
    });

    expect(onMissingImport).not.toHaveBeenCalled();
    expect(definition.messages.map((message) => message.fullName)).toEqual(['p.A']);
  });

  it.each([
    { header: 'syntax = "proto3";', expected: { syntax: 'proto3' } },
    { header: "// Copyright.\n\n\nsyntax = 'proto2';", expected: { syntax: 'proto2' } },
    { header: '', expected: { syntax: 'proto2' } },
    { header: '/*\nsyntax = "proto2";\n*/\nsyntax = "proto3";', expected: { syntax: 'proto3' } },
    { header: 'edition = "2023";', expected: { syntax: 'editions', edition: '2023' } },
    { header: 'edition = "2024";', expected: { syntax: 'editions', edition: '2024' } },
    { header: 'edition = "2026";', expected: { syntax: 'editions', edition: '2026' } },
  ])('reads the syntax from `$header`', async ({ header, expected }) => {
    const definition = await parseSource(`${header}\npackage p;\nmessage M {}\n`);

    expect({ syntax: definition.syntax, edition: definition.edition }).toEqual(expected);
  });
});
