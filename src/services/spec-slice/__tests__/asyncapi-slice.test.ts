import { describe, expect, it } from 'vitest';

import { extractAsyncApiSlice, scopeFromAsyncApiPointer } from '../asyncapi-slice.js';

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.freeze(value);
    for (const entry of Object.values(value)) deepFreeze(entry);
  }
  return value;
}

function expectDefined<T>(value: T | null | undefined): T {
  expect(value).toBeDefined();
  expect(value).not.toBeNull();
  return value as T;
}

function makeChannelsFixture(): Record<string, unknown> {
  return deepFreeze({
    asyncapi: '3.0.0',
    id: 'urn:example:lights',
    info: { title: 'Lights', version: '1.0.0' },
    defaultContentType: 'application/json',
    channels: {
      alpha: { address: 'alpha.topic' },
      beta: { address: 'beta.topic' },
      quiet: { address: 'quiet.topic' },
    },
    operations: {
      sendAlpha: { action: 'send', channel: { $ref: '#/channels/alpha' } },
      receiveAlpha: { action: 'receive', channel: { $ref: '#/channels/alpha' } },
      sendBeta: { action: 'send', channel: { $ref: '#/channels/beta' } },
      detached: { action: 'send' },
    },
  });
}

function makeReplyChainFixture(): Record<string, unknown> {
  return deepFreeze({
    asyncapi: '3.0.0',
    info: { title: 'Chain', version: '1.0.0' },
    channels: {
      first: { address: 'first' },
      second: { address: 'second' },
      third: { address: 'third' },
    },
    operations: {
      askFirst: {
        action: 'send',
        channel: { $ref: '#/channels/first' },
        reply: { channel: { $ref: '#/channels/second' } },
      },
      askSecond: {
        action: 'send',
        channel: { $ref: '#/channels/second' },
        reply: { channel: { $ref: '#/channels/third' } },
      },
    },
  });
}

function makeTagFixture(): Record<string, unknown> {
  return deepFreeze({
    asyncapi: '3.0.0',
    info: { title: 'Tags', version: '1.0.0' },
    channels: {
      taggedChannel: { address: 'tagged', tags: [{ name: 'featured' }] },
      plainChannel: { address: 'plain' },
    },
    operations: {
      sendTagged: { action: 'send', channel: { $ref: '#/channels/taggedChannel' } },
      sendPlain: {
        action: 'send',
        channel: { $ref: '#/channels/plainChannel' },
        tags: [{ name: 'featured' }, { name: 'ops-only' }],
      },
    },
  });
}

describe('scopeFromAsyncApiPointer', () => {
  it('returns undefined for one-token, empty, and other-rooted pointers', () => {
    expect(scopeFromAsyncApiPointer('channels')).toBeUndefined();
    expect(scopeFromAsyncApiPointer('operations')).toBeUndefined();
    expect(scopeFromAsyncApiPointer('')).toBeUndefined();
    expect(scopeFromAsyncApiPointer('components/messages/Light')).toBeUndefined();
    expect(scopeFromAsyncApiPointer('servers/production')).toBeUndefined();
    expect(scopeFromAsyncApiPointer('paths/~1x/get')).toBeUndefined();
  });

  it('decodes escaped tokens and ignores segments past the second token', () => {
    expect(scopeFromAsyncApiPointer('channels/user~1signup')).toEqual({
      kind: 'channel',
      channelId: 'user/signup',
    });
    expect(scopeFromAsyncApiPointer('operations/send~0all')).toEqual({
      kind: 'async-operation',
      operationId: 'send~all',
    });
    expect(scopeFromAsyncApiPointer('channels/alpha/messages/measured')).toEqual({
      kind: 'channel',
      channelId: 'alpha',
    });
  });
});

