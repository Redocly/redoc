import { useCallback, useContext, useMemo, useState } from 'react';
import { atom, useAtom, useAtomValue, useSetAtom } from 'jotai';

import type {
  CallbackPayloadPanelItem,
  CodeSamplePanelItem,
  MediaTypeContent,
  PayloadExamplesPanelItem,
  ResponseCodeEntry,
  ResponseExamplesPanelItem,
} from '../../../types/content.js';
import type { ExampleEntry } from '../../../types/store.js';
import type { VariantSection } from '../../../jotai/itemStore.js';

import { panelKind } from '../../../types/common.js';
import { findExampleIdByKey } from '../../../services/code-samples/example-key.js';
import {
  type SchemaVariantAxis,
  findSchemaVariantLeaves,
  resolveActiveVariantLeafIndex,
  declaresVariantAxis,
  samplesVariantThroughHost,
  withVariantPicks,
} from '../../../services/code-samples/discriminator.js';

import { schemaStoreAtom } from '../../../jotai/schema.js';
import { exampleStoreAtom } from '../../../jotai/examples.js';
import { useResponseWithPartContentTypes } from '../../../hooks/usePartContentTypes.js';
import {
  activeDiscriminatorSelectAtom,
  activeOneOfSelectAtom,
  buildVariantStoreId,
  itemStoreAtom,
  itemStoreFieldAtom,
} from '../../../jotai/itemStore.js';
import { ItemIdContext } from '../../../hooks/useDeepLinkSection.js';
import {
  useActiveResponseCode,
  useExampleEntries,
  useExampleKeyFromHash,
  usePanelMessageKey,
  useResolvedExamples,
} from '../../ItemContent/hooks.js';
import { activeMediaTypeAtom } from '../../../jotai/app.js';
import { buildOpenApiSectionSuffix } from '../../../utils/deep-link.js';
import { isSequentialMediaType } from '../../../utils/media-type.js';
import { useExampleUrl } from './useExampleUrl.js';

const NO_KEYS: readonly string[] = [];

export type SchemaVariantSelection = {
  options: { key: string; label: string }[];
  activeIdx: number;
  onSelect: (idx: number) => void;
  kind: SchemaVariantAxis['kind'];
  optionMeta: Array<{ isDefaultMapping?: boolean; isDeprecated?: boolean }>;
};

export type ExamplePanelNode =
  | PayloadExamplesPanelItem
  | CodeSamplePanelItem
  | CallbackPayloadPanelItem
  | ResponseExamplesPanelItem;

export type ExamplePanel = {
  mediaTypes: string[];
  activeMediaType: string | undefined;
  selectMediaType: (mediaType: string) => void;
  /** Content of the active media type; undefined when the node lists none. */
  content: MediaTypeContent | undefined;
  schemaId: string | undefined;
  /** Ids present in the example store, in spec order. */
  exampleIds: string[] | undefined;
  /** The schema the generated sample is built from. */
  samplingSchemaId: string | undefined;
  /** Undefined when the content has explicit examples or its schema has no variants. */
  variantSelection: SchemaVariantSelection | undefined;
  /** One per example id, or the single generated sample. */
  samples: unknown[];
  selectedIdx: number;
  selectExample: (idx: number) => void;
  selectedExample: ExampleEntry | undefined;
  payload: unknown;
  /** The response code shown by a response panel; undefined for other panels. */
  responseCode: string | undefined;
  isMessageWithoutPayload: boolean;
};

type ContentSource = {
  mediaTypeSchemas?: Record<string, MediaTypeContent>;
  mediaTypes?: string[];
  schemaId?: string;
  exampleIds?: string[];
};

// The response code (and media type) whose examples contain `key`.
function findKeyedExample(
  responseCodes: ResponseCodeEntry[] | undefined,
  key: string | undefined,
  exampleStore: Record<string, ExampleEntry>,
): { code: string; mediaType?: string } | undefined {
  if (key === undefined || !responseCodes?.length) return undefined;
  const resolve = (id: string): ExampleEntry | undefined => exampleStore[id];
  for (const entry of responseCodes) {
    for (const [mediaType, content] of Object.entries(entry.mediaTypeContent ?? {})) {
      if (findExampleIdByKey(content.exampleIds, key, resolve)) {
        return { code: entry.code, mediaType };
      }
    }
    if (findExampleIdByKey(entry.exampleIds, key, resolve)) {
      return { code: entry.code };
    }
  }
  return undefined;
}

