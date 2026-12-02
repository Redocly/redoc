import type { ApiItem } from '../../types/store.js';

import { contentNodeVariant, contentType, nodeTypes } from '../../types/common.js';

/** A minimal channel item whose route path is `itemId` and whose messages section lists `messageNames`. */
export function channelItem(itemId: string, messageNames: string[]): ApiItem {
  return {
    type: 'link',
    label: itemId,
    link: itemId,
    routeSlug: itemId,
    content: {
      contentType: contentType.ITEM,
      children: [
        {
          nodeType: nodeTypes.CONTAINER,
          children: [
            {
              nodeType: nodeTypes.ITEM,
              variant: contentNodeVariant.MESSAGES,
              messages: messageNames.map((name) => ({ name })),
            },
          ],
        },
      ],
    },
  };
}
