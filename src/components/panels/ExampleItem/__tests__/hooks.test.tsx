import { describe, expect, it } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { createStore, Provider as JotaiProvider, useAtomValue } from 'jotai';
import '@testing-library/jest-dom/vitest';
import { schemaKind } from '../../../../types/common.js';

import type { ReactNode } from 'react';
import type { GlobalStoreAtom } from '../../../../jotai/store.js';
import type { SchemaEntry } from '../../../../types/store.js';

import { globalStoreAtom } from '../../../../jotai/store.js';
import { itemStoreAtom } from '../../../../jotai/itemStore.js';
import { ItemIdContext } from '../../../../hooks/useDeepLinkSection.js';
import { normalizeOptions } from '../../../../options/normalizeOptions.js';
import {
  buildExampleAtomKey,
  exampleStoreAtom,
  generatedExampleAtom,
} from '../../../../jotai/examples.js';
import { populateOpenApiStore } from '../../../../adapters/openapi/store.js';
import { toRecord } from '../../../../adapters/helpers.js';
import { createOpenApiStoreContext } from '../../../../adapters/openapi/resolver.js';
import { markdocParser } from '../../../../components/markdoc/markdocParser.js';
import type { PayloadExamplesPanelItem } from '../../../../types/content.js';
import { discriminatorVariantsDefinition } from './__mocks__/discriminator-variants.js';
import { channelItem } from '../../../__tests__/channelItem.js';

import { useActiveVariantSchemaId, useExamplePanel, useSchemaVariantSelection } from '../hooks.js';

const TEST_ITEM_ID = 'test-item';

function makeOneOfSchemaStore(): Record<string, SchemaEntry> {
  return {
    'components/schemas/Identity Verification': {
      id: 'components/schemas/Identity Verification',
      kind: schemaKind.JSON_SCHEMA,
      title: 'Identity Verification',
      data: { type: 'object', properties: { idType: { type: 'string' } } },
    },
    'components/schemas/Fraud Prevention': {
      id: 'components/schemas/Fraud Prevention',
      kind: schemaKind.JSON_SCHEMA,
      title: 'Fraud Prevention',
      data: { type: 'object', properties: { riskScore: { type: 'number' } } },
    },
    body: {
      id: 'body',
      kind: schemaKind.JSON_SCHEMA,
      data: {
        oneOf: [
          { $ref: '#/components/schemas/Identity Verification' },
          { $ref: '#/components/schemas/Fraud Prevention' },
        ],
      },
    },
  };
}

function makeWrapper(
  schemaStore: GlobalStoreAtom['store']['schemaStore'],
  itemId: string | undefined = TEST_ITEM_ID,
  channelMessages: string[] = [],
) {
  const jotaiStore = createStore();
  const options = normalizeOptions({
    specType: 'openapi',
    downloadUrls: [],
    metadata: {},
    basePath: '',
  });
  const exampleStore = Object.fromEntries(
    ['cancel-ex', 'fallback-ex', 'media-ex', 'req-ex'].map((id) => [id, { id, value: {} }]),
  );
  jotaiStore.set(globalStoreAtom, {
    items: channelMessages.length > 0 ? [channelItem(itemId ?? '', channelMessages)] : [],
    store: { schemaStore, exampleStore, securitySchemeStore: {} },
    options,
  });

  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <JotaiProvider store={jotaiStore}>
        <ItemIdContext.Provider value={itemId}>{children}</ItemIdContext.Provider>
      </JotaiProvider>
    );
  }

  return { jotaiStore, Wrapper };
}

describe('useSchemaVariantSelection driven by getSchemaVariantSelector (oneOf source)', () => {
  it('exposes one option per oneOf $ref — keyed by the stored schema id, labelled by its title', () => {
    const { Wrapper } = makeWrapper(makeOneOfSchemaStore());
    const { result } = renderHook(() => useSchemaVariantSelection('body'), {
      wrapper: Wrapper,
    });

    expect(result.current?.options).toEqual([
      {
        key: 'components/schemas/Identity Verification',
        label: 'Identity Verification',
      },
      {
        key: 'components/schemas/Fraud Prevention',
        label: 'Fraud Prevention',
      },
    ]);
    expect(result.current?.activeIdx).toBe(0);
  });

  it('still returns undefined for plain object schemas (no variants of any kind)', () => {
    const { Wrapper } = makeWrapper({
      plain: {
        id: 'plain',
        kind: schemaKind.JSON_SCHEMA,
        data: { type: 'object', properties: { id: { type: 'string' } } },
      },
    });
    const { result } = renderHook(() => useSchemaVariantSelection('plain'), { wrapper: Wrapper });
    expect(result.current).toBeUndefined();
  });

  it('onSelect writes to activeOneOf[<switcher label>] — same slot as the middle schema panel', () => {
    const { jotaiStore, Wrapper } = makeWrapper(makeOneOfSchemaStore());
    const { result } = renderHook(() => useSchemaVariantSelection('body'), {
      wrapper: Wrapper,
    });

    act(() => result.current?.onSelect(1));

    expect(jotaiStore.get(itemStoreAtom(TEST_ITEM_ID)).activeOneOf['One of:']).toBe(1);
  });

  it('picks up a selection the middle schema panel wrote at activeOneOf[<switcher label>]', () => {
    const { jotaiStore, Wrapper } = makeWrapper(makeOneOfSchemaStore());
    jotaiStore.set(itemStoreAtom(TEST_ITEM_ID), {
      activeOneOf: { 'One of:': 1 },
    });

    const { result } = renderHook(() => useSchemaVariantSelection('body'), {
      wrapper: Wrapper,
    });
    expect(result.current?.activeIdx).toBe(1);
  });
});