describe('extractAsyncApiSlice — version gate', () => {
  it('accepts 3.1 documents', () => {
    const document = deepFreeze({
      asyncapi: '3.1.0',
      info: { title: 'V31', version: '1.0.0' },
      channels: { alpha: { address: 'a' } },
    });
    const slice = extractAsyncApiSlice(document, { kind: 'channel', channelId: 'alpha' });
    expect(expectDefined(slice).document.asyncapi).toBe('3.1.0');
  });

  it('rejects 2.x, missing, and non-string asyncapi fields', () => {
    const v2 = deepFreeze({ asyncapi: '2.6.0', channels: { alpha: { address: 'a' } } });
    expect(extractAsyncApiSlice(v2, { kind: 'channel', channelId: 'alpha' })).toBeUndefined();
    expect(extractAsyncApiSlice(v2, { kind: 'tag', tagName: 'any' })).toBeUndefined();
    expect(extractAsyncApiSlice(v2, { kind: 'document' })).toBeUndefined();
    expect(
      extractAsyncApiSlice(deepFreeze({ channels: {} }), { kind: 'document' }),
    ).toBeUndefined();
    expect(extractAsyncApiSlice(deepFreeze({ asyncapi: 3 }), { kind: 'document' })).toBeUndefined();
  });

  it('rejects unknown channel ids', () => {
    expect(
      extractAsyncApiSlice(makeChannelsFixture(), { kind: 'channel', channelId: 'nope' }),
    ).toBeUndefined();
  });
});

describe('extractAsyncApiSlice — channel scope', () => {
  it('keeps only operations whose channel ref targets the sliced channel', () => {
    const slice = extractAsyncApiSlice(makeChannelsFixture(), {
      kind: 'channel',
      channelId: 'alpha',
    });
    const doc = expectDefined(slice).document;

    expect(Object.keys(doc.channels as object)).toEqual(['alpha']);
    expect(Object.keys(doc.operations as object).sort()).toEqual(['receiveAlpha', 'sendAlpha']);
    const channels = doc.channels as Record<string, Record<string, unknown>>;
    expect(channels.alpha.address).toBe('alpha.topic');
  });

  it('omits the operations map entirely when no operation targets the channel', () => {
    const slice = extractAsyncApiSlice(makeChannelsFixture(), {
      kind: 'channel',
      channelId: 'quiet',
    });
    const doc = expectDefined(slice).document;

    expect(Object.keys(doc.channels as object)).toEqual(['quiet']);
    expect('operations' in doc).toBe(false);
  });

  it('copies id and defaultContentType when present and skips absent root fields', () => {
    const withExtras = expectDefined(
      extractAsyncApiSlice(makeChannelsFixture(), { kind: 'channel', channelId: 'alpha' }),
    ).document;
    expect(withExtras.id).toBe('urn:example:lights');
    expect(withExtras.defaultContentType).toBe('application/json');

    const bare = expectDefined(
      extractAsyncApiSlice(makeReplyChainFixture(), { kind: 'channel', channelId: 'third' }),
    ).document;
    expect('id' in bare).toBe(false);
    expect('defaultContentType' in bare).toBe(false);
    expect('servers' in bare).toBe(false);
  });
});

