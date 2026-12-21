import { atom } from 'jotai';
import { atomFamily } from 'jotai-family';
import * as Sampler from 'openapi-sampler';

import type { ExampleEntry } from '../types/store.js';
import type { FormFieldEncoding } from '../utils/form-urlencoded.js';

import { schemaKind } from '../types/common.js';
import { schemaDialect } from '../types/common.js';
import { convertSequentialSample } from '../services/code-samples/index.js';
import { applyActiveVariantsToStore } from '../services/code-samples/discriminator.js';
import { toSamplerSpec } from '../services/code-samples/sampler-spec.js';
import { GENERATED_SAMPLES_MAX_NODES } from '../options/constants.js';
import { isRecord } from '../utils/is-record.js';
import {
  isPositionalMultipartMediaType,
  isSequentialMediaType,
  mediaTypeEssence,
} from '../utils/media-type.js';
import { storeAtom, globalOptionsAtom, samplerOpenapiVersionAtom } from './store.js';
import { schemaStoreAtom } from './schema.js';
import { activeDiscriminatorSelectAtom, activeOneOfSelectAtom } from './itemStore.js';

type SampleContext = {
  context?: 'request' | 'response';
  skipNonRequired: boolean;
  maxSampleDepth?: number;
  isXml: boolean;
};

export const exampleStoreAtom = atom<Record<string, ExampleEntry>>(
  (get) => get(storeAtom).exampleStore ?? {},
);

function hasVariantSelections(
  disc?: Record<string, number>,
  oneOf?: Record<string, number>,
): boolean {
  return (!!disc && Object.keys(disc).length > 0) || (!!oneOf && Object.keys(oneOf).length > 0);
}

const defaultResolvedStoreAtom = atom<Record<string, Record<string, unknown>>>((get) =>
  applyActiveVariantsToStore({
    schemaStore: get(schemaStoreAtom),
    openapiVersion: get(samplerOpenapiVersionAtom),
  }),
);

const resolvedStoreForSamplerAtom = atomFamily((itemId: string) =>
  atom<Record<string, Record<string, unknown>>>((get) => {
    if (!itemId) return get(defaultResolvedStoreAtom);
    const disc = get(activeDiscriminatorSelectAtom(itemId));
    const oneOf = get(activeOneOfSelectAtom(itemId));
    if (!hasVariantSelections(disc, oneOf)) return get(defaultResolvedStoreAtom);
    return applyActiveVariantsToStore({
      schemaStore: get(schemaStoreAtom),
      activeDiscriminator: disc,
      activeOneOf: oneOf,
      openapiVersion: get(samplerOpenapiVersionAtom),
    });
  }),
);

const defaultVariantSpecAtom = atom<Record<string, unknown>>((get) =>
  toSamplerSpec(get(defaultResolvedStoreAtom), get(samplerOpenapiVersionAtom)),
);

export const itemSpecForSamplerAtom = atomFamily((itemId: string) =>
  atom<Record<string, unknown>>((get) => {
    const resolved = get(resolvedStoreForSamplerAtom(itemId));
    // Items without selections share the default map — reuse its stub too.
    if (resolved === get(defaultResolvedStoreAtom)) return get(defaultVariantSpecAtom);
    return toSamplerSpec(resolved, get(samplerOpenapiVersionAtom));
  }),
);

type ExampleAtomKeyParts = {
  itemId: string;
  schemaId: string;
  context?: 'request' | 'response';
  mediaType?: string;
  prefixEncoding?: FormFieldEncoding[];
  itemEncoding?: FormFieldEncoding;
  isItemSchema?: boolean;
};

const EMPTY_KEY = '';