function variantSectionOf(
  node: ExamplePanelNode,
  responseCode: string | undefined,
  schemaId: string | undefined,
): VariantSection | undefined {
  switch (node.kind) {
    case panelKind.RESPONSE:
      return { t: 'response', c: responseCode, schemaId };
    case panelKind.CODE_SAMPLE:
      return { t: 'request', schemaId };
    case panelKind.CALLBACK_PAYLOAD:
      return { t: 'request', cb: node.callbackName, schemaId };
    default:
      return undefined;
  }
}

function exampleSectionSuffix(
  node: ExamplePanelNode,
  responseCode: string | undefined,
): string | undefined {
  if (node.kind === panelKind.CODE_SAMPLE) return buildOpenApiSectionSuffix('request', 'body');
  if (node.kind === panelKind.RESPONSE && responseCode) {
    return buildOpenApiSectionSuffix('response', undefined, responseCode);
  }
  return undefined;
}

const NO_SHARED_KEY_ATOM = atom('');

function sampleContextOf(node: ExamplePanelNode): 'request' | 'response' | undefined {
  switch (node.kind) {
    case panelKind.RESPONSE:
      return node.isEvent ? 'request' : 'response';
    case panelKind.CODE_SAMPLE:
      return node.isWebhook ? 'response' : 'request';
    case panelKind.CALLBACK_PAYLOAD:
      return 'response';
    default:
      return undefined;
  }
}

/**
 * Media type, content, sampling and example selection of one example panel.
 * Request code samples and responses share the item's `activeExampleKey`;
 * payload and callback panels keep their pick to themselves.
 */
