import { atom } from 'jotai';

import type { ApiItem } from '../types/store.js';
import type { ContentNode } from '../types/content.js';

import { contentNodeVariant, nodeTypes } from '../types/common.js';
import { routePathOf } from '../utils/routing.js';
import { globalItemsAtom } from './store.js';

function findMessageKeys(nodes: ContentNode[]): readonly string[] | undefined {
  for (const node of nodes) {
    if (
      node.nodeType === nodeTypes.ITEM &&
      node.variant === contentNodeVariant.MESSAGES &&
      node.messages
    ) {
      return node.messages.map((message) => message.name);
    }
    if ('children' in node && Array.isArray(node.children)) {
      const found = findMessageKeys(node.children);
      if (found) return found;
    }
  }
  return undefined;
}

function indexMessageKeys(items: ApiItem[], index: Map<string, readonly string[]>): void {
  for (const item of items) {
    const keys = item.content && findMessageKeys(item.content.children);
    const path = keys && routePathOf(item);
    if (keys && path && !index.has(path)) index.set(path, keys);
    if ('items' in item && Array.isArray(item.items)) {
      indexMessageKeys(item.items as ApiItem[], index);
    }
  }
}

/** Route path of each channel item → the names of the messages it lists, in order, as left after access pruning. Items without a messages node are absent. */
export const channelMessageKeysAtom = atom<ReadonlyMap<string, readonly string[]>>((get) => {
  const index = new Map<string, readonly string[]>();
  indexMessageKeys(get(globalItemsAtom), index);
  return index;
});