function makeNestedOneOfSchemaStore(): Record<string, SchemaEntry> {
  return {
    'components/schemas/PnrMetadataWrapper': {
      id: 'components/schemas/PnrMetadataWrapper',
      kind: schemaKind.JSON_SCHEMA,
      title: 'PnrMetadataWrapper',
      data: { type: 'object', properties: { pnrId: { type: 'string' } } },
    },
    'components/schemas/EventMetadataWrapper': {
      id: 'components/schemas/EventMetadataWrapper',
      kind: schemaKind.JSON_SCHEMA,
      title: 'EventMetadataWrapper',
      data: { type: 'object', properties: { eventId: { type: 'string' } } },
    },
    'components/schemas/LegMetadataWrapper': {
      id: 'components/schemas/LegMetadataWrapper',
      kind: schemaKind.JSON_SCHEMA,
      title: 'LegMetadataWrapper',
      data: { type: 'object', properties: { legId: { type: 'string' } } },
    },
    'components/schemas/EntityMetadata': {
      id: 'components/schemas/EntityMetadata',
      kind: schemaKind.JSON_SCHEMA,
      title: 'EntityMetadata',
      data: {
        oneOf: [
          { $ref: '#/components/schemas/PnrMetadataWrapper' },
          { $ref: '#/components/schemas/EventMetadataWrapper' },
          { $ref: '#/components/schemas/LegMetadataWrapper' },
        ],
      },
    },
    body: {
      id: 'body',
      kind: schemaKind.JSON_SCHEMA,
      data: {
        type: 'object',
        required: ['entityMetadata'],
        properties: {
          entityMetadata: { $ref: '#/components/schemas/EntityMetadata' },
          name: { type: 'string' },
        },
      },
    },
  };
}

describe('Sync invariant (nested oneOf at entityMetadata): museum.yml /dublicate-description', () => {
  it('right-panel hook surfaces the nested oneOf as a 3-option switcher', () => {
    const { Wrapper } = makeWrapper(makeNestedOneOfSchemaStore());
    const { result } = renderHook(() => useSchemaVariantSelection('body'), {
      wrapper: Wrapper,
    });

    expect(result.current?.options.map((o) => o.label)).toEqual([
      'PnrMetadataWrapper',
      'EventMetadataWrapper',
      'LegMetadataWrapper',
    ]);
  });

  it.each([
    ['example', { example: { name: 'Trip' } }],
    ['examples', { examples: [{ name: 'Trip' }] }],
  ])(
    'hides the switcher when the body has its own %s: the sample is that example whatever the pick',
    (_keyword, ownExample) => {
      const store = makeNestedOneOfSchemaStore();
      Object.assign(store.body.data, ownExample);
      const { Wrapper } = makeWrapper(store);
      const { result } = renderHook(() => useSchemaVariantSelection('body'), {
        wrapper: Wrapper,
      });

      expect(result.current).toBeUndefined();
    },
  );

  it.each([
    ['an empty examples list', { examples: [] }],
    ['a named examples map', { examples: { trip: { value: { name: 'Trip' } } } }],
  ])('keeps the switcher when the body has %s: the sampler ignores it', (_shape, ownExamples) => {
    const store = makeNestedOneOfSchemaStore();
    Object.assign(store.body.data, ownExamples);
    const { Wrapper } = makeWrapper(store);
    const { result } = renderHook(() => useSchemaVariantSelection('body'), {
      wrapper: Wrapper,
    });

    expect(result.current?.options).toHaveLength(3);
  });

  it('right-panel hook follows middle-panel selection at activeOneOf[entityMetadata/One of:]', () => {
    const { jotaiStore, Wrapper } = makeWrapper(makeNestedOneOfSchemaStore());
    jotaiStore.set(itemStoreAtom(TEST_ITEM_ID), {
      activeOneOf: { 'entityMetadata/One of:': 1 },
    });

    const { result } = renderHook(() => useSchemaVariantSelection('body'), {
      wrapper: Wrapper,
    });
    expect(result.current?.activeIdx).toBe(1);
  });
});

