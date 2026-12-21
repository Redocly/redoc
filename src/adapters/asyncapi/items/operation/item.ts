import type { ApiItem } from '../../../../types/store.js';
import type {
  AsyncApiDefinition,
  AsyncApiOperation,
  ProtocolVariant,
} from '../../../../types/asyncapi.js';
import type { ApiDocsOptions } from '../../../../types/options.js';

import { asString } from '../../../../utils/string.js';
import { normalizeBadges } from '../../../../utils/normalize-badges.js';
import { itemLabelsByProtocol } from '../../utils/get-protocol-labels.js';
import { readRbacScope, rbacProp } from '../../../rbac.js';
import { operationLink } from '../../routes.js';
import { buildOperationContent } from './content.js';

export function buildOperationItem({
  operationId,
  routeId = operationId,
  operation,
  channelLink,
  channelBindings,
  document,
  options,
  protocol,
  groupHeaderLabel,
  processContent = true,
  showDivider,
}: {
  operationId: string;
  routeId?: string;
  operation: AsyncApiOperation;
  channelLink: string;
  channelBindings?: Record<string, unknown>;
  document: AsyncApiDefinition;
  options: ApiDocsOptions;
  protocol?: ProtocolVariant | null;
  groupHeaderLabel?: string;
  processContent?: boolean;
  showDivider?: boolean;
}): ApiItem {
  const labels = itemLabelsByProtocol(protocol ?? null, channelBindings);
  const link = operationLink(channelLink, routeId);
  const label = asString(operation.title) ?? asString(operation.summary) ?? operationId;

  return {
    label,
    type: 'link',
    link,
    routeSlug: link,
    httpVerb: labels[operation.action] || '',
    badges: normalizeBadges(operation?.['x-badges']) ?? [],
    ...rbacProp(readRbacScope(operation)),
    content: processContent
      ? buildOperationContent({
          operationId,
          operation,
          document,
          pageSlug: link,
          channelLink,
          options,
          protocol,
          groupHeaderLabel,
          showDivider,
        })
      : null,
  };
}
