import { describe, expect, it } from 'vitest';

import type { GrpcCallKind } from '../../../types/proto.js';

import { parseProto } from '../../proto/index.js';
import { populateGrpcStore } from '../../../adapters/grpc/store.js';
import { generateGrpcCodeSample, type GrpcSampleLanguage } from '../index.js';
import { goCamelCase, goPackageOf, pythonModuleOf } from '../names.js';

const FILES: Record<string, string> = {
  'shop/v1/api.proto': `
syntax = "proto3";
package shop.v1;

import "google/protobuf/timestamp.proto";
import "shop/money/v1/money.proto";

option go_package = "github.com/acme/shop/gen/shop/v1;shopv1";

service Orders {
  rpc Place(PlaceRequest) returns (PlaceRequest);
  rpc Watch(PlaceRequest) returns (stream PlaceRequest);
  rpc Upload(stream PlaceRequest) returns (PlaceRequest);
  rpc Chat(stream PlaceRequest) returns (stream PlaceRequest);
}

message PlaceRequest {
  repeated Line lines = 1;
  oneof payment {
    string card_token = 2;
    bool cash = 3;
  }
  shop.money.v1.Currency currency = 4;
  map<string, string> labels = 5;
  int64 total = 6;
  bytes signature = 7;
  google.protobuf.Timestamp pickup_at = 8;
  optional int32 table = 9;

  message Line {
    string sku = 1;
    int32 quantity = 2;
  }
}
`,
  'shop/money/v1/money.proto': `
syntax = "proto3";
package shop.money.v1;

enum Currency {
  CURRENCY_UNSPECIFIED = 0;
  EUR = 1;
}
`,
};

const SAMPLE = {
  lines: [{ sku: 'latte', quantity: 2 }],
  cash: true,
  currency: 'EUR',
  labels: { seasonal: 'yes' },
  total: '9007199254740993',
  signature: 'SGVsbG8=',
  pickup_at: '2026-10-23T09:30:00Z',
  table: 12,
};

type Layout = { files: Record<string, string>; entry: string; importPaths: string[] };

const AT_ROOT: Layout = { files: FILES, entry: 'shop/v1/api.proto', importPaths: [''] };

async function generate(
  language: GrpcSampleLanguage,
  method: string,
  kind: GrpcCallKind,
  { files, entry, importPaths }: Layout = AT_ROOT,
  server?: string,
) {
  const definition = await parseProto({ entry, importPaths, read: async (path) => files[path] });
  const { schemaStore, grpcFiles } = populateGrpcStore(definition);
  return generateGrpcCodeSample(language, {
    call: { service: 'shop.v1.Orders', method, kind, file: entry },
    requestSchemaId: 'components/schemas/shop.v1.PlaceRequest',
    sample: SAMPLE,
    schemas: schemaStore,
    files: grpcFiles ?? {},
    server,
  });
}