function makePayloadNode(
  overrides: Partial<PayloadExamplesPanelItem> = {},
): PayloadExamplesPanelItem {
  return {
    kind: 'payload',
    examples: [],
    ...overrides,
  };
}

describe('useExamplePanel active-message fallback', () => {
  it('drops example ids whose store entry is missing', () => {
    const { Wrapper } = makeWrapper({});
    const node = makePayloadNode({ exampleIds: ['fallback-ex', 'restricted-ex'] });

    const { result } = renderHook(() => useExamplePanel(node), { wrapper: Wrapper });

    expect(result.current.exampleIds).toEqual(['fallback-ex']);
  });

  it('resolves the first message when none is active, not the channel-wide example aggregate', () => {
    const { Wrapper } = makeWrapper({}, TEST_ITEM_ID, ['requestRide', 'cancelRide']);

    const node = makePayloadNode({
      schemaId: 'request-ride-schema',
      exampleIds: ['req-ex', 'cancel-ex'],
      messagesByKey: {
        requestRide: { schemaId: 'request-ride-schema', exampleIds: ['req-ex'] },
        cancelRide: { schemaId: 'cancel-ride-schema', exampleIds: ['cancel-ex'] },
      },
    });

    const { result } = renderHook(() => useExamplePanel(node), { wrapper: Wrapper });

    expect(result.current.schemaId).toBe('request-ride-schema');
    expect(result.current.exampleIds).toEqual(['req-ex']);
  });

  it('resolves messagesByKey[activeMessageKey] and reacts to runtime switches', () => {
    const { jotaiStore, Wrapper } = makeWrapper({}, TEST_ITEM_ID, ['requestRide', 'cancelRide']);
    jotaiStore.set(itemStoreAtom(TEST_ITEM_ID), {
      activeMessageKey: 'requestRide',
    });

    const node = makePayloadNode({
      schemaId: 'fallback-schema',
      messagesByKey: {
        requestRide: { schemaId: 'request-ride-schema', exampleIds: ['req-ex'] },
        cancelRide: { schemaId: 'cancel-ride-schema', exampleIds: ['cancel-ex'] },
      },
    });

    const { result } = renderHook(() => useExamplePanel(node), { wrapper: Wrapper });
    expect(result.current.schemaId).toBe('request-ride-schema');

    act(() =>
      jotaiStore.set(itemStoreAtom(TEST_ITEM_ID), {
        activeMessageKey: 'cancelRide',
      }),
    );

    expect(result.current.schemaId).toBe('cancel-ride-schema');
    expect(result.current.exampleIds).toEqual(['cancel-ex']);
    expect(result.current.isMessageWithoutPayload).toBe(false);
  });

  it('resolves no sample when the active message has no payload instead of keeping another message sample', () => {
    const { jotaiStore, Wrapper } = makeWrapper({}, TEST_ITEM_ID, ['orderReady', 'ping']);
    jotaiStore.set(itemStoreAtom(TEST_ITEM_ID), {
      activeMessageKey: 'ping',
    });

    const node = makePayloadNode({
      schemaId: 'order-ready-schema',
      messagesByKey: {
        orderReady: { schemaId: 'order-ready-schema' },
        ping: {},
      },
    });

    const { result } = renderHook(() => useExamplePanel(node), { wrapper: Wrapper });

    expect(result.current.schemaId).toBeUndefined();
    expect(result.current.exampleIds).toBeUndefined();
    expect(result.current.isMessageWithoutPayload).toBe(true);
  });

  it('falls back to node.schemaId when the item lists no message that messagesByKey has', () => {
    const { Wrapper } = makeWrapper({}, TEST_ITEM_ID, ['unknownMessage']);

    const node = makePayloadNode({
      schemaId: 'fallback-schema',
      exampleIds: ['fallback-ex'],
      messagesByKey: {
        requestRide: { schemaId: 'request-ride-schema', exampleIds: ['req-ex'] },
      },
    });

    const { result } = renderHook(() => useExamplePanel(node), { wrapper: Wrapper });

    expect(result.current.schemaId).toBe('fallback-schema');
    expect(result.current.exampleIds).toEqual(['fallback-ex']);
  });

  it('resolves the first messagesByKey entry when no channel item matches the item id', () => {
    const { Wrapper } = makeWrapper({});

    const node = makePayloadNode({
      schemaId: 'fallback-schema',
      exampleIds: ['fallback-ex'],
      messagesByKey: {
        requestRide: { schemaId: 'request-ride-schema', exampleIds: ['req-ex'] },
        cancelRide: { schemaId: 'cancel-ride-schema', exampleIds: ['cancel-ex'] },
      },
    });

    const { result } = renderHook(() => useExamplePanel(node), { wrapper: Wrapper });

    expect(result.current.schemaId).toBe('request-ride-schema');
    expect(result.current.exampleIds).toEqual(['req-ex']);
  });

  it('keeps a stable exampleIds reference across re-renders with unchanged inputs', () => {
    const { Wrapper } = makeWrapper({});
    const node = makePayloadNode({ exampleIds: ['fallback-ex', 'req-ex'] });

    const { result, rerender } = renderHook(() => useExamplePanel(node), { wrapper: Wrapper });

    const first = result.current.exampleIds;
    rerender();
    const second = result.current.exampleIds;

    expect(second).toBe(first);
    expect(second).toEqual(['fallback-ex', 'req-ex']);
  });

  it('lets mediaTypeSchemas[activeMediaType] win over messagesByKey when both resolve', () => {
    const { jotaiStore, Wrapper } = makeWrapper({});
    jotaiStore.set(itemStoreAtom(TEST_ITEM_ID), {
      activeMessageKey: 'requestRide',
    });

    const node = makePayloadNode({
      schemaId: 'fallback-schema',
      mediaTypes: ['application/json'],
      mediaTypeSchemas: {
        'application/json': { schemaId: 'media-schema', exampleIds: ['media-ex'] },
      },
      messagesByKey: {
        requestRide: { schemaId: 'request-ride-schema', exampleIds: ['req-ex'] },
      },
    });

    const { result } = renderHook(() => useExamplePanel(node), { wrapper: Wrapper });

    expect(result.current.schemaId).toBe('media-schema');
    expect(result.current.exampleIds).toEqual(['media-ex']);
  });
});