describe('extractAsyncApiSlice — async-operation scope', () => {
  it('keeps the operation and its channel but not sibling operations of that channel', () => {
    const slice = extractAsyncApiSlice(makeChannelsFixture(), {
      kind: 'async-operation',
      operationId: 'sendAlpha',
    });
    const doc = expectDefined(slice).document;

    expect(Object.keys(doc.operations as object)).toEqual(['sendAlpha']);
    expect(Object.keys(doc.channels as object)).toEqual(['alpha']);
  });

  it('keeps an operation whose channel ref points at a missing channel', () => {
    const orphaned = deepFreeze({
      asyncapi: '3.0.0',
      info: { title: 'Orphan', version: '1.0.0' },
      operations: { orphan: { action: 'send', channel: { $ref: '#/channels/ghost' } } },
    });
    const slice = extractAsyncApiSlice(orphaned, {
      kind: 'async-operation',
      operationId: 'orphan',
    });
    const doc = expectDefined(slice).document;

    expect(doc.channels).toEqual({});
    const operations = doc.operations as Record<string, Record<string, unknown>>;
    expect(operations.orphan.channel).toEqual({ $ref: '#/channels/ghost' });
  });

  it('returns undefined for an unknown operation id', () => {
    expect(
      extractAsyncApiSlice(makeChannelsFixture(), {
        kind: 'async-operation',
        operationId: 'nope',
      }),
    ).toBeUndefined();
  });

  it('prunes referenced channel messages and component schemas to those listed by the operation', () => {
    const shared = deepFreeze({
      asyncapi: '3.0.0',
      info: { title: 'Events', version: '1.0.0' },
      channels: {
        events: {
          address: 'events.topic',
          messages: {
            orderCreated: { $ref: '#/components/messages/OrderCreated' },
            orderCancelled: { $ref: '#/components/messages/OrderCancelled' },
          },
        },
      },
      operations: {
        sendOrderCreated: {
          action: 'send',
          channel: { $ref: '#/channels/events' },
          messages: [{ $ref: '#/channels/events/messages/orderCreated' }],
        },
      },
      components: {
        messages: {
          OrderCreated: { payload: { $ref: '#/components/schemas/OrderCreatedPayload' } },
          OrderCancelled: { payload: { $ref: '#/components/schemas/OrderCancelledPayload' } },
        },
        schemas: {
          OrderCreatedPayload: { type: 'object' },
          OrderCancelledPayload: { type: 'object' },
        },
      },
    });

    const doc = expectDefined(
      extractAsyncApiSlice(shared, { kind: 'async-operation', operationId: 'sendOrderCreated' }),
    ).document;

    const events = (doc.channels as Record<string, Record<string, unknown>>).events;
    expect(Object.keys(events.messages as object)).toEqual(['orderCreated']);
    const components = doc.components as Record<string, Record<string, unknown>>;
    expect(Object.keys(components.messages)).toEqual(['OrderCreated']);
    expect(Object.keys(components.schemas)).toEqual(['OrderCreatedPayload']);

    const channelDoc = expectDefined(
      extractAsyncApiSlice(shared, { kind: 'channel', channelId: 'events' }),
    ).document;
    const fullEvents = (channelDoc.channels as Record<string, Record<string, unknown>>).events;
    expect(Object.keys(fullEvents.messages as object).sort()).toEqual([
      'orderCancelled',
      'orderCreated',
    ]);
  });

  it('keeps all channel messages when the operation omits messages', () => {
    const shared = deepFreeze({
      asyncapi: '3.0.0',
      info: { title: 'Events', version: '1.0.0' },
      channels: {
        events: {
          address: 'events.topic',
          messages: {
            first: { payload: { $ref: '#/components/schemas/First' } },
            second: { payload: { $ref: '#/components/schemas/Second' } },
          },
        },
      },
      operations: {
        sendAny: { action: 'send', channel: { $ref: '#/channels/events' } },
      },
      components: {
        schemas: {
          First: { type: 'string' },
          Second: { type: 'number' },
        },
      },
    });

    const doc = expectDefined(
      extractAsyncApiSlice(shared, { kind: 'async-operation', operationId: 'sendAny' }),
    ).document;

    const events = (doc.channels as Record<string, Record<string, unknown>>).events;
    expect(Object.keys(events.messages as object).sort()).toEqual(['first', 'second']);
    const schemas = (doc.components as Record<string, Record<string, unknown>>).schemas;
    expect(Object.keys(schemas).sort()).toEqual(['First', 'Second']);
  });

  it('drops unused messages from an inline operation channel while keeping channel metadata and operation messages', () => {
    const bundled = deepFreeze({
      asyncapi: '3.0.0',
      info: { title: 'Events', version: '1.0.0' },
      channels: {
        events: {
          address: 'events.topic',
          messages: {
            orderCreated: { payload: { $ref: '#/components/schemas/OrderCreated' } },
            orderCancelled: { payload: { $ref: '#/components/schemas/OrderCancelled' } },
          },
        },
      },
      operations: {
        sendOrderCreated: {
          action: 'send',
          channel: {
            address: 'events.topic',
            bindings: { amqp: { is: 'routingKey' } },
            messages: {
              orderCreated: { payload: { $ref: '#/components/schemas/OrderCreated' } },
              orderCancelled: { payload: { $ref: '#/components/schemas/OrderCancelled' } },
            },
          },
          messages: [{ payload: { $ref: '#/components/schemas/OrderCreated' } }],
        },
        sendAnyInline: {
          action: 'send',
          channel: {
            address: 'events.topic',
            messages: {
              orderCreated: { payload: { $ref: '#/components/schemas/OrderCreated' } },
              orderCancelled: { payload: { $ref: '#/components/schemas/OrderCancelled' } },
            },
          },
        },
      },
      components: {
        schemas: {
          OrderCreated: { type: 'object' },
          OrderCancelled: { type: 'object' },
        },
      },
    });

    const narrowed = expectDefined(
      extractAsyncApiSlice(bundled, { kind: 'async-operation', operationId: 'sendOrderCreated' }),
    ).document;
    const op = (narrowed.operations as Record<string, Record<string, unknown>>).sendOrderCreated;
    expect(op.channel).toEqual({
      address: 'events.topic',
      bindings: { amqp: { is: 'routingKey' } },
    });
    expect(op.messages).toEqual([{ payload: { $ref: '#/components/schemas/OrderCreated' } }]);
    const schemas = (narrowed.components as Record<string, Record<string, unknown>>).schemas;
    expect(Object.keys(schemas)).toEqual(['OrderCreated']);

    const unfiltered = expectDefined(
      extractAsyncApiSlice(bundled, { kind: 'async-operation', operationId: 'sendAnyInline' }),
    ).document;
    const anyOp = (unfiltered.operations as Record<string, Record<string, unknown>>).sendAnyInline;
    const anyChannel = anyOp.channel as Record<string, Record<string, unknown>>;
    expect(Object.keys(anyChannel.messages).sort()).toEqual(['orderCancelled', 'orderCreated']);
  });

  it('prunes reply channel messages when the reply declares messages and unions self-reply messages', () => {
    const rpc = deepFreeze({
      asyncapi: '3.0.0',
      info: { title: 'RPC', version: '1.0.0' },
      channels: {
        bus: {
          address: 'bus',
          messages: {
            req: { payload: { $ref: '#/components/schemas/Req' } },
            res: { payload: { $ref: '#/components/schemas/Res' } },
            unrelated: { payload: { $ref: '#/components/schemas/Unrelated' } },
          },
        },
        answers: {
          address: 'answers',
          messages: {
            ok: { payload: { $ref: '#/components/schemas/Ok' } },
            noise: { payload: { $ref: '#/components/schemas/Noise' } },
          },
        },
      },
      operations: {
        askSelf: {
          action: 'send',
          channel: { $ref: '#/channels/bus' },
          messages: [{ $ref: '#/channels/bus/messages/req' }],
          reply: {
            channel: { $ref: '#/channels/bus' },
            messages: [{ $ref: '#/channels/bus/messages/res' }],
          },
        },
        askOther: {
          action: 'send',
          channel: { $ref: '#/channels/bus' },
          messages: [{ $ref: '#/channels/bus/messages/req' }],
          reply: {
            channel: { $ref: '#/channels/answers' },
            messages: [{ $ref: '#/channels/answers/messages/ok' }],
          },
        },
      },
      components: {
        schemas: {
          Req: { type: 'object' },
          Res: { type: 'object' },
          Unrelated: { type: 'object' },
          Ok: { type: 'object' },
          Noise: { type: 'object' },
        },
      },
    });

    const selfDoc = expectDefined(
      extractAsyncApiSlice(rpc, { kind: 'async-operation', operationId: 'askSelf' }),
    ).document;
    const selfBus = (selfDoc.channels as Record<string, Record<string, unknown>>).bus;
    expect(Object.keys(selfBus.messages as object).sort()).toEqual(['req', 'res']);
    const selfSchemas = (selfDoc.components as Record<string, Record<string, unknown>>).schemas;
    expect(Object.keys(selfSchemas).sort()).toEqual(['Req', 'Res']);

    const otherDoc = expectDefined(
      extractAsyncApiSlice(rpc, { kind: 'async-operation', operationId: 'askOther' }),
    ).document;
    const otherAnswers = (otherDoc.channels as Record<string, Record<string, unknown>>).answers;
    expect(Object.keys(otherAnswers.messages as object)).toEqual(['ok']);
    const otherSchemas = (otherDoc.components as Record<string, Record<string, unknown>>).schemas;
    expect(Object.keys(otherSchemas).sort()).toEqual(['Ok', 'Req']);
  });

  it('retains a pruned sibling channel message when the kept message references it', () => {
    const linked = deepFreeze({
      asyncapi: '3.0.0',
      info: { title: 'Linked', version: '1.0.0' },
      channels: {
        events: {
          address: 'events',
          messages: {
            primary: { $ref: '#/channels/events/messages/delegate' },
            delegate: { payload: { $ref: '#/components/schemas/Delegate' } },
            unused: { payload: { $ref: '#/components/schemas/Unused' } },
          },
        },
      },
      operations: {
        sendPrimary: {
          action: 'send',
          channel: { $ref: '#/channels/events' },
          messages: [{ $ref: '#/channels/events/messages/primary' }],
        },
      },
      components: {
        schemas: {
          Delegate: { type: 'string' },
          Unused: { type: 'number' },
        },
      },
    });

    const doc = expectDefined(
      extractAsyncApiSlice(linked, { kind: 'async-operation', operationId: 'sendPrimary' }),
    ).document;

    const events = (doc.channels as Record<string, Record<string, unknown>>).events;
    expect(Object.keys(events.messages as object).sort()).toEqual(['delegate', 'primary']);
    const schemas = (doc.components as Record<string, Record<string, unknown>>).schemas;
    expect(Object.keys(schemas)).toEqual(['Delegate']);
  });

  it('retains matching channel messages when operation or reply messages ref components directly', () => {
    const directComponentRefs = deepFreeze({
      asyncapi: '3.0.0',
      info: { title: 'Direct', version: '1.0.0' },
      channels: {
        events: {
          address: 'events',
          messages: {
            created: { $ref: '#/components/messages/Created' },
            deleted: { $ref: '#/components/messages/Deleted' },
          },
        },
        answers: {
          address: 'answers',
          messages: {
            ack: { $ref: '#/components/messages/Ack' },
            err: { $ref: '#/components/messages/Err' },
          },
        },
      },
      operations: {
        sendCreated: {
          action: 'send',
          channel: { $ref: '#/channels/events' },
          messages: [{ $ref: '#/components/messages/Created' }],
          reply: {
            channel: { $ref: '#/channels/answers' },
            messages: [{ $ref: '#/components/messages/Ack' }],
          },
        },
      },
      components: {
        messages: {
          Created: { payload: { $ref: '#/components/schemas/CreatedPayload' } },
          Deleted: { payload: { $ref: '#/components/schemas/DeletedPayload' } },
          Ack: { payload: { $ref: '#/components/schemas/AckPayload' } },
          Err: { payload: { $ref: '#/components/schemas/ErrPayload' } },
        },
        schemas: {
          CreatedPayload: { type: 'object' },
          DeletedPayload: { type: 'object' },
          AckPayload: { type: 'object' },
          ErrPayload: { type: 'object' },
        },
      },
    });

    const doc = expectDefined(
      extractAsyncApiSlice(directComponentRefs, {
        kind: 'async-operation',
        operationId: 'sendCreated',
      }),
    ).document;

    const channels = doc.channels as Record<string, Record<string, unknown>>;
    expect(Object.keys(channels.events.messages as object)).toEqual(['created']);
    expect(Object.keys(channels.answers.messages as object)).toEqual(['ack']);
    const components = doc.components as Record<string, Record<string, unknown>>;
    expect(Object.keys(components.messages).sort()).toEqual(['Ack', 'Created']);
    expect(Object.keys(components.schemas).sort()).toEqual(['AckPayload', 'CreatedPayload']);
  });

  it('prunes shared channels referenced under components.channels and keeps sibling refs', () => {
    const componentChannelsDoc = deepFreeze({
      asyncapi: '3.0.0',
      info: { title: 'Component channels', version: '1.0.0' },
      operations: {
        sendPrimary: {
          action: 'send',
          channel: { $ref: '#/components/channels/events' },
          messages: [{ $ref: '#/components/channels/events/messages/primary' }],
          reply: {
            channel: { $ref: '#/components/channels/answers' },
            messages: [{ $ref: '#/components/messages/Ack' }],
          },
        },
        sendAny: {
          action: 'send',
          channel: { $ref: '#/components/channels/events' },
        },
      },
      components: {
        channels: {
          events: {
            address: 'events',
            messages: {
              primary: { $ref: '#/components/channels/events/messages/delegate' },
              delegate: { payload: { $ref: '#/components/schemas/Delegate' } },
              unused: { payload: { $ref: '#/components/schemas/Unused' } },
            },
          },
          answers: {
            address: 'answers',
            messages: {
              ack: { $ref: '#/components/messages/Ack' },
              noise: { payload: { $ref: '#/components/schemas/Noise' } },
            },
          },
        },
        messages: {
          Ack: { payload: { $ref: '#/components/schemas/AckPayload' } },
        },
        schemas: {
          Delegate: { type: 'string' },
          Unused: { type: 'number' },
          AckPayload: { type: 'object' },
          Noise: { type: 'boolean' },
        },
      },
    });

    const narrowed = expectDefined(
      extractAsyncApiSlice(componentChannelsDoc, {
        kind: 'async-operation',
        operationId: 'sendPrimary',
      }),
    ).document;
    const narrowedComponents = narrowed.components as Record<
      string,
      Record<string, Record<string, unknown>>
    >;
    expect(Object.keys(narrowedComponents.channels.events.messages as object).sort()).toEqual([
      'delegate',
      'primary',
    ]);
    expect(Object.keys(narrowedComponents.channels.answers.messages as object)).toEqual(['ack']);
    expect(Object.keys(narrowedComponents.schemas).sort()).toEqual(['AckPayload', 'Delegate']);

    const unfiltered = expectDefined(
      extractAsyncApiSlice(componentChannelsDoc, {
        kind: 'async-operation',
        operationId: 'sendAny',
      }),
    ).document;
    const unfilteredComponents = unfiltered.components as Record<
      string,
      Record<string, Record<string, unknown>>
    >;
    expect(Object.keys(unfilteredComponents.channels.events.messages as object).sort()).toEqual([
      'delegate',
      'primary',
      'unused',
    ]);
  });

  it('keeps a listed message whose pointer goes through a channel that is a $ref', () => {
    const referencedChannel = deepFreeze({
      asyncapi: '3.0.0',
      info: { title: 'Referenced channel', version: '1.0.0' },
      channels: {
        orders: { $ref: '#/components/channels/orders' },
      },
      operations: {
        sendCreated: {
          action: 'send',
          channel: { $ref: '#/channels/orders' },
          messages: [{ $ref: '#/channels/orders/messages/created' }],
        },
      },
      components: {
        channels: {
          orders: {
            address: 'orders',
            messages: {
              created: { payload: { type: 'string' } },
              deleted: { payload: { type: 'number' } },
            },
          },
        },
      },
    });

    const doc = expectDefined(
      extractAsyncApiSlice(referencedChannel, {
        kind: 'async-operation',
        operationId: 'sendCreated',
      }),
    ).document;

    const components = doc.components as Record<string, Record<string, Record<string, unknown>>>;
    expect(Object.keys(components.channels.orders.messages as object)).toEqual(['created']);
  });

  it('keeps a channel message that a kept message points into', () => {
    const nested = deepFreeze({
      asyncapi: '3.0.0',
      info: { title: 'Nested', version: '1.0.0' },
      channels: {
        orders: {
          address: 'orders',
          messages: {
            created: { payload: { $ref: '#/channels/orders/messages/deleted/payload' } },
            deleted: { payload: { type: 'number' } },
            unused: { payload: { type: 'boolean' } },
          },
        },
      },
      operations: {
        sendCreated: {
          action: 'send',
          channel: { $ref: '#/channels/orders' },
          messages: [{ $ref: '#/channels/orders/messages/created' }],
        },
      },
    });

    const doc = expectDefined(
      extractAsyncApiSlice(nested, { kind: 'async-operation', operationId: 'sendCreated' }),
    ).document;

    const orders = (doc.channels as Record<string, Record<string, unknown>>).orders;
    expect(Object.keys(orders.messages as object)).toEqual(['created', 'deleted']);
  });

  it('keeps a channel message that a message of an unpruned channel points into', () => {
    const acrossChannels = deepFreeze({
      asyncapi: '3.0.0',
      info: { title: 'Across channels', version: '1.0.0' },
      channels: {
        orders: {
          address: 'orders',
          messages: {
            created: { payload: { type: 'string' } },
            deleted: { payload: { type: 'number' } },
            unused: { payload: { type: 'boolean' } },
          },
        },
        answers: {
          address: 'answers',
          messages: {
            ack: { payload: { $ref: '#/channels/orders/messages/deleted/payload' } },
          },
        },
      },
      operations: {
        sendCreated: {
          action: 'send',
          channel: { $ref: '#/channels/orders' },
          messages: [{ $ref: '#/channels/orders/messages/created' }],
          reply: { channel: { $ref: '#/channels/answers' } },
        },
      },
    });

    const doc = expectDefined(
      extractAsyncApiSlice(acrossChannels, { kind: 'async-operation', operationId: 'sendCreated' }),
    ).document;

    const channels = doc.channels as Record<string, Record<string, unknown>>;
    expect(Object.keys(channels.orders.messages as object)).toEqual(['created', 'deleted']);
    expect(Object.keys(channels.answers.messages as object)).toEqual(['ack']);
  });

  it('matches equivalent percent-encoded and unencoded JSON pointer refs', () => {
    const encoded = deepFreeze({
      asyncapi: '3.0.0',
      info: { title: 'Encoded', version: '1.0.0' },
      channels: {
        events: {
          address: 'events',
          messages: {
            created: { $ref: '#/components/messages/Order Created' },
            deleted: { $ref: '#/components/messages/Order Deleted' },
          },
        },
      },
      operations: {
        sendCreated: {
          action: 'send',
          channel: { $ref: '#/channels/events' },
          messages: [{ $ref: '#/components/messages/Order%20Created' }],
        },
      },
      components: {
        messages: {
          'Order Created': { payload: { type: 'string' } },
          'Order Deleted': { payload: { type: 'number' } },
        },
      },
    });

    const doc = expectDefined(
      extractAsyncApiSlice(encoded, { kind: 'async-operation', operationId: 'sendCreated' }),
    ).document;
    const events = (doc.channels as Record<string, Record<string, unknown>>).events;
    expect(Object.keys(events.messages as object)).toEqual(['created']);
  });
});