export function useExamplePanel(node: ExamplePanelNode): ExamplePanel {
  const itemId = useContext(ItemIdContext) ?? '';
  const exampleStore = useAtomValue(exampleStoreAtom);
  const sharesSelection = node.kind === panelKind.RESPONSE || node.kind === panelKind.CODE_SAMPLE;

  const responseCodes = node.kind === panelKind.RESPONSE ? node.responseCodes : undefined;
  let authoredExampleKey: string | undefined = undefined;
  const codes = useMemo(() => responseCodes?.map((r) => r.code) ?? NO_KEYS, [responseCodes]);
  const keyedExample = useMemo(
    () => findKeyedExample(responseCodes, authoredExampleKey, exampleStore),
    [responseCodes, authoredExampleKey, exampleStore],
  );
  const responseCode = useActiveResponseCode(itemId, codes, keyedExample?.code);
  // Node-level content is only meaningful on a codeless panel; never let it leak
  // into a response code that defines no content.
  const activeResponse = responseCodes?.length
    ? (responseCodes.find((r) => r.code === responseCode) ?? responseCodes[0])
    : undefined;
  const responseBodies = useResponseWithPartContentTypes(
    activeResponse?.mediaTypeContent,
    activeResponse?.code,
  );
  const source: ContentSource = activeResponse
    ? {
        mediaTypeSchemas: responseBodies,
        mediaTypes: activeResponse.mediaTypes,
        schemaId: activeResponse.schemaId,
        exampleIds: activeResponse.exampleIds,
      }
    : node;

  const messagesByKey = 'messagesByKey' in node ? node.messagesByKey : undefined;
  const panelMessageKeys = useMemo(
    () => (messagesByKey ? Object.keys(messagesByKey) : NO_KEYS),
    [messagesByKey],
  );
  const activeMessageKey = usePanelMessageKey(itemId, panelMessageKeys);
  const resolvedMessageKey = messagesByKey ? activeMessageKey : undefined;
  const message =
    messagesByKey && resolvedMessageKey ? messagesByKey[resolvedMessageKey] : undefined;

  // Filtered serializations only (SSR pruned restricted keys from mediaTypeSchemas).
  const mediaTypes = source.mediaTypeSchemas
    ? Object.keys(source.mediaTypeSchemas)
    : (source.mediaTypes ?? []);
  const [globalMediaType, setGlobalMediaType] = useAtom(activeMediaTypeAtom);
  const [userPickedMediaType, setUserPickedMediaType] = useState(false);
  const keyedMediaType =
    keyedExample?.code === responseCode &&
    keyedExample?.mediaType &&
    mediaTypes.includes(keyedExample.mediaType)
      ? keyedExample.mediaType
      : undefined;
  // An authored example key beats the persisted global media type until the
  // user switches media type in this panel.
  const activeMediaType =
    !userPickedMediaType && keyedMediaType
      ? keyedMediaType
      : globalMediaType && mediaTypes.includes(globalMediaType)
        ? globalMediaType
        : (keyedMediaType ?? mediaTypes[0]);
  const selectMediaType = useCallback(
    (mediaType: string) => {
      setUserPickedMediaType(true);
      setGlobalMediaType(mediaType);
    },
    [setGlobalMediaType],
  );

  const content = source.mediaTypeSchemas?.[activeMediaType ?? ''];
  const schemaId = content?.schemaId ?? (message ? message.schemaId : source.schemaId);
  const rawExampleIds = content?.exampleIds ?? (message ? message.exampleIds : source.exampleIds);
  const exampleIds = useMemo(
    () => rawExampleIds?.filter((id) => exampleStore[id] !== undefined),
    [rawExampleIds, exampleStore],
  );

  const section = variantSectionOf(node, responseCode, schemaId);
  const variantSelection = useSchemaVariantSelection(
    exampleIds?.length ? undefined : schemaId,
    section,
  );
  const samplingSchemaId = useBodySamplingSchemaId(schemaId, activeMediaType, section);
  const samples = useResolvedExamples(
    samplingSchemaId,
    exampleIds,
    sampleContextOf(node),
    activeMediaType,
    section,
    content?.prefixEncoding,
    content?.itemEncoding,
    content?.isItemSchema,
  );
  const entries = useExampleEntries(exampleIds);

  const setItemState = useSetAtom(itemStoreAtom(itemId));
  const sharedKey = useAtomValue(
    sharesSelection ? itemStoreFieldAtom({ itemId, key: 'activeExampleKey' }) : NO_SHARED_KEY_ATOM,
  );
  useExampleKeyFromHash(itemId, sharesSelection ? exampleIds : undefined);
  const indexOfKey = (key: string | undefined): number => {
    const id = findExampleIdByKey(exampleIds, key, (exampleId) => exampleStore[exampleId]);
    return id ? (exampleIds?.indexOf(id) ?? -1) : -1;
  };
  const sharedIdx = sharesSelection ? indexOfKey(sharedKey || undefined) : -1;
  const authoredIdx = indexOfKey(authoredExampleKey);
  // The shared key (a selection made anywhere in the operation) wins; then this
  // panel's own explicit pick, remembered per content; then the authored key.
  // A key this panel doesn't have leaves the selection alone.
  const contentKey = `${responseCode}|${activeMediaType}|${exampleIds?.join(',')}`;
  const [selections, setSelections] = useState<Record<string, { idx: number; picked: boolean }>>(
    {},
  );
  const own = selections[contentKey];
  const selectedIdx =
    sharedIdx >= 0
      ? sharedIdx
      : own?.picked
        ? own.idx
        : authoredIdx >= 0
          ? authoredIdx
          : (own?.idx ?? 0);
  if ((own?.idx ?? 0) !== selectedIdx) {
    const picked = own?.picked ?? false;
    setSelections((prev) => ({ ...prev, [contentKey]: { idx: selectedIdx, picked } }));
  }

  const showExampleInUrl = useExampleUrl({
    sectionSuffix: exampleSectionSuffix(node, responseCode),
    exampleIds,
    shownExampleId: exampleIds?.[selectedIdx],
    mediaTypeSchemas: source.mediaTypeSchemas,
    activeMediaType,
  });

  const selectExample = useCallback(
    (idx: number) => {
      setSelections((prev) => ({ ...prev, [contentKey]: { idx, picked: true } }));
      if (!sharesSelection) return;
      const id = exampleIds?.[idx];
      // A keyless (generated) example clears the shared key — there is nothing
      // another panel could match it by.
      setItemState({ activeExampleKey: (id && exampleStore[id]?.key) ?? '' });
      showExampleInUrl(id);
    },
    [contentKey, sharesSelection, exampleIds, exampleStore, setItemState, showExampleInUrl],
  );

  return {
    mediaTypes,
    activeMediaType,
    selectMediaType,
    content,
    schemaId,
    exampleIds,
    samplingSchemaId,
    variantSelection,
    samples,
    selectedIdx,
    selectExample,
    selectedExample: entries[selectedIdx],
    payload: samples[selectedIdx] ?? samples[0],
    responseCode,
    isMessageWithoutPayload: !!message && !schemaId && !exampleIds?.length,
  };
}

