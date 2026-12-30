import { useCallback, useContext, useMemo } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';

import type {
  CallbackPayloadPanelItem,
  CodeSamplePanelItem,
  MediaTypeContent,
} from '../types/content.js';
import type { FormFieldEncoding } from '../utils/form-urlencoded.js';
import type { VariantSection } from '../jotai/itemStore.js';

import { buildVariantStoreId, itemStoreAtom, itemStoreFieldAtom } from '../jotai/itemStore.js';
import { contentTypeRanges, ITEM_PART_KEY, prefixPartKey } from '../utils/form-part-schema.js';
import { DeepLinkSectionContext, ItemIdContext } from './useDeepLinkSection.js';

type PartEncodings = Pick<FormFieldEncoding, 'encoding' | 'prefixEncoding' | 'itemEncoding'>;

function usePickedPartContentTypes(scope: VariantSection) {
  const itemId = useContext(ItemIdContext) ?? '';
  const storeId = buildVariantStoreId(itemId, scope);
  const picked = useAtomValue(itemStoreFieldAtom({ itemId: storeId, key: 'partContentTypes' }));
  return { storeId, picked };
}

/**
 * The one of `contentTypes` that the samples use for the body part at `partPath`, and its
 * setter. The pick belongs to the request or response body of the surrounding section.
 */
export function usePartContentType(
  partPath: string,
  contentTypes: string[],
): [string, (contentType: string) => void] {
  const section = useContext(DeepLinkSectionContext);
  const { storeId, picked } = usePickedPartContentTypes({
    t: section?.t === 'response' ? 'response' : 'request',
    c: section?.c,
    cb: section?.cb,
  });
  const setItemState = useSetAtom(itemStoreAtom(storeId));
  const select = useCallback(
    (contentType: string) =>
      setItemState(({ partContentTypes }) => ({
        partContentTypes: { ...partContentTypes, [partPath]: contentType },
      })),
    [setItemState, partPath],
  );
  return [contentTypes.includes(picked[partPath]) ? picked[partPath] : contentTypes[0], select];
}

/** `node` with each picked part content type of its request body in place of the declared list. */
export function usePanelWithPartContentTypes<
  T extends CodeSamplePanelItem | CallbackPayloadPanelItem,
>(node: T): T {
  const callbackName = 'callbackName' in node ? node.callbackName : undefined;
  const { picked } = usePickedPartContentTypes({ t: 'request', cb: callbackName });

  return useMemo(() => {
    if (Object.keys(picked).length === 0) {
      return node;
    }
    return {
      ...node,
      mediaTypeSchemas: withPickedTypes(node.mediaTypeSchemas, picked),
      ...('source' in node && {
        source: { ...node.source, requestBody: withPickedTypes(node.source.requestBody, picked) },
      }),
    };
  }, [node, picked]);
}

/** The bodies of the response `code` with each picked part content type in place of the declared list. */
export function useResponseWithPartContentTypes(
  bodies: Record<string, MediaTypeContent> | undefined,
  code: string | undefined,
): Record<string, MediaTypeContent> | undefined {
  const { picked } = usePickedPartContentTypes({ t: 'response', c: code });
  return useMemo(
    () => (Object.keys(picked).length === 0 ? bodies : withPickedTypes(bodies, picked)),
    [bodies, picked],
  );
}

function withPickedTypes(
  bodies: Record<string, MediaTypeContent> | undefined,
  picked: Record<string, string>,
): Record<string, MediaTypeContent> | undefined {
  return (
    bodies &&
    Object.fromEntries(
      Object.entries(bodies).map(([mediaType, body]) => [
        mediaType,
        { ...body, ...withPickedParts(body, picked, '') },
      ]),
    )
  );
}

function withPickedParts(
  parts: PartEncodings,
  picked: Record<string, string>,
  partPath: string,
): PartEncodings {
  const { encoding, prefixEncoding, itemEncoding } = parts;
  return {
    ...(encoding && {
      encoding: Object.fromEntries(
        Object.entries(encoding).map(([field, part]) => [
          field,
          withPickedPart(part, picked, partPath + field),
        ]),
      ),
    }),
    ...(prefixEncoding && {
      prefixEncoding: prefixEncoding.map((part, index) =>
        withPickedPart(part, picked, partPath + prefixPartKey(index)),
      ),
    }),
    ...(itemEncoding && {
      itemEncoding: withPickedPart(itemEncoding, picked, partPath + ITEM_PART_KEY),
    }),
  };
}

function withPickedPart(
  part: FormFieldEncoding,
  picked: Record<string, string>,
  partPath: string,
): FormFieldEncoding {
  const type = picked[partPath];
  return {
    ...part,
    ...(type &&
      contentTypeRanges(part.contentType).concrete.includes(type) && { contentType: type }),
    ...withPickedParts(part, picked, `${partPath}/`),
  };
}
