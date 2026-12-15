import { describe, expect, it } from 'vitest';

import { buildItems } from '../../../adapters/build.js';
import { markdocParser } from '../../../components/markdoc/markdocParser.js';
import { parseProto } from '../../proto/index.js';
import { ApiDocsSearchIndexer } from '../indexer/index.js';

const SOURCE = `
syntax = "proto3";
package cafe.v1;

import "google/protobuf/empty.proto";

service OrderService {
  // Places an order.
  rpc PlaceOrder(Order) returns (Order);
  // Streams the status of an order.
  rpc WatchOrder(Order) returns (stream Order);
  // Cancels an order.
  rpc CancelOrder(Order) returns (google.protobuf.Empty);
}

message Order {
  string id = 1;
  // The size of the cup.
  CupSize cup_size = 2;
  // Who pays for the order.
  Customer payer = 3;
  // Who gets the order.
  Customer recipient = 4;
  // The extra items of the order.
  repeated Extra extras = 5;
}

message Customer {
  // The name on the cup.
  string display_name = 1;
}

message Extra {
  // The syrup flavor.
  string syrup = 1;
}

// How much coffee the cup holds.
enum CupSize {
  CUP_SIZE_UNSPECIFIED = 0;
  CUP_SIZE_SMALL = 1;
}
`;

async function indexedDocs() {
  const document = await parseProto({
    entry: 'cafe.proto',
    read: async (path) => (path === 'cafe.proto' ? SOURCE : undefined),
  });
  const { items, store } = await buildItems({
    type: 'grpc',
    document,
    basePath: '/cafe',
    options: {},
    markdownParser: markdocParser,
  });
  return [...new ApiDocsSearchIndexer({ basePath: '/cafe', store }).documents(items)];
}

async function indexedDoc(title: string) {
  const doc = (await indexedDocs()).find((candidate) => candidate.title === title);
  if (!doc) throw new Error(`No search document has the title ${title}`);
  return doc;
}

const rowNames = (doc: Awaited<ReturnType<typeof indexedDoc>>) =>
  (doc.parameters ?? []).map((row) => [...(row.path ?? []), row.name].join('.'));

describe('ApiDocsSearchIndexer with a gRPC reference', () => {
  it('gives a method its call kind, the label the sidebar shows, and its full method name as the path', async () => {
    const docs = await indexedDocs();

    expect(docs.find((doc) => doc.title === 'PlaceOrder')).toMatchObject({
      httpMethod: 'unary',
      httpMethodLabel: 'unary',
      httpPath: '/cafe.v1.OrderService/PlaceOrder',
    });
    expect(docs.find((doc) => doc.title === 'WatchOrder')).toMatchObject({
      httpMethod: 'server-stream',
      httpMethodLabel: 'stream',
      httpPath: '/cafe.v1.OrderService/WatchOrder',
    });
  });

  it('indexes a field with an enum type on its message page, with the values of the enum', async () => {
    const order = await indexedDoc('Order');

    expect(order.parameters).toContainEqual(
      expect.objectContaining({
        name: 'cup_size',
        description: 'The size of the cup.',
        enum: ['CUP_SIZE_UNSPECIFIED', 'CUP_SIZE_SMALL'],
      }),
    );
  });

  it('indexes a field with a message type on its message page', async () => {
    const order = await indexedDoc('Order');

    expect(order.parameters).toContainEqual(
      expect.objectContaining({ name: 'payer', description: 'Who pays for the order.' }),
    );
  });

  it('indexes each of two fields that have the same message type', async () => {
    const order = await indexedDoc('Order');

    expect(rowNames(order)).toEqual(expect.arrayContaining(['payer', 'recipient']));
  });

  it('indexes the fields of a message on the page of that message only', async () => {
    const order = await indexedDoc('Order');

    expect(rowNames(order).sort()).toEqual(['cup_size', 'extras', 'id', 'payer', 'recipient']);
    expect(rowNames(await indexedDoc('Customer'))).toEqual(['display_name']);
    expect(rowNames(await indexedDoc('Extra'))).toEqual(['syrup']);
  });

  it('puts the description of an enum in the page text one time', async () => {
    const cupSize = await indexedDoc('CupSize');

    expect(cupSize.text.split('How much coffee the cup holds.')).toHaveLength(2);
  });

  it('adds one row for the request message and one for the response message of a method, without their fields', async () => {
    const cancelOrder = await indexedDoc('CancelOrder');

    expect(cancelOrder.parameters).toEqual([
      expect.objectContaining({
        name: 'cafe.v1.Order',
        place: 'request message',
        deepLink: '/cafe.v1.orderservice/cancelorder#cafe.v1.orderservice/cancelorder/request',
      }),
      expect.objectContaining({
        name: 'google.protobuf.Empty',
        place: 'response message',
        deepLink: '/cafe.v1.orderservice/cancelorder#cafe.v1.orderservice/cancelorder/response',
      }),
    ]);
  });
});