describe('useActiveVariantSchemaId driven by getSchemaVariantSelector (oneOf source)', () => {
  it('keeps the host id for a root-level pick: the sampler rewrites the host to that variant', () => {
    const { jotaiStore, Wrapper } = makeWrapper(makeOneOfSchemaStore());
    jotaiStore.set(itemStoreAtom(TEST_ITEM_ID), {
      activeOneOf: { 'One of:': 1 },
    });

    const { result } = renderHook(() => useActiveVariantSchemaId('body'), {
      wrapper: Wrapper,
    });
    expect(result.current).toBe('body');
  });

  it('keeps the host id for a discriminator pick so the sample carries the host properties and the mapping value', () => {
    const store: Record<string, SchemaEntry> = {
      'components/schemas/Card': {
        id: 'components/schemas/Card',
        kind: schemaKind.JSON_SCHEMA,
        data: { type: 'object', properties: { last4: { type: 'string' } } },
      },
      body: {
        id: 'body',
        kind: schemaKind.JSON_SCHEMA,
        data: {
          type: 'object',
          required: ['amount'],
          properties: { amount: { type: 'number' } },
          oneOf: [{ $ref: '#/components/schemas/Card' }],
          discriminator: {
            propertyName: 'method',
            mapping: { card: '#/components/schemas/Card' },
          },
        },
      },
    };
    const { jotaiStore, Wrapper } = makeWrapper(store);
    jotaiStore.set(itemStoreAtom(TEST_ITEM_ID), { activeDiscriminator: { method: 0 } });

    const { result } = renderHook(() => useActiveVariantSchemaId('body'), {
      wrapper: Wrapper,
    });
    expect(result.current).toBe('body');
  });

  it('samples a sibling variant alone when the host inherits the discriminator through allOf', () => {
    const schema = (id: string, data: Record<string, unknown>): SchemaEntry => ({
      id,
      kind: schemaKind.JSON_SCHEMA,
      data,
    });
    const store: Record<string, SchemaEntry> = {
      'components/schemas/Pet': schema('components/schemas/Pet', {
        type: 'object',
        properties: { petType: { type: 'string' } },
        discriminator: {
          propertyName: 'petType',
          mapping: { cat: '#/components/schemas/Cat', dog: '#/components/schemas/Dog' },
        },
      }),
      'components/schemas/Cat': schema('components/schemas/Cat', {
        allOf: [
          { $ref: '#/components/schemas/Pet' },
          { properties: { huntingSkill: { type: 'string' } } },
        ],
      }),
      'components/schemas/Dog': schema('components/schemas/Dog', {
        allOf: [
          { $ref: '#/components/schemas/Pet' },
          { properties: { packSize: { type: 'integer' } } },
        ],
      }),
    };
    const { jotaiStore, Wrapper } = makeWrapper(store);
    jotaiStore.set(itemStoreAtom(TEST_ITEM_ID), { activeDiscriminator: { petType: 1 } });

    const { result } = renderHook(() => useActiveVariantSchemaId('components/schemas/Cat'), {
      wrapper: Wrapper,
    });
    expect(result.current).toBe('components/schemas/Dog');
  });

  it('samples a variant that is a discriminator host itself on its own', () => {
    const schema = (id: string, data: Record<string, unknown>): SchemaEntry => ({
      id,
      kind: schemaKind.JSON_SCHEMA,
      data,
    });
    const store: Record<string, SchemaEntry> = {
      'components/schemas/Error': schema('components/schemas/Error', { type: 'object' }),
      'components/schemas/Pet': schema('components/schemas/Pet', {
        type: 'object',
        discriminator: { propertyName: 'petType', mapping: { cat: '#/components/schemas/Cat' } },
      }),
      'components/schemas/Cat': schema('components/schemas/Cat', {
        allOf: [{ $ref: '#/components/schemas/Pet' }],
      }),
      body: schema('body', {
        oneOf: [{ $ref: '#/components/schemas/Error' }, { $ref: '#/components/schemas/Pet' }],
      }),
    };
    const { jotaiStore, Wrapper } = makeWrapper(store);
    jotaiStore.set(itemStoreAtom(TEST_ITEM_ID), { activeOneOf: { 'One of:': 1 } });

    const { result } = renderHook(() => useActiveVariantSchemaId('body'), { wrapper: Wrapper });
    expect(result.current).toBe('components/schemas/Pet');
  });

  it('returns the original schema id when there are no variants', () => {
    const { Wrapper } = makeWrapper({
      plain: { id: 'plain', kind: schemaKind.JSON_SCHEMA, data: { type: 'object' } },
    });
    const { result } = renderHook(() => useActiveVariantSchemaId('plain'), {
      wrapper: Wrapper,
    });
    expect(result.current).toBe('plain');
  });
});