export function buildExampleAtomKey(
  schemaId: string,
  context?: 'request' | 'response',
  mediaType?: string,
  itemId?: string,
  prefixEncoding?: FormFieldEncoding[],
  itemEncoding?: FormFieldEncoding,
  isItemSchema?: boolean,
): string {
  if (!schemaId) return EMPTY_KEY;
  return JSON.stringify({
    itemId: itemId ?? '',
    schemaId,
    context: context ?? '',
    mediaType: mediaType ?? '',
    ...(prefixEncoding && { prefixEncoding }),
    ...(itemEncoding && { itemEncoding }),
    ...(isItemSchema && { isItemSchema }),
  });
}

function parseExampleAtomKey(paramKey: string): ExampleAtomKeyParts | undefined {
  if (!paramKey) return undefined;
  try {
    const parsed = JSON.parse(paramKey) as Record<string, unknown>;
    if (!parsed || typeof parsed.schemaId !== 'string' || !parsed.schemaId) return undefined;
    const itemId = typeof parsed.itemId === 'string' ? parsed.itemId : '';
    const ctx = typeof parsed.context === 'string' ? parsed.context : '';
    const mt = typeof parsed.mediaType === 'string' ? parsed.mediaType : '';
    return {
      itemId,
      schemaId: parsed.schemaId,
      context: ctx === 'request' || ctx === 'response' ? ctx : undefined,
      mediaType: mt || undefined,
      ...(Array.isArray(parsed.prefixEncoding) && { prefixEncoding: parsed.prefixEncoding }),
      ...(isRecord(parsed.itemEncoding) && { itemEncoding: parsed.itemEncoding }),
      ...(parsed.isItemSchema === true && { isItemSchema: true }),
    };
  } catch {
    return undefined;
  }
}

export const generatedExampleAtom = atomFamily((paramKey: string) => {
  const parts = parseExampleAtomKey(paramKey);

  return atom<unknown>((get) => {
    if (!parts) return undefined;
    const { itemId, schemaId, context, mediaType, prefixEncoding, itemEncoding, isItemSchema } =
      parts;
    const schemaStore = get(schemaStoreAtom);
    const entry = schemaStore[schemaId];
    if (!entry || entry.kind !== schemaKind.JSON_SCHEMA) return undefined;

    const spec = get(itemSpecForSamplerAtom(itemId));
    // Sample the collapsed entry — raw entry.data still holds nested oneOf (always branch 0).
    const schemaForSampling = get(resolvedStoreForSamplerAtom(itemId))[schemaId] ?? entry.data;
    const { onlyRequiredInSamples, generatedSamplesMaxDepth } = get(globalOptionsAtom);

    const isXml = mediaType ? mediaTypeEssence(mediaType).includes('xml') : false;

    const skipNonRequired =
      entry.dialect !== schemaDialect.PROTOBUF && context !== 'response' && onlyRequiredInSamples;

    try {
      const sampleContext: SampleContext = {
        context,
        skipNonRequired,
        maxSampleDepth: generatedSamplesMaxDepth,
        isXml,
      };

      const sample = sampleSchema(schemaForSampling, spec, sampleContext);
      if (!mediaType || !isSequentialMediaType(mediaType)) return sample;
      if (sample == null && !isPositionalMultipartMediaType(mediaType)) return sample;
      return convertSequentialSample(
        sample,
        mediaType,
        entry.data,
        (variant) => sampleSchema(variant, spec, sampleContext),
        {
          prefixEncoding,
          itemEncoding,
          isItemSchema,
          resolveSchema: (ref) => schemaStore[ref]?.data,
        },
      );
    } catch {
      return undefined;
    }
  });
});

function sampleSchema(
  schema: Record<string, unknown>,
  spec: Record<string, unknown>,
  { context, skipNonRequired, maxSampleDepth, isXml }: SampleContext,
): unknown {
  return Sampler.sample(
    schema,
    {
      skipReadOnly: context === 'request',
      skipWriteOnly: context === 'response',
      quiet: true,
      skipNonRequired,
      maxSampleDepth,
      maxSampleNodes: GENERATED_SAMPLES_MAX_NODES,
      ...(isXml && { format: 'xml' }),
    },
    spec,
  );
}