describe('gRPC usage examples for a unary call', () => {
  it('grpcurl sends the proto3 JSON sample as it is', async () => {
    expect(await generate('curl', 'Place', 'unary')).toMatchInlineSnapshot(`
      "grpcurl -plaintext \\
        -import-path . \\
        -proto shop/v1/api.proto \\
        -d '{
          "lines": [
            {
              "sku": "latte",
              "quantity": 2
            }
          ],
          "cash": true,
          "currency": "EUR",
          "labels": {
            "seasonal": "yes"
          },
          "total": "9007199254740993",
          "signature": "SGVsbG8=",
          "pickup_at": "2026-10-23T09:30:00Z",
          "table": 12
        }' \\
        localhost:50051 shop.v1.Orders/Place"
    `);
  });

  it('Node.js loads the .proto with proto-loader and passes well-known types in their message shape', async () => {
    expect(await generate('node', 'Place', 'unary')).toMatchInlineSnapshot(`
      "import * as grpc from '@grpc/grpc-js';
      import * as protoLoader from '@grpc/proto-loader';

      const definition = protoLoader.loadSync('shop/v1/api.proto', {
        includeDirs: ['.'],
        keepCase: true,
        longs: String,
        enums: String,
        defaults: true,
        oneofs: true,
      });
      const { Orders } = grpc.loadPackageDefinition(definition).shop.v1;
      const client = new Orders('localhost:50051', grpc.credentials.createInsecure());

      const request = {
        lines: [{ sku: 'latte', quantity: 2 }],
        cash: true,
        currency: 'EUR',
        labels: { seasonal: 'yes' },
        total: '9007199254740993',
        signature: 'SGVsbG8=',
        pickup_at: { seconds: 1792747800, nanos: 0 },
        table: 12,
      };

      client.Place(request, (error, response) => {
        if (error) throw error;
        console.log(response);
      });"
    `);
  });

  it('Python builds the request from the generated classes, importing each file it uses', async () => {
    expect(await generate('python', 'Place', 'unary')).toMatchInlineSnapshot(`
      "import grpc
      from google.protobuf import timestamp_pb2

      from shop.money.v1 import money_pb2
      from shop.v1 import api_pb2
      from shop.v1 import api_pb2_grpc

      with grpc.insecure_channel("localhost:50051") as channel:
          stub = api_pb2_grpc.OrdersStub(channel)
          request = api_pb2.PlaceRequest(
              lines=[api_pb2.PlaceRequest.Line(sku="latte", quantity=2)],
              cash=True,
              currency=money_pb2.EUR,
              labels={"seasonal": "yes"},
              total=9007199254740993,
              signature=b"Hello",
              pickup_at=timestamp_pb2.Timestamp(seconds=1792747800),
              table=12,
          )
          response = stub.Place(request)
          print(response)"
    `);
  });

  it('Go uses go_package, oneof wrappers, pointers for optional fields and well-known helpers', async () => {
    expect(await generate('go', 'Place', 'unary')).toMatchInlineSnapshot(`
      "package main

      import (
        "context"
        "log"

        "google.golang.org/grpc"
        "google.golang.org/grpc/credentials/insecure"
        "google.golang.org/protobuf/proto"
        "google.golang.org/protobuf/types/known/timestamppb"

        moneyv1 "example.com/gen/shop/money/v1"
        shopv1 "github.com/acme/shop/gen/shop/v1"
      )

      func main() {
        conn, err := grpc.NewClient("localhost:50051", grpc.WithTransportCredentials(insecure.NewCredentials()))
        if err != nil {
          log.Fatal(err)
        }
        defer conn.Close()

        client := shopv1.NewOrdersClient(conn)
        request := &shopv1.PlaceRequest{
          Lines:     []*shopv1.PlaceRequest_Line{{Sku: "latte", Quantity: 2}},
          Payment:   &shopv1.PlaceRequest_Cash{Cash: true},
          Currency:  moneyv1.Currency_EUR,
          Labels:    map[string]string{"seasonal": "yes"},
          Total:     9007199254740993,
          Signature: []byte("Hello"),
          PickupAt:  timestamppb.Now(),
          Table:     proto.Int32(12),
        }

        response, err := client.Place(context.Background(), request)
        if err != nil {
          log.Fatal(err)
        }
        log.Println(response)
      }"
    `);
  });
});

describe('gRPC usage examples for streaming calls', () => {
  it.each<[GrpcSampleLanguage, string, GrpcCallKind, string[]]>([
    ['curl', 'Upload', 'client-stream', ['  -d @ \\', "shop.v1.Orders/Upload <<'EOM'", 'EOM']],
    ['node', 'Watch', 'server-stream', ['const call = client.Watch(request);', "call.on('data'"]],
    [
      'node',
      'Upload',
      'client-stream',
      ['const call = client.Upload((error, response) => {', 'call.write(request);', 'call.end();'],
    ],
    [
      'node',
      'Chat',
      'bidi-stream',
      ['const call = client.Chat();', "call.on('data'", 'call.write(request);'],
    ],
    ['python', 'Watch', 'server-stream', ['    for response in stub.Watch(request):']],
    ['python', 'Upload', 'client-stream', ['    response = stub.Upload(iter([request]))']],
    ['python', 'Chat', 'bidi-stream', ['    for response in stub.Chat(iter([request])):']],
    [
      'go',
      'Watch',
      'server-stream',
      ['stream, err := client.Watch(context.Background(), request)', 'stream.Recv()', '"io"'],
    ],
    [
      'go',
      'Upload',
      'client-stream',
      [
        'stream, err := client.Upload(context.Background())',
        'stream.Send(request)',
        'stream.CloseAndRecv()',
      ],
    ],
    ['go', 'Chat', 'bidi-stream', ['stream.Send(request)', 'stream.CloseSend()', 'stream.Recv()']],
  ])('%s %s (%s)', async (language, method, kind, expected) => {
    const code = await generate(language, method, kind);
    for (const line of expected) expect(code).toContain(line);
  });
});