function makeOneOfInOneOfSchemaStore(): Record<string, SchemaEntry> {
  const schema = (id: string, data: Record<string, unknown>): SchemaEntry => ({
    id,
    kind: schemaKind.JSON_SCHEMA,
    data,
  });
  return {
    'components/schemas/OtpVerified': schema('components/schemas/OtpVerified', {
      type: 'object',
      properties: { message: { type: 'string' } },
    }),
    'components/schemas/OtpFailed': schema('components/schemas/OtpFailed', {
      type: 'object',
      properties: { choices: { oneOf: [{ type: 'string' }, { type: 'null' }] } },
    }),
    'components/schemas/Answers': schema('components/schemas/Answers', {
      type: 'object',
      properties: { message: { type: 'string' } },
    }),
    'components/schemas/Otp': schema('components/schemas/Otp', {
      oneOf: [
        { $ref: '#/components/schemas/OtpVerified' },
        { $ref: '#/components/schemas/OtpFailed' },
      ],
    }),
    body: schema('body', {
      oneOf: [{ $ref: '#/components/schemas/Otp' }, { $ref: '#/components/schemas/Answers' }],
    }),
  };
}

describe('useSchemaVariantSelection (oneOf nested in a oneOf variant)', () => {
  it('lists every leaf variant, labelled by its parent', () => {
    const { Wrapper } = makeWrapper(makeOneOfInOneOfSchemaStore());
    const { result } = renderHook(() => useSchemaVariantSelection('body'), { wrapper: Wrapper });

    expect(result.current?.options.map((opt) => opt.label)).toEqual([
      'Otp / OtpVerified',
      'Otp / OtpFailed',
      'Answers',
    ]);
  });

  it('picking a nested leaf also switches its parent, at the keys the middle panel reads', () => {
    const { jotaiStore, Wrapper } = makeWrapper(makeOneOfInOneOfSchemaStore());
    jotaiStore.set(itemStoreAtom(TEST_ITEM_ID), { activeOneOf: { 'One of:': 1 } });
    const { result } = renderHook(() => useSchemaVariantSelection('body'), { wrapper: Wrapper });

    act(() => result.current?.onSelect(1));

    expect(jotaiStore.get(itemStoreAtom(TEST_ITEM_ID)).activeOneOf).toEqual({
      'One of:': 0,
      '&oneof=0/One of:': 1,
    });
    expect(result.current?.activeIdx).toBe(1);
  });

  it('follows a nested pick made in the middle panel without moving to the parent sibling', () => {
    const { jotaiStore, Wrapper } = makeWrapper(makeOneOfInOneOfSchemaStore());
    jotaiStore.set(itemStoreAtom(TEST_ITEM_ID), { activeOneOf: { '&oneof=0/One of:': 1 } });
    const { result } = renderHook(() => useSchemaVariantSelection('body'), { wrapper: Wrapper });

    expect(result.current?.activeIdx).toBe(1);
  });

  it('ignores a pick made on a field inside a variant', () => {
    const { jotaiStore, Wrapper } = makeWrapper(makeOneOfInOneOfSchemaStore());
    jotaiStore.set(itemStoreAtom(TEST_ITEM_ID), {
      activeOneOf: { '&oneof=0/One of:': 1, '&oneof=0&oneof=1/choices/One of:': 1 },
    });
    const { result } = renderHook(() => useSchemaVariantSelection('body'), { wrapper: Wrapper });

    expect(result.current?.activeIdx).toBe(1);
  });
});

