import { describe, expect, it } from 'vitest';
import { createStore } from 'jotai';

import { buildExampleAtomKey, generatedExampleAtom } from '../examples.js';
import { globalStoreAtom } from '../store.js';
import { itemStoreAtom } from '../itemStore.js';
import { buildItems } from '../../adapters/build.js';
import { parseProto } from '../../services/proto/index.js';
import { normalizeOptions } from '../../options/normalizeOptions.js';
import { markdocParser } from '../../components/markdoc/markdocParser.js';

const ITEM_ID = 'place-order';
const SCHEMA_ID = 'components/schemas/shop.PlaceOrderRequest';

const SOURCE = `
syntax = "proto3";
package shop;

message PlaceOrderRequest {
  string order_id = 1;
  oneof payment {
    string card_token = 2;
    string iban = 3;
  }
  oneof fulfilment {
    string table = 4;
    string address = 5;
  }
}

service Orders {
  rpc Place(PlaceOrderRequest) returns (PlaceOrderRequest);
}
`;

async function createSampleStore() {
  const document = await parseProto({
    entry: 'api.proto',
    read: async (path) => (path === 'api.proto' ? SOURCE : undefined),
  });
  const options = { onlyRequiredInSamples: true };
  const { items, store } = await buildItems({
    type: 'grpc',
    document,
    basePath: '/docs',
    options,
    markdownParser: markdocParser,
  });
  const jotaiStore = createStore();
  jotaiStore.set(globalStoreAtom, { items, store, options: normalizeOptions(options) });
  return jotaiStore;
}

const requestSample = (jotaiStore: ReturnType<typeof createStore>) =>
  jotaiStore.get(
    generatedExampleAtom(buildExampleAtomKey(SCHEMA_ID, 'request', undefined, ITEM_ID)),
  );

describe('generated samples on a gRPC page', () => {
  it('sample every field, one member per oneof, although proto3 marks none required', async () => {
    const jotaiStore = await createSampleStore();

    expect(requestSample(jotaiStore)).toEqual({
      order_id: 'string',
      card_token: 'string',
      table: 'string',
    });
  });

  it('keep the oneof member selected for the item', async () => {
    const jotaiStore = await createSampleStore();
    jotaiStore.set(itemStoreAtom(ITEM_ID), { activeOneOf: { 'oneof payment': 1 } });

    expect(requestSample(jotaiStore)).toEqual({
      order_id: 'string',
      iban: 'string',
      table: 'string',
    });
  });
});
