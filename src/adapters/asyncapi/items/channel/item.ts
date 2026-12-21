import type { ApiItem } from '../../../../types/store.js';
import type { AsyncApiChannel } from '../../../../types/asyncapi.js';

import {
  componentLabelsByProtocol,
  itemLabelsByProtocol,
} from '../../utils/get-protocol-labels.js';
import { buildChannelContent } from './content.js';
import { buildOperationItem } from '../operation/item.js';
import { asyncApiContext } from '../../buildContext.js';
import { channelLink } from '../../routes.js';
import { readRbacScope, rbacProp } from '../../../rbac.js';
import { getChannelLabel } from '../../utils/get-channel-label.js';
import { normalizeBadges } from '../../../../utils/normalize-badges.js';

function resolveChannelLabelAndSeo(
  channel: AsyncApiChannel,
  channelId: string,
): {
  label: string;
} {
  const label = getChannelLabel(channel, channelId);
  return {
    label,
  };
}

function buildSortedOperationsWithGroupHeaders(
  operationIds: string[],
  operations: Record<string, { action?: string }>,
  groupLabels: { send: string; receive: string },
): Array<{ operationId: string; groupHeaderLabel?: string }> {
  const sendIds = operationIds.filter((id) => operations[id]?.action === 'send');
  const receiveIds = operationIds.filter((id) => operations[id]?.action === 'receive');
  const ordered = [...sendIds, ...receiveIds];

  return ordered.map((operationId) => {
    if (sendIds[0] === operationId) {
      return { operationId, groupHeaderLabel: groupLabels.send };
    }
    if (receiveIds[0] === operationId) {
      return { operationId, groupHeaderLabel: groupLabels.receive };
    }
    return { operationId };
  });
}

export function buildChannelItem({
  channelId,
  channel,
  operationIds,
  tagName,
}: {
  channelId: string;
  channel: AsyncApiChannel;
  operationIds: string[];
  tagName?: string;
}): ApiItem {
  const {
    document,
    basePath,
    options,
    protocol,
    processContent,
    tagSlugger,
    channelRouteIds,
    operationRouteIds,
  } = asyncApiContext.get();
  const operations = document.operations || {};
  const channelHasOperations = operationIds.length > 0;
  const labels = itemLabelsByProtocol(protocol ?? null, channel.bindings);
  const componentLabels = componentLabelsByProtocol({
    protocol: protocol ?? null,
    channelBindings: channel.bindings,
  });
  const link = channelLink({
    basePath,
    tagSlug: tagName ? tagSlugger(tagName) : undefined,
    protocolSlug: `${labels.channel}s`,
    channelId: channelRouteIds(channelId),
  });
  const sortedOperations = buildSortedOperationsWithGroupHeaders(operationIds, operations, {
    send: componentLabels.sendLabel,
    receive: componentLabels.receiveLabel,
  });
  const { label } = resolveChannelLabelAndSeo(channel, channelId);

  return {
    label,
    type: 'group',
    link,
    routeSlug: link,
    badges: normalizeBadges(channel?.['x-badges']) ?? [],
    httpVerb: labels.channel,
    content: processContent
      ? buildChannelContent(channelId, channel, document, options, protocol)
      : null,
    ...rbacProp(readRbacScope(channel)),
    ...(channelHasOperations
      ? {
          items: sortedOperations.map(({ operationId, groupHeaderLabel }, index) =>
            buildOperationItem({
              operationId,
              routeId: operationRouteIds(operationId),
              operation: operations[operationId],
              channelLink: link,
              channelBindings: channel.bindings,
              document,
              options,
              protocol,
              groupHeaderLabel,
              processContent,
              showDivider: index !== sortedOperations.length - 1,
            }),
          ),
        }
      : {}),
  };
}