describe('extractAsyncApiSlice — reply channel expansion', () => {
  it('adds reply channels without their operations and does not chain further', () => {
    const slice = extractAsyncApiSlice(makeReplyChainFixture(), {
      kind: 'channel',
      channelId: 'first',
    });
    const doc = expectDefined(slice).document;

    expect(Object.keys(doc.channels as object).sort()).toEqual(['first', 'second']);
    expect(Object.keys(doc.operations as object)).toEqual(['askFirst']);
  });

  it('expands the reply channel of an async-operation scope', () => {
    const slice = extractAsyncApiSlice(makeReplyChainFixture(), {
      kind: 'async-operation',
      operationId: 'askSecond',
    });
    const doc = expectDefined(slice).document;

    expect(Object.keys(doc.channels as object).sort()).toEqual(['second', 'third']);
    expect(Object.keys(doc.operations as object)).toEqual(['askSecond']);
  });

  it('expands a reply given as a $ref to components.replies', () => {
    const referenced = deepFreeze({
      asyncapi: '3.0.0',
      info: { title: 'Refs', version: '1.0.0' },
      channels: {
        ask: { address: 'ask' },
        answers: { address: 'answers' },
      },
      operations: {
        ask: {
          action: 'send',
          channel: { $ref: '#/channels/ask' },
          reply: { $ref: '#/components/replies/ok' },
        },
      },
      components: {
        replies: { ok: { channel: { $ref: '#/channels/answers' } } },
      },
    });
    const slice = extractAsyncApiSlice(referenced, { kind: 'channel', channelId: 'ask' });
    const doc = expectDefined(slice).document;

    expect(Object.keys(doc.channels as object).sort()).toEqual(['answers', 'ask']);
    const components = doc.components as Record<string, Record<string, unknown>>;
    expect(components.replies.ok).toEqual({ channel: { $ref: '#/channels/answers' } });
  });

  it('ignores reply refs to channels missing from the document', () => {
    const ghostReply = deepFreeze({
      asyncapi: '3.0.0',
      info: { title: 'Ghost', version: '1.0.0' },
      channels: { only: { address: 'only' } },
      operations: {
        ping: {
          action: 'send',
          channel: { $ref: '#/channels/only' },
          reply: { channel: { $ref: '#/channels/ghost' } },
        },
      },
    });
    const slice = extractAsyncApiSlice(ghostReply, { kind: 'channel', channelId: 'only' });
    const doc = expectDefined(slice).document;

    expect(Object.keys(doc.channels as object)).toEqual(['only']);
    const operations = doc.operations as Record<string, Record<string, unknown>>;
    expect(operations.ping.reply).toEqual({ channel: { $ref: '#/channels/ghost' } });
  });
});