describe('useActiveVariantSchemaId (oneOf nested in a oneOf variant)', () => {
  it('keeps the host id: the sampler store merges the nested variant into the host', () => {
    const { jotaiStore, Wrapper } = makeWrapper(makeOneOfInOneOfSchemaStore());
    jotaiStore.set(itemStoreAtom(TEST_ITEM_ID), { activeOneOf: { '&oneof=0/One of:': 1 } });
    const { result } = renderHook(() => useActiveVariantSchemaId('body'), { wrapper: Wrapper });

    expect(result.current).toBe('body');
  });

  it('samples the nested variant alone when the host does not declare the axis', () => {
    const store = makeOneOfInOneOfSchemaStore();
    store['components/schemas/Pet'] = {
      id: 'components/schemas/Pet',
      kind: schemaKind.JSON_SCHEMA,
      data: {
        discriminator: { propertyName: 'kind', mapping: { otp: '#/components/schemas/Otp' } },
      },
    };
    store.body = {
      ...store.body,
      data: { allOf: [{ $ref: '#/components/schemas/Pet' }] },
    };
    const { jotaiStore, Wrapper } = makeWrapper(store);
    jotaiStore.set(itemStoreAtom(TEST_ITEM_ID), {
      activeDiscriminator: { kind: 0 },
      activeOneOf: { '&d=0/One of:': 1 },
    });
    const { result } = renderHook(() => useActiveVariantSchemaId('body'), { wrapper: Wrapper });

    expect(result.current).toBe('components/schemas/OtpFailed');
  });

  it('samples the selected variant when the body is itself one of the host options', () => {
    const entry = (id: string, data: Record<string, unknown>): SchemaEntry => ({
      id,
      kind: schemaKind.JSON_SCHEMA,
      data,
    });
    const store: Record<string, SchemaEntry> = {
      'components/schemas/Pet': entry('components/schemas/Pet', {
        type: 'object',
        properties: { kind: { type: 'string' } },
        discriminator: {
          propertyName: 'kind',
          mapping: { cat: '#/components/schemas/Cat', dog: '#/components/schemas/Dog' },
        },
      }),
      'components/schemas/Cat': entry('components/schemas/Cat', {
        allOf: [{ $ref: '#/components/schemas/Pet' }],
      }),
      'components/schemas/Dog': entry('components/schemas/Dog', {
        allOf: [{ $ref: '#/components/schemas/Pet' }],
      }),
    };
    const { jotaiStore, Wrapper } = makeWrapper(store);
    jotaiStore.set(itemStoreAtom(TEST_ITEM_ID), { activeDiscriminator: { kind: 1 } });
    const { result } = renderHook(() => useActiveVariantSchemaId('components/schemas/Cat'), {
      wrapper: Wrapper,
    });

    expect(result.current).toBe('components/schemas/Dog');
  });
});

describe('useActiveVariantSchemaId (nested oneOf with inline options)', () => {
  it('keeps sampling the parent variant — inline options have no schema id to sample', () => {
    const store = makeOneOfInOneOfSchemaStore();
    store['components/schemas/Otp'] = {
      ...store['components/schemas/Otp'],
      data: { oneOf: [{ type: 'object' }, { type: 'string' }] },
    };
    const { jotaiStore, Wrapper } = makeWrapper(store);
    jotaiStore.set(itemStoreAtom(TEST_ITEM_ID), { activeOneOf: { '&oneof=0/One of:': 1 } });
    const { result } = renderHook(() => useActiveVariantSchemaId('body'), { wrapper: Wrapper });

    expect(result.current).toBe('body');
  });
});