describe('gRPC usage examples for files under import paths', () => {
  const API = FILES['shop/v1/api.proto'];
  const MONEY = FILES['shop/money/v1/money.proto'];
  const UNDER_PROTOS: Layout = {
    files: { 'protos/shop/v1/api.proto': API, 'protos/shop/money/v1/money.proto': MONEY },
    entry: 'protos/shop/v1/api.proto',
    importPaths: ['protos', ''],
  };

  it.each<[string, Layout, string[]]>([
    [
      'every file under one import path',
      UNDER_PROTOS,
      ['  -import-path protos \\', '  -proto shop/v1/api.proto \\'],
    ],
    [
      'the service at the root, its import under an import path',
      {
        files: { 'shop/v1/api.proto': API, 'protos/shop/money/v1/money.proto': MONEY },
        entry: 'shop/v1/api.proto',
        importPaths: ['protos', ''],
      },
      ['  -import-path . \\', '  -import-path protos \\', '  -proto shop/v1/api.proto \\'],
    ],
    [
      'an import next to the importing file',
      {
        files: {
          'shop/v1/api.proto': API.replace('shop/money/v1/money.proto', 'money.proto'),
          'shop/v1/money.proto': MONEY,
        },
        entry: 'shop/v1/api.proto',
        importPaths: [''],
      },
      ['  -import-path . \\', '  -import-path shop/v1 \\', '  -proto shop/v1/api.proto \\'],
    ],
  ])(
    'grpcurl passes the folder of each file and names the service file in it: %s',
    async (_, layout, flags) => {
      const code = await generate('curl', 'Place', 'unary', layout);
      expect(code.split('\n').slice(1, flags.length + 1)).toEqual(flags);
    },
  );

  it('Node.js loads the service file by its name in the import path, passed as includeDirs', async () => {
    expect(await generate('node', 'Place', 'unary', UNDER_PROTOS)).toContain(
      "protoLoader.loadSync('shop/v1/api.proto', {\n  includeDirs: ['protos'],\n",
    );
  });

  it('Python imports the same modules as for the files at the root', async () => {
    expect(await generate('python', 'Place', 'unary', UNDER_PROTOS)).toBe(
      await generate('python', 'Place', 'unary'),
    );
  });
});

describe('gRPC usage examples, edge cases', () => {
  const SOURCE = `
syntax = "proto3";
package acme.grpc;

import "google/protobuf/struct.proto";

service Echo {
  rpc Say(Note) returns (Note);
}

message Note {
  google.protobuf.NullValue nothing = 1;
}
`;

  async function generateNote(language: GrpcSampleLanguage, sample: unknown) {
    const definition = await parseProto({ entry: 'acme.proto', read: async () => SOURCE });
    const { schemaStore, grpcFiles } = populateGrpcStore(definition);
    return generateGrpcCodeSample(language, {
      call: { service: 'acme.grpc.Echo', method: 'Say', kind: 'unary', file: 'acme.proto' },
      requestSchemaId: 'components/schemas/acme.grpc.Note',
      sample,
      schemas: schemaStore,
      files: grpcFiles ?? {},
    });
  }

  it.each<[GrpcSampleLanguage, string]>([
    ['node', "nothing: 'NULL_VALUE'"],
    ['python', 'nothing=struct_pb2.NULL_VALUE'],
    ['go', 'Nothing: structpb.NullValue_NULL_VALUE'],
  ])('%s writes google.protobuf.NullValue as the enum value', async (language, expected) => {
    expect(await generateNote(language, { nothing: null })).toContain(expected);
  });

  it('does not let a Go import alias shadow a name the sample uses', async () => {
    const code = await generateNote('go', {});
    expect(code).toContain('grpc2 "example.com/gen/acme/grpc"');
    expect(code).toContain('client := grpc2.NewEchoClient(conn)');
  });

  it.each<[GrpcSampleLanguage, string[]]>([
    ['python', ['from google.api import launch_stage_pb2', 'stage=launch_stage_pb2.GA']],
    ['go', ['"google.golang.org/genproto/googleapis/api"', 'Stage: api.LaunchStage_GA']],
  ])(
    '%s takes a built-in Google API type from its generated package',
    async (language, expected) => {
      const source = `
syntax = "proto3";
package acme.grpc;

import "google/api/launch_stage.proto";

service Releases {
  rpc Publish(Release) returns (Release);
}

message Release {
  google.api.LaunchStage stage = 1;
}
`;
      const definition = await parseProto({ entry: 'acme.proto', read: async () => source });
      const { schemaStore, grpcFiles } = populateGrpcStore(definition);
      const code = generateGrpcCodeSample(language, {
        call: {
          service: 'acme.grpc.Releases',
          method: 'Publish',
          kind: 'unary',
          file: 'acme.proto',
        },
        requestSchemaId: 'components/schemas/acme.grpc.Release',
        sample: { stage: 'GA' },
        schemas: schemaStore,
        files: grpcFiles ?? {},
      });
      for (const line of expected) expect(code).toContain(line);
    },
  );
});