describe('extractAsyncApiSlice — local $ref into a channel outside the slice', () => {
  it('writes only the $ref target under that channel, without the channel address', () => {
    const source = deepFreeze({
      asyncapi: '3.0.0',
      info: { title: 'Shared message', version: '1.0.0' },
      channels: {
        lights: {
          address: 'lights',
          messages: { changed: { $ref: '#/channels/audit/messages/changed' } },
        },
        audit: {
          address: 'audit',
          messages: {
            changed: { payload: { type: 'string' } },
            purged: { payload: { type: 'number' } },
          },
        },
      },
      operations: {
        onLights: {
          action: 'receive',
          channel: { $ref: '#/channels/lights' },
          messages: [{ $ref: '#/channels/lights/messages/changed' }],
        },
      },
    });

    const doc = expectDefined(
      extractAsyncApiSlice(source, { kind: 'channel', channelId: 'lights' }),
    ).document;

    expect(doc.channels).toEqual({
      lights: {
        address: 'lights',
        messages: { changed: { $ref: '#/channels/audit/messages/changed' } },
      },
      audit: { messages: { changed: { payload: { type: 'string' } } } },
    });
  });
});

describe('extractAsyncApiSlice — tag scope', () => {
  it('selects channels carrying the tag while operation tags do not select', () => {
    const slice = extractAsyncApiSlice(makeTagFixture(), { kind: 'tag', tagName: 'featured' });
    const doc = expectDefined(slice).document;

    expect(Object.keys(doc.channels as object)).toEqual(['taggedChannel']);
    expect(Object.keys(doc.operations as object)).toEqual(['sendTagged']);
  });

  it('returns undefined when no channel carries the tag', () => {
    expect(
      extractAsyncApiSlice(makeTagFixture(), { kind: 'tag', tagName: 'ops-only' }),
    ).toBeUndefined();
    expect(
      extractAsyncApiSlice(makeTagFixture(), { kind: 'tag', tagName: 'absent' }),
    ).toBeUndefined();
  });
});