describe('discriminator variants definition', () => {
  const { schemaStore } = populateOpenApiStore(
    discriminatorVariantsDefinition,
    createOpenApiStoreContext(toRecord(discriminatorVariantsDefinition)),
    normalizeOptions({
      specType: 'openapi',
      downloadUrls: [],
      metadata: {},
      markdownParser: markdocParser,
    }),
  );

  const coffee = { kind: 'espresso', shots: 0 };
  const tea = { kind: 'tea', leaf: 'string' };
  const drinks = { coffee, tea };
  const cat = { petType: 'Cat', name: 'string', meows: true };
  const dog = { petType: 'Dog', name: 'string', barks: true };
  const pets = { Cat: cat, Dog: dog };
  const shapes = { Circle: { radius: 0 }, Square: { side: 0 } };
  const methods = {
    CardMethod: { type: 'CardMethod', last4: 'string' },
    BankTransfer: { type: 'BankTransfer', iban: 'string' },
  };
  const lab = { type: 'lab', retrieves: true };
  const poodle = { type: 'poodle', curls: 0 };
  const feline = { type: 'cat', indoor: true };
  const espresso = { kind: 'brew', style: 'espresso', shots: 0 };
  const leafDrinks = { coffee, tea: { kind: 'string', leaf: 'string' } };
  const unstampedMethods = {
    CardMethod: { type: 'string', last4: 'string' },
    BankTransfer: { type: 'string', iban: 'string' },
  };

  it.each<[string, Record<string, unknown>]>([
    ['PlainOneOf', shapes],
    ['PlainAnyOf', shapes],
    ['Beverage', drinks],
    ['Pet', pets],
    [
      'Payment',
      {
        card: { method: 'card', amount: 4.2, last4: 'string' },
        bank: { method: 'bank', amount: 4.2, iban: 'string' },
      },
    ],
    [
      'Vehicle',
      { car: { kind: 'car', wheels: 0, doors: 0 }, bike: { kind: 'bike', wheels: 0, gears: 0 } },
    ],
    [
      'Shipment',
      {
        air: { mode: 'air', weight: 1.5, flight: 'string' },
        sea: { mode: 'sea', weight: 1.5, vessel: 'string' },
        road: { mode: 'road', weight: 1.5, plate: 'string' },
      },
    ],
    ['KindPet', { cat: { petType: 'cat', meows: true }, dog: { petType: 'dog', barks: true } }],
    [
      'NamedKindPet',
      {
        NamedCat: { petType: 'cat', meows: true },
        NamedDog: { petType: 'cat', barks: true },
      },
    ],
    ['Cat', pets],
    ['HouseCat', pets],
    ['MaybeDog', pets],
    ['TeaOrder', leafDrinks],
    [
      'Drink',
      {
        'brew / espresso': { ...espresso, refill: espresso },
        'brew / latte': { kind: 'brew', style: 'latte', milk: 'string' },
        juice: { kind: 'juice', fruit: 'string' },
      },
    ],
    [
      'Snack',
      {
        chips: { kind: 'chips', refill: { kind: 'chips', refill: {} } },
        cookie: { kind: 'cookie', chocolate: true },
      },
    ],
    [
      'Menu',
      {
        'brew / espresso': [{ ...espresso, refill: {} }],
        'brew / latte': [{ kind: 'brew', style: 'latte', milk: 'string' }],
        juice: [{ kind: 'juice', fruit: 'string' }],
      },
    ],
    [
      'Layout',
      { row: { kind: 'row', items: [{ kind: 'row', items: [] }] }, dot: { kind: 'dot', r: 0 } },
    ],
    [
      'LayoutRow',
      {
        row: { kind: 'string', items: [{ kind: 'row', items: [{}] }] },
        dot: { kind: 'string', items: [{ kind: 'dot', r: 0 }] },
      },
    ],
    ['BareDrink', drinks],
    ['DrinkSettings', { coffee: { default: coffee }, tea: { default: tea } }],
    ['PaymentMethod', methods],
    ['AnyPaymentMethod', methods],
    ['ExampleHostMethod', methods],
    [
      'InheritedExampleMethod',
      {
        InheritCard: { type: 'InheritCard', last4: 'string' },
        InheritBank: { type: 'InheritBank', iban: 'string' },
      },
    ],
    [
      'PinnedMethod',
      {
        ConstCard: { type: 'card' },
        RefEnumCard: { type: 'card-ref' },
        BaseCard: { type: 'card-base', last4: 'string' },
      },
    ],
    ['RestrictedMethod', unstampedMethods],
    ['PointerMethod', unstampedMethods],
    ['ConstChoiceMethod', unstampedMethods],
    ['OuterRestrictedMethod', unstampedMethods],
    ['Animal', { lab, poodle, cat: feline }],
    [
      'Creature',
      {
        'dog / lab': { species: 'dog', breed: 'lab', retrieves: true },
        'dog / poodle': { species: 'dog', breed: 'poodle', curls: 0 },
        cat: { species: 'cat', indoor: true },
      },
    ],
    ['ZooAnimal', { 'dog / lab': lab, 'dog / poodle': poodle, cat: feline }],
    ['Pack', { 'PackDog / PackLab': lab, 'PackDog / PackPoodle': poodle, PackCat: feline }],
    [
      'Shepherd',
      {
        'herding / shepherd': { group: 'string', breed: 'string', herds: true },
        'herding / collie': { group: 'string', breed: 'string', smart: true },
        toy: { group: 'string', tiny: true },
      },
    ],
  ])('%s samples each option on its own', (name, samples) => {
    const schemaId = schemaStore[name] ? name : `components/schemas/${name}`;
    const { jotaiStore, Wrapper } = makeWrapper(schemaStore);
    const { result } = renderHook(
      () => ({
        selection: useSchemaVariantSelection(schemaId),
        activeId: useActiveVariantSchemaId(schemaId),
      }),
      { wrapper: Wrapper },
    );
    const labels = Object.keys(samples).filter(Boolean);

    expect(result.current.selection?.options.map((option) => option.label)).toEqual(
      labels.length > 0 ? labels : undefined,
    );
    for (const [label, expected] of Object.entries(samples)) {
      if (label) act(() => result.current.selection?.onSelect(labels.indexOf(label)));
      const key = buildExampleAtomKey(
        result.current.activeId ?? '',
        'request',
        'application/json',
        TEST_ITEM_ID,
      );
      expect(jotaiStore.get(generatedExampleAtom(key))).toEqual(expected);
    }
  });
});

