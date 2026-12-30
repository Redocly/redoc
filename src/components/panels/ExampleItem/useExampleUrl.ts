import { useCallback, useEffect, useRef } from 'react';
import { useAtomValue } from 'jotai';

import type { MediaTypeContent } from '../../../types/content.js';

import { exampleStoreAtom } from '../../../jotai/examples.js';
import { routerRootHrefAtom } from '../../../hooks/useRouterRootHref.js';
import { useDeepLinkUrl } from '../../../hooks/useDeepLinkSection.js';
import { findExampleIdByKey } from '../../../services/code-samples/example-key.js';
import { extractDeepLinkParamFromHash } from '../../../utils/deep-link.js';
import { replaceUrlSilently } from '../../../utils/url-channel.js';

type ExampleUrlContext = {
  /** Deep-link suffix of the section the examples belong to; `undefined` leaves the URL alone. */
  sectionSuffix: string | undefined;
  exampleIds: string[] | undefined;
  /** The example on screen. */
  shownExampleId: string | undefined;
  mediaTypeSchemas: Record<string, MediaTypeContent> | undefined;
  activeMediaType: string | undefined;
};

/** Returns a function that puts the deep link of an example in the address bar, without a history
 *  entry or a scroll. An example that a link cannot name gets the link of its section. While the
 *  address bar holds the link of the example on screen, it follows that example. */
export function useExampleUrl({
  sectionSuffix,
  exampleIds,
  shownExampleId,
  mediaTypeSchemas,
  activeMediaType,
}: ExampleUrlContext): (exampleId: string | undefined) => void {
  const exampleStore = useAtomValue(exampleStoreAtom);
  const routerRootHref = useAtomValue(routerRootHrefAtom);
  const sectionUrl = useDeepLinkUrl(sectionSuffix ?? '');

  const linkOf = useCallback(
    (exampleId: string | undefined): string => {
      if (!sectionSuffix || !sectionUrl) return '';
      const resolve = (id: string) => exampleStore[id];
      const key = exampleId && resolve(exampleId)?.key;
      const keys = (exampleIds ?? []).flatMap((id) => resolve(id)?.key ?? []);
      let params = '';
      if (key && isLinkableKey(key, keys)) {
        const others = Object.entries(mediaTypeSchemas ?? {}).filter(
          ([mediaType]) => mediaType !== activeMediaType,
        );
        const isShared = others.some(([, content]) =>
          findExampleIdByKey(content.exampleIds, key, resolve),
        );
        const mediaTypeParam = others.length && !isShared ? `&ct=${activeMediaType}` : '';
        params = `${mediaTypeParam}&ex=${key}`.toLowerCase();
      }
      return routerRootHref + sectionUrl + params;
    },
    [
      sectionSuffix,
      sectionUrl,
      exampleIds,
      exampleStore,
      mediaTypeSchemas,
      activeMediaType,
      routerRootHref,
    ],
  );

  const shownLink = linkOf(shownExampleId);
  const previousLink = useRef(shownLink);
  useEffect(() => {
    if (shownLink && isCurrentUrl(previousLink.current)) replaceUrlSilently(shownLink);
    previousLink.current = shownLink;
  }, [shownLink]);

  return useCallback(
    (exampleId) => {
      const link = linkOf(exampleId);
      if (link) replaceUrlSilently(link);
    },
    [linkOf],
  );
}

function isCurrentUrl(link: string): boolean {
  return link !== '' && new URL(link, window.location.href).href === window.location.href;
}

/** Whether a link with `key` selects that example: the hash is lowercased and cut at `/` and `&`. */
function isLinkableKey(key: string, keys: string[]): boolean {
  const linked = extractDeepLinkParamFromHash(`#ex=${key}`, 'ex');
  return keys.find((candidate) => candidate.toLowerCase() === linked) === key;
}
