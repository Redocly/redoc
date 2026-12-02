import { useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { atom, useAtomValue, useSetAtom } from 'jotai';

import type { ExampleEntry, SchemaEntry } from '../../types/store.js';
import type { VariantSection } from '../../jotai/itemStore.js';
import type { FormFieldEncoding } from '../../utils/form-urlencoded.js';

import {
  exampleStoreAtom,
  generatedExampleAtom,
  buildExampleAtomKey,
} from '../../jotai/examples.js';
import { convertSampleToString } from '../../services/code-samples/index.js';
import { isSequentialMediaType } from '../../utils/media-type.js';
import { schemaStoreAtom } from '../../jotai/schema.js';
import { mediaTypeOverrideAtom } from '../../jotai/app.js';
import { buildVariantStoreId, itemStoreAtom, itemStoreFieldAtom } from '../../jotai/itemStore.js';
import { channelMessageKeysAtom } from '../../jotai/messages.js';
import { RESOURCES, statusClassOf, useTelemetry } from '../../telemetry/index.js';
import {
  buildOpenApiSectionSuffix,
  extractDeepLinkParamFromHash,
  hashIsForItem,
  hashIsInsideCallback,
  hashIsOutsideCallbacks,
  hashToElementId,
} from '../../utils/deep-link.js';
import { ItemIdContext, useCallbackScope, useDeepLinkUrl } from '../../hooks/useDeepLinkSection.js';
import { useUrlHash } from '../../hooks/useUrlHash.js';
import { useUrlHashReassert } from '../../hooks/useUrlHashReassert.js';
import { routingBasePathAtom } from '../../jotai/store.js';
import { toElementId } from '../../utils/url.js';

export function useExampleEntries(exampleIds: string[] | undefined): ExampleEntry[] {
  const store = useAtomValue(exampleStoreAtom);
  if (!exampleIds || exampleIds.length === 0) return [];
  return exampleIds.map((id) => store[id]).filter(Boolean);
}

export function useResolvedExamples(
  schemaId: string | undefined,
  exampleIds: string[] | undefined,
  context?: 'request' | 'response',
  mediaType?: string,
  section?: VariantSection,
  prefixEncoding?: FormFieldEncoding[],
  itemEncoding?: FormFieldEncoding,
  isItemSchema?: boolean,
): unknown[] {
  const explicit = useExampleEntries(exampleIds);
  const variantStoreId = buildVariantStoreId(useContext(ItemIdContext) ?? '', section);
  const paramKey = schemaId
    ? buildExampleAtomKey(
        schemaId,
        context,
        mediaType,
        variantStoreId,
        prefixEncoding,
        itemEncoding,
        isItemSchema,
      )
    : '';
  const generated = useAtomValue(generatedExampleAtom(paramKey));
  const schemaStore = useAtomValue(schemaStoreAtom);

  if (explicit.length > 0) {
    return explicit.map((e) =>
      convertExplicitExample(
        e.value,
        mediaType,
        schemaStore,
        schemaId,
        prefixEncoding,
        itemEncoding,
      ),
    );
  }

  if (generated !== undefined) {
    return [generated];
  }

  return [];
}

export function convertExplicitExample(
  value: unknown,
  mediaType: string | undefined,
  schemaStore: Record<string, SchemaEntry>,
  schemaId?: string,
  prefixEncoding?: FormFieldEncoding[],
  itemEncoding?: FormFieldEncoding,
): unknown {
  if (!mediaType || !isSequentialMediaType(mediaType)) return value;
  if (typeof value === 'string') return value;
  return convertSampleToString(
    value,
    mediaType,
    schemaId ? schemaStore[schemaId]?.data : undefined,
    false,
    { prefixEncoding, itemEncoding, resolveSchema: (ref) => schemaStore[ref]?.data },
  );
}

export function useResponseSectionDeepLink(
  activeCode: string,
  subSection: 'body' | 'headers',
): string {
  const suffix = useMemo(
    () => (activeCode ? buildOpenApiSectionSuffix('response', subSection, activeCode) : ''),
    [activeCode, subSection],
  );
  return useDeepLinkUrl(suffix);
}

export function useKeyFromHash(
  itemId: string | undefined,
  keys: readonly string[] | undefined,
  key: 'c' | 'm' | 'ct' | 'ex',
): string | undefined {
  const hash = useUrlHash({ enabled: !!itemId && !!keys?.length });
  const routingBasePath = useAtomValue(routingBasePathAtom);
  const callbackScope = useCallbackScope();

  return useMemo(() => {
    if (!itemId) return undefined;
    const hashId = hashToElementId(hash);
    const normalizedItemId = (toElementId(itemId, routingBasePath) ?? '').toLowerCase();
    if (!hashIsForItem(hashId, normalizedItemId)) return undefined;
    const inScope = callbackScope
      ? hashIsInsideCallback(hashId, normalizedItemId, callbackScope)
      : hashIsOutsideCallbacks(hashId, normalizedItemId);
    if (!inScope) return undefined;
    const extracted = extractDeepLinkParamFromHash(hash, key);
    if (!extracted) return undefined;

    // Hash values are lowercased; resolve back to the canonical key (e.g. "2XX") so strict equality holds downstream.
    return keys?.find((k) => k.toLowerCase() === extracted);
  }, [hash, itemId, keys, key, routingBasePath, callbackScope]);
}

/** The message a channel item shows: stored pick (if still listed), else the `m=` deep link, else the first message; `undefined` only when `messageKeys` is empty. A deep link the reader just followed beats the stored pick. */
export function useActiveMessageKey(
  itemId: string,
  messageKeys: readonly string[],
): string | undefined {
  const storedKey = useAtomValue(
    useMemo(() => itemStoreFieldAtom({ itemId, key: 'activeMessageKey' }), [itemId]),
  );
  const keyFromHash = useKeyFromHash(itemId, messageKeys, 'm');
  const reassert = useUrlHashReassert(messageKeys.length > 0);
  const prevHashKey = useRef<string | undefined>(undefined);
  const prevReassert = useRef(reassert);
  const hashJustChanged =
    keyFromHash !== undefined &&
    (keyFromHash !== prevHashKey.current || reassert !== prevReassert.current);

  useEffect(() => {
    prevHashKey.current = keyFromHash;
    prevReassert.current = reassert;
  }, [keyFromHash, reassert]);

  if (hashJustChanged) return keyFromHash;
  if (storedKey && messageKeys.includes(storedKey)) return storedKey;
  return keyFromHash ?? messageKeys[0];
}

const NO_CHANNEL_MESSAGE_KEYS = atom<ReadonlyMap<string, readonly string[]>>(new Map());

/** The message a right-panel item shows: `useActiveMessageKey` over the channel item's message keys, or over `panelKeys` when `itemId` matches no channel item (an embed). `undefined` when `panelKeys` is empty: the panel then has no per-message data, and the hook neither indexes the channels nor subscribes to the hash. */
export function usePanelMessageKey(
  itemId: string,
  panelKeys: readonly string[],
): string | undefined {
  const channelKeys = useAtomValue(
    panelKeys.length > 0 ? channelMessageKeysAtom : NO_CHANNEL_MESSAGE_KEYS,
  ).get(itemId);
  return useActiveMessageKey(itemId, channelKeys ?? panelKeys);
}

const NO_CODE_ATOM = atom<string | undefined>(undefined);

/** The response code an operation shows: stored pick (if still listed), else the `c=` deep link, else `preferredCode` (if listed), else the first code; `undefined` only when `codes` is empty. */
export function useActiveResponseCode(
  itemId: string,
  codes: readonly string[],
  preferredCode?: string,
): string | undefined {
  const hasCodes = codes.length > 0;
  const storedCode = useAtomValue(
    useMemo(
      () => (hasCodes ? itemStoreFieldAtom({ itemId, key: 'activeResponseCode' }) : NO_CODE_ATOM),
      [itemId, hasCodes],
    ),
  );
  const codeFromHash = useKeyFromHash(itemId, codes, 'c');

  if (storedCode && codes.includes(storedCode)) return storedCode;
  if (codeFromHash) return codeFromHash;
  if (preferredCode && codes.includes(preferredCode)) return preferredCode;
  return codes[0];
}

/** Selects a response code for the item: writes it to the item store and sends the response-code-tab telemetry. */
export function useSelectResponseCode(itemId: string, total: number): (code: string) => void {
  const setItemState = useSetAtom(itemStoreAtom(itemId));
  const telemetry = useTelemetry();
  return useCallback(
    (code: string) => {
      telemetry.sendResponseCodeTabClickedMessage([
        { ...RESOURCES.responseCodeTab, statusClass: statusClassOf(code), total },
      ]);
      setItemState({ activeResponseCode: code });
    },
    [telemetry, total, setItemState],
  );
}

/**
 * A `ct=` deep link selects the media type it targets; a later genuine user
 * pick clears the override (see `activeMediaTypeAtom`'s write). Leaving the
 * item clears it too, so the next page shows the reader's own preference.
 */
export function useMediaTypeFromHash(
  itemId: string | undefined,
  mediaTypes: string[] | undefined,
): void {
  const setMediaTypeOverride = useSetAtom(mediaTypeOverrideAtom);
  const ctFromUrl = useKeyFromHash(itemId, mediaTypes, 'ct');
  const reassert = useUrlHashReassert();
  const appliedRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (ctFromUrl) {
      setMediaTypeOverride(ctFromUrl);
      appliedRef.current = ctFromUrl;
    }
  }, [ctFromUrl, reassert, setMediaTypeOverride]);

  useEffect(
    () => () => {
      const applied = appliedRef.current;
      if (!applied) return;
      // Only undo this hook's own write; an override set elsewhere stays.
      setMediaTypeOverride((current) => (current === applied ? undefined : current));
    },
    [setMediaTypeOverride],
  );
}

/**
 * An `ex=` deep link selects the example it names in every panel of the item (they share
 * `activeExampleKey`); a later genuine pick replaces it. Keys are the spec's example map keys.
 */
export function useExampleKeyFromHash(
  itemId: string | undefined,
  exampleIds: string[] | undefined,
): void {
  const exampleStore = useAtomValue(exampleStoreAtom);
  const setItemState = useSetAtom(itemStoreAtom(itemId ?? ''));
  const keys = useMemo(
    () => (exampleIds ?? []).map((id) => exampleStore[id]?.key).filter((k): k is string => !!k),
    [exampleIds, exampleStore],
  );
  const keyFromUrl = useKeyFromHash(itemId, keys, 'ex');
  const reassert = useUrlHashReassert();

  useEffect(() => {
    if (keyFromUrl) {
      setItemState({ activeExampleKey: keyFromUrl });
    }
  }, [keyFromUrl, reassert, setItemState]);
}