describe('useExamplePanel positional encoding', () => {
  it('returns the positional encodings of the active media type only', () => {
    const { Wrapper } = makeWrapper({});
    const node = makePayloadNode({
      mediaTypeSchemas: {
        'multipart/mixed': { schemaId: 'media', prefixEncoding: [{}, { contentType: 'image/*' }] },
        'application/json': { schemaId: 'media' },
      },
    });

    const { result } = renderHook(() => useExamplePanel(node), { wrapper: Wrapper });

    expect(result.current.activeMediaType).toBe('multipart/mixed');
    expect(result.current.content?.prefixEncoding).toEqual([{}, { contentType: 'image/*' }]);
    expect(result.current.content?.itemEncoding).toBeUndefined();
    act(() => result.current.selectMediaType('application/json'));
    expect(result.current.content?.prefixEncoding).toBeUndefined();
  });
});

describe('useExamplePanel subscriptions', () => {
  it('does not re-render a payload panel when the response code or the shared example changes', () => {
    const { jotaiStore, Wrapper } = makeWrapper({});
    const node = makePayloadNode({ exampleIds: ['req-ex'] });
    let renders = 0;

    renderHook(
      () => {
        renders += 1;
        return useExamplePanel(node);
      },
      { wrapper: Wrapper },
    );
    const settled = renders;
    act(() => jotaiStore.set(itemStoreAtom(TEST_ITEM_ID), { activeResponseCode: '404' }));
    act(() => jotaiStore.set(itemStoreAtom(TEST_ITEM_ID), { activeExampleKey: 'other' }));

    expect(renders).toBe(settled);
  });

  it('mounts on its first example in no more render passes than a plain atom read', () => {
    const { Wrapper } = makeWrapper({});
    const node = makePayloadNode({ exampleIds: ['req-ex'] });
    let panelRenders = 0;
    let atomReadRenders = 0;

    renderHook(
      () => {
        panelRenders += 1;
        return useExamplePanel(node);
      },
      { wrapper: Wrapper },
    );
    renderHook(
      () => {
        atomReadRenders += 1;
        return useAtomValue(exampleStoreAtom);
      },
      { wrapper: Wrapper },
    );

    expect(panelRenders).toBe(atomReadRenders);
  });
});

describe('useExamplePanel variant selection', () => {
  it('offers variants for a schema-only payload and none when it has explicit examples', () => {
    const { Wrapper } = makeWrapper(makeOneOfSchemaStore());

    const schemaOnly = renderHook(() => useExamplePanel(makePayloadNode({ schemaId: 'body' })), {
      wrapper: Wrapper,
    });
    const withExamples = renderHook(
      () => useExamplePanel(makePayloadNode({ schemaId: 'body', exampleIds: ['req-ex'] })),
      { wrapper: Wrapper },
    );

    expect(schemaOnly.result.current.variantSelection?.options).toHaveLength(2);
    expect(withExamples.result.current.variantSelection).toBeUndefined();
  });

  it('samples the picked variant, and the whole body for a streaming media type', () => {
    const entry = (id: string, data: Record<string, unknown>): SchemaEntry => ({
      id,
      kind: schemaKind.JSON_SCHEMA,
      data,
    });
    const { jotaiStore, Wrapper } = makeWrapper({
      'components/schemas/Pet': entry('components/schemas/Pet', {
        type: 'object',
        properties: { kind: { type: 'string' } },
        discriminator: {
          propertyName: 'kind',
          mapping: { cat: '#/components/schemas/Cat', dog: '#/components/schemas/Dog' },
        },
      }),
      'components/schemas/Cat': entry('components/schemas/Cat', {
        allOf: [{ $ref: '#/components/schemas/Pet' }],
      }),
      'components/schemas/Dog': entry('components/schemas/Dog', {
        allOf: [{ $ref: '#/components/schemas/Pet' }],
      }),
    });
    jotaiStore.set(itemStoreAtom(TEST_ITEM_ID), { activeDiscriminator: { kind: 1 } });
    const node = makePayloadNode({
      mediaTypeSchemas: {
        'application/json': { schemaId: 'components/schemas/Cat' },
        'application/x-ndjson': { schemaId: 'components/schemas/Cat' },
      },
    });

    const { result } = renderHook(() => useExamplePanel(node), { wrapper: Wrapper });
    expect(result.current.samplingSchemaId).toBe('components/schemas/Dog');

    act(() => result.current.selectMediaType('application/x-ndjson'));
    expect(result.current.samplingSchemaId).toBe('components/schemas/Cat');
  });
});
