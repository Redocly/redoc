import * as yaml from 'js-yaml';
import { describe, expect, it } from 'vitest';

import type { ApiItem } from '../../../types/store.js';
import type { ContentNode, ItemContentNode } from '../../../types/content.js';

import { itemVariant, nodeTypes } from '../../../types/common.js';
import { buildItems } from '../../build.js';
import { collectAllItems, filterByItemVariant, readFixture } from '../../__tests__/utils.js';
import { markdocParser } from '../../../components/markdoc/markdocParser.js';

type MessageEntry = NonNullable<ItemContentNode['messages']>[number];

const RIDE_PAYLOAD = { type: 'object', properties: { id: { type: 'string' } } };

async function build(channels: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return buildDocument({
    asyncapi: '3.0.0',
    info: { title: 'Rides', version: '1.0.0' },
    channels,
    ...extra,
  });
}

async function buildDocument(document: Record<string, unknown>) {
  const { items, store } = await buildItems({
    type: 'asyncapi',
    document,
    basePath: '/asyncapi',
    options: { specType: 'asyncapi', downloadUrls: [], metadata: {} },
    markdownParser: markdocParser,
  } as unknown as Parameters<typeof buildItems>[0]);
  return { items: collectAllItems(items), store };
}

function messageEntries(item: ApiItem): MessageEntry[] {
  const found: MessageEntry[] = [];
  const walk = (nodes: ContentNode[]) => {
    for (const node of nodes) {
      if (node.nodeType === nodeTypes.ITEM && node.variant === 'messages') {
        found.push(...(node.messages ?? []));
      }
      if (node.nodeType === nodeTypes.CONTAINER) walk(node.children);
    }
  };
  walk(item.content?.children ?? []);
  return found;
}