export function useActiveVariantSchemaId(
  schemaId?: string,
  section?: VariantSection,
): string | undefined {
  const store = useAtomValue(schemaStoreAtom);
  const variantStoreId = buildVariantStoreId(useContext(ItemIdContext) ?? '', section);
  const discState = useAtomValue(
    useMemo(() => activeDiscriminatorSelectAtom(variantStoreId), [variantStoreId]),
  );
  const oneOfState = useAtomValue(
    useMemo(() => activeOneOfSelectAtom(variantStoreId), [variantStoreId]),
  );
  const leaves = useMemo(
    () => (schemaId ? findSchemaVariantLeaves(schemaId, store) : undefined),
    [schemaId, store],
  );

  const active = leaves?.[resolveActiveVariantLeafIndex(leaves, discState, oneOfState)];
  if (!active || !schemaId || !store[active.schemaId]) return schemaId;
  // The sampler store rewrites the host to the selected variant; the variant id alone loses the host keywords.
  const hostData = store[schemaId]?.data;
  const throughHost =
    active.picks.length > 1
      ? declaresVariantAxis(hostData)
      : samplesVariantThroughHost(hostData, store[active.schemaId].data);
  return throughHost ? schemaId : active.schemaId;
}

// Streaming media types fan a oneOf/anyOf body out into one chunk per variant; the body
// schema id is preserved so the streaming sampler can iterate all variants.
export function useBodySamplingSchemaId(
  schemaId: string | undefined,
  mediaType: string | undefined,
  section?: VariantSection,
): string | undefined {
  const isStreaming = isSequentialMediaType(mediaType);
  // Passing undefined short-circuits the variant resolution inside the hook; we still subscribe
  // to the underlying atoms (required by Rules of Hooks), but skip the schema-graph walk.
  const activeVariantSchemaId = useActiveVariantSchemaId(
    isStreaming ? undefined : schemaId,
    section,
  );
  return isStreaming ? schemaId : activeVariantSchemaId;
}

export function useSchemaVariantSelection(
  schemaId?: string,
  section?: VariantSection,
): SchemaVariantSelection | undefined {
  const store = useAtomValue(schemaStoreAtom);
  const itemId = useContext(ItemIdContext);
  const variantStoreId = buildVariantStoreId(itemId ?? '', section);
  const discState = useAtomValue(
    useMemo(() => activeDiscriminatorSelectAtom(variantStoreId), [variantStoreId]),
  );
  const oneOfState = useAtomValue(
    useMemo(() => activeOneOfSelectAtom(variantStoreId), [variantStoreId]),
  );
  const setItemState = useSetAtom(itemStoreAtom(variantStoreId));

  const leaves = useMemo(() => {
    if (!schemaId) return undefined;
    const resolved = findSchemaVariantLeaves(schemaId, store, { includeNested: true });
    if (!resolved || resolved.length < 2) return undefined;
    return resolved;
  }, [schemaId, store]);

  const onSelect = useCallback(
    (idx: number) => {
      const leaf = leaves?.[idx];
      if (!leaf || !itemId) return;
      setItemState((prev) => withVariantPicks(prev, leaf.picks));
    },
    [leaves, itemId, setItemState],
  );

  if (!leaves) return undefined;
  return {
    options: leaves.map((leaf) => ({ key: leaf.key, label: leaf.label })),
    activeIdx: resolveActiveVariantLeafIndex(leaves, discState, oneOfState),
    onSelect,
    kind: leaves[0].picks[0].axis.kind,
    optionMeta: leaves.map((leaf) => ({
      isDefaultMapping: leaf.isDefaultMapping,
      isDeprecated: leaf.isDeprecated,
    })),
  };
}