describe('extractAsyncApiSlice — server refs', () => {
  it('retains #/servers refs verbatim when the document declares servers', () => {
    const withServers = deepFreeze({
      asyncapi: '3.0.0',
      info: { title: 'Servers', version: '1.0.0' },
      servers: { prod: { host: 'mq.example.com', protocol: 'mqtt' } },
      channels: { alpha: { address: 'a', servers: [{ $ref: '#/servers/prod' }] } },
    });
    const slice = extractAsyncApiSlice(withServers, { kind: 'channel', channelId: 'alpha' });
    const doc = expectDefined(slice).document;

    expect(doc.servers).toEqual({ prod: { host: 'mq.example.com', protocol: 'mqtt' } });
    const channels = doc.channels as Record<string, Record<string, unknown>>;
    expect(channels.alpha.servers).toEqual([{ $ref: '#/servers/prod' }]);
  });

  it('keeps server refs unresolved and omits the servers root when the document has none', () => {
    const noServers = deepFreeze({
      asyncapi: '3.0.0',
      info: { title: 'NoServers', version: '1.0.0' },
      channels: { alpha: { address: 'a', servers: [{ $ref: '#/servers/prod' }] } },
    });
    const slice = extractAsyncApiSlice(noServers, { kind: 'channel', channelId: 'alpha' });
    const doc = expectDefined(slice).document;

    expect('servers' in doc).toBe(false);
    const channels = doc.channels as Record<string, Record<string, unknown>>;
    expect(channels.alpha.servers).toEqual([{ $ref: '#/servers/prod' }]);
  });
});