describe('AsyncAPI message examples', () => {
  it('gives every tag placement of a channel the same example ids and stores each example once', async () => {
    const { items, store } = await build({
      rides: {
        address: 'rides',
        tags: [{ name: 'Riders' }, { name: 'Drivers' }],
        messages: {
          rideRequested: {
            payload: RIDE_PAYLOAD,
            examples: [
              { name: 'short', payload: { id: 'r-1' } },
              { name: 'long', payload: { id: 'r-2' } },
            ],
          },
        },
      },
    });
    const ids = [
      'channels/rides/messages/rideRequested/examples/0',
      'channels/rides/messages/rideRequested/examples/1',
    ];

    const placements = filterByItemVariant(items, itemVariant.CHANNEL);

    expect(placements).toHaveLength(2);
    expect(placements.map((item) => messageEntries(item)[0]?.exampleIds)).toEqual([ids, ids]);
    expect(Object.keys(store.exampleStore)).toEqual(ids);
  });

  it('offers the examples list of the payload schema for a message without examples', async () => {
    const { items, store } = await build({
      rides: {
        address: 'rides',
        messages: {
          rideRequested: { payload: { ...RIDE_PAYLOAD, examples: [{ id: 'r-1' }, { id: 'r-2' }] } },
        },
      },
    });
    const ids = [
      'channels/rides/messages/rideRequested/payload/examples/0',
      'channels/rides/messages/rideRequested/payload/examples/1',
    ];

    const [channel] = filterByItemVariant(items, itemVariant.CHANNEL);

    expect(messageEntries(channel)[0]?.exampleIds).toEqual(ids);
    expect(ids.map((id) => store.exampleStore[id]?.value)).toEqual([{ id: 'r-1' }, { id: 'r-2' }]);
  });

  it('offers the examples list of a payload schema that the message references', async () => {
    const { items, store } = await build(
      {
        rides: {
          address: 'rides',
          messages: { rideRequested: { payload: { $ref: '#/components/schemas/Ride' } } },
        },
      },
      {
        components: {
          schemas: { Ride: { ...RIDE_PAYLOAD, examples: [{ id: 'r-1' }, { id: 'r-2' }] } },
        },
      },
    );

    const [channel] = filterByItemVariant(items, itemVariant.CHANNEL);
    const ids = messageEntries(channel)[0]?.exampleIds ?? [];

    expect(ids.map((id) => store.exampleStore[id]?.value)).toEqual([{ id: 'r-1' }, { id: 'r-2' }]);
  });

  it('keeps the examples of the message over the examples list of its payload schema', async () => {
    const { items } = await build({
      rides: {
        address: 'rides',
        messages: {
          rideRequested: {
            payload: { ...RIDE_PAYLOAD, examples: [{ id: 'r-1' }, { id: 'r-2' }] },
            examples: [{ name: 'own', payload: { id: 'own' } }],
          },
        },
      },
    });

    const [channel] = filterByItemVariant(items, itemVariant.CHANNEL);

    expect(messageEntries(channel)[0]?.exampleIds).toEqual([
      'channels/rides/messages/rideRequested/examples/0',
    ]);
  });

  it('references the component examples with a payload or headers from every channel that $refs the message, named by summary or name', async () => {
    const ref = { $ref: '#/components/messages/RideRequested' };
    const { items, store } = await build(
      {
        rides: { address: 'rides', messages: { rideRequested: ref } },
        archive: { address: 'archive', messages: { rideArchived: ref } },
      },
      {
        components: {
          messages: {
            RideRequested: {
              payload: RIDE_PAYLOAD,
              examples: [
                { name: 'airport', payload: { id: 'r-1' } },
                { name: 'empty' },
                { summary: 'Headers only', headers: { traceId: 't-1' } },
              ],
            },
          },
        },
      },
    );
    const ids = [
      'components/messages/RideRequested/examples/0',
      'components/messages/RideRequested/examples/2',
    ];

    const channels = filterByItemVariant(items, itemVariant.CHANNEL);

    expect(channels.map((channel) => messageEntries(channel)[0]?.exampleIds)).toEqual([ids, ids]);
    expect(store.exampleStore).toEqual({
      'components/messages/RideRequested/examples/0': {
        id: 'components/messages/RideRequested/examples/0',
        value: { id: 'r-1' },
        summary: 'airport',
      },
      'components/messages/RideRequested/examples/2': {
        id: 'components/messages/RideRequested/examples/2',
        value: undefined,
        summary: 'Headers only',
        headers: { traceId: 't-1' },
      },
    });
  });
});

describe('AsyncAPI message entries', () => {
  it('reference payload and headers by schema id only, and operations carry no channel bindings', async () => {
    const { items } = await build(
      {
        rides: {
          address: 'rides',
          bindings: { kafka: { topic: 'rides' } },
          messages: {
            rideRequested: { payload: RIDE_PAYLOAD, headers: { type: 'object' } },
          },
        },
      },
      {
        operations: {
          requestRide: {
            action: 'send',
            channel: { $ref: '#/channels/rides' },
            messages: [{ $ref: '#/channels/rides/messages/rideRequested' }],
          },
        },
      },
    );

    const [channel] = filterByItemVariant(items, itemVariant.CHANNEL);
    const [message] = messageEntries(channel);
    const [operation] = filterByItemVariant(items, itemVariant.CHANNEL_OPERATION);

    expect(message?.schemaId).toEqual(expect.any(String));
    expect(message?.headerSchemaId).toEqual(expect.any(String));
    expect(message).not.toHaveProperty('payload');
    expect(message).not.toHaveProperty('headers');
    expect(operation?.content?.meta).toBeDefined();
    expect(operation?.content?.meta).not.toHaveProperty('channelBindings');
  });

  it('stores each component message payload and headers under the component id', async () => {
    const { store } = await buildDocument(
      yaml.load(readFixture('asyncapi/schema.yaml')) as Record<string, unknown>,
    );

    expect(store.schemaStore['components/messages/requestRide/payload']).toBeDefined();
    expect(store.schemaStore['components/messages/requestRide/headers']).toBeDefined();
  });
});
