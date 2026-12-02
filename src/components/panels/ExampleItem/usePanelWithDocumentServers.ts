import { useMemo } from 'react';
import { useAtomValue } from 'jotai';

import type { CodeSamplePanelItem } from '../../../types/content.js';

import { storeAtom } from '../../../jotai/store.js';

/**
 * `node` with the document servers of the store as its `servers` when it has none of its own and is
 * not a webhook; `node` itself otherwise.
 */
export function usePanelWithDocumentServers(node: CodeSamplePanelItem): CodeSamplePanelItem {
  const documentServers = useAtomValue(storeAtom).servers;
  return useMemo(
    () =>
      node.servers || node.isWebhook || !documentServers?.length
        ? node
        : { ...node, servers: documentServers },
    [node, documentServers],
  );
}