describe('extractAsyncApiSlice — document scope', () => {
  it('clones the whole document and strips internal markers', () => {
    const source = deepFreeze({
      asyncapi: '3.0.0',
      info: { title: 'Doc', version: '1.0.0' },
      channels: {
        alpha: {
          address: 'a',
          messages: { m: { payload: { type: 'string', 'x-circular-ref': '#/x' } } },
        },
        beta: { address: 'b', 'x-original-ref': '#/channels/alpha' },
      },
      operations: { op: { action: 'send', channel: { $ref: '#/channels/alpha' } } },
    });
    const slice = extractAsyncApiSlice(source, { kind: 'document' });
    const doc = expectDefined(slice).document;

    expect(doc).not.toBe(source);
    expect(doc.channels).not.toBe(source.channels);
    const channels = doc.channels as Record<string, Record<string, unknown>>;
    expect(Object.keys(channels).sort()).toEqual(['alpha', 'beta']);
    expect(channels.beta).toEqual({ address: 'b' });
    const messages = channels.alpha.messages as Record<string, Record<string, unknown>>;
    expect(messages.m.payload).toEqual({ type: 'string' });
    expect(doc.operations).toEqual(source.operations);
  });
});

describe('info description', () => {
  it('says a channel slice is a subset in place of the description of the whole API', () => {
    const doc = deepFreeze({
      ...makeChannelsFixture(),
      info: { title: 'Lights', description: 'y'.repeat(150) },
    });

    const slice = expectDefined(extractAsyncApiSlice(doc, { kind: 'channel', channelId: 'alpha' }));
    expect((slice.document.info as { description: string }).description).toBe(
      'This is a subset of the full specification, limited to the `alpha` channel.',
    );
  });
});