describe('gRPC usage examples for a configured server', () => {
  it('opens a TLS connection to a grpcs:// server in every language', async () => {
    const server = 'grpcs://grpc.example.com:443';

    const curl = await generate('curl', 'Place', 'unary', AT_ROOT, server);
    expect(curl.startsWith('grpcurl \\\n')).toBe(true);
    expect(curl).not.toContain('-plaintext');
    expect(curl).toContain('\n  grpc.example.com:443 shop.v1.Orders/Place');

    expect(await generate('node', 'Place', 'unary', AT_ROOT, server)).toContain(
      "new Orders('grpc.example.com:443', grpc.credentials.createSsl());",
    );

    expect(await generate('python', 'Place', 'unary', AT_ROOT, server)).toContain(
      'with grpc.secure_channel("grpc.example.com:443", grpc.ssl_channel_credentials()) as channel:',
    );

    const go = await generate('go', 'Place', 'unary', AT_ROOT, server);
    expect(go).toContain(
      'grpc.NewClient("grpc.example.com:443", grpc.WithTransportCredentials(credentials.NewTLS(&tls.Config{})))',
    );
    expect(go).toContain('  "crypto/tls"');
    expect(go).toContain('  "google.golang.org/grpc/credentials"\n');
    expect(go).not.toContain('insecure');
  });

  it('opens a plaintext connection to a grpc:// or scheme-less server', async () => {
    for (const server of ['grpc://api.example.com:50051', 'api.example.com:50051']) {
      expect(await generate('curl', 'Place', 'unary', AT_ROOT, server)).toContain(
        'grpcurl -plaintext \\\n',
      );
      expect(await generate('node', 'Place', 'unary', AT_ROOT, server)).toContain(
        "new Orders('api.example.com:50051', grpc.credentials.createInsecure());",
      );
      expect(await generate('python', 'Place', 'unary', AT_ROOT, server)).toContain(
        'grpc.insecure_channel("api.example.com:50051")',
      );
      expect(await generate('go', 'Place', 'unary', AT_ROOT, server)).toContain(
        'grpc.NewClient("api.example.com:50051", grpc.WithTransportCredentials(insecure.NewCredentials()))',
      );
    }
  });
});

describe('gRPC naming rules', () => {
  it.each([
    ['menu_item_id', 'MenuItemId'],
    ['Order.Line', 'Order_Line'],
    ['foo_bar2baz', 'FooBar2Baz'],
    ['_private', 'XPrivate'],
    ['http_2_server', 'Http_2Server'],
  ])('goCamelCase(%s) is %s', (name, expected) => {
    expect(goCamelCase(name)).toBe(expected);
  });

  it('derives Go imports from go_package, or from the proto package when it is missing', () => {
    expect(
      goPackageOf('a.proto', {
        'a.proto': {
          package: 'cafe.v1',
          goPackage: 'github.com/acme/gen/cafe/v1;cafepb',
        },
      }),
    ).toEqual({ importPath: 'github.com/acme/gen/cafe/v1', alias: 'cafepb' });
    expect(goPackageOf('a.proto', { 'a.proto': { package: 'cafe.menu.v1' } })).toEqual({
      importPath: 'example.com/gen/cafe/menu/v1',
      alias: 'menuv1',
    });
  });

  it('derives Python modules from the file path', () => {
    expect(pythonModuleOf('cafe.proto', {}, '_pb2')).toEqual({
      name: 'cafe_pb2',
      importLine: 'import cafe_pb2',
    });
    expect(
      pythonModuleOf('temporal/api/workflow-service/v1/service.proto', {}, '_pb2_grpc'),
    ).toEqual({
      name: 'service_pb2_grpc',
      importLine: 'from temporal.api.workflow_service.v1 import service_pb2_grpc',
    });
  });
});
