import { useContext } from 'react';
import { useAtomValue } from 'jotai';

import { untaggedItemPathsAtom } from '../jotai/routes.js';
import { ItemIdContext } from './useDeepLinkSection.js';

export type HeadingTag = 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';

/** The element for a heading of the current item at outline `level` (1–6): one level higher
 *  when no tag or group heading sits above the item, so the outline skips no level. */
export function useHeadingTag(level: number): HeadingTag {
  const itemId = useContext(ItemIdContext);
  const untaggedItemPaths = useAtomValue(untaggedItemPathsAtom);
  const shift = itemId !== undefined && untaggedItemPaths.has(itemId) ? 1 : 0;
  return `h${level - shift}` as HeadingTag;
}
