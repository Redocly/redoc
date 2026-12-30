import { useMemo } from 'react';
import { styled } from 'styled-components';

import type { ReactElement } from 'react';
import type { ServerData } from '../../../types/common.js';
import type { ItemContentNode } from '../../../types/content.js';
import type { DeepLinkSectionValue } from '../../../hooks/useDeepLinkSection.js';

import { Title } from '../../common/PanelItem.js';
import { ServerDescriptionTooltip } from '../../panels/ServerItem/ServerDescriptionTooltip.js';
import { SchemaView } from '../../Schema/SchemaView.js';
import {
  CircleIconSpan,
  NestedWrapper,
  PropertyName,
  ShowProperty,
  StyledNested,
} from '../../Schema/styled.js';
import { cycleColorsByLevel } from '../../Schema/utils.js';
import { buildSchemaFieldSuffix } from '../../Schema/hooks/useSchemaFieldDeepLink.js';
import { DeepLinkSectionContext } from '../../../hooks/useDeepLinkSection.js';
import { useCollapsibleState } from '../../../hooks/useExpandableSection.js';
import { useUrlHash } from '../../../hooks/useUrlHash.js';
import { tryDecodeURIComponent } from '../../../utils/string.js';
import { useHeadingTag } from '../../../hooks/useHeadingTag.js';
import { useSpecTranslate } from '../../../hooks/useTranslate.js';
import { resolveServerUrl } from '../../../services/code-samples/normalize-servers.js';

const NESTED_LEVEL = 1;

export function ServersSection({ node }: { node: ItemContentNode }): ReactElement {
  return (
    <List data-component-name="ItemContent/sections/ServersSection">
      {node.servers?.map((server, index) => (
        <ServerRow key={server.url} server={server} index={index} />
      ))}
    </List>
  );
}

function ServerRow({ server, index }: { server: ServerData; index: number }): ReactElement {
  const translate = useSpecTranslate();
  const headingTag = useHeadingTag(6);
  const section = useMemo<DeepLinkSectionValue>(
    () => ({ t: 'request', in: `servers/${index}` }),
    [index],
  );
  const sectionKey = buildSchemaFieldSuffix(section, '');
  const hash = useUrlHash();
  const isDeepLinkTarget =
    !!hash && tryDecodeURIComponent(hash.slice(1)).toLowerCase().includes(sectionKey);

  const name = server.name || server.description;
  const variableCount = Object.keys(server.variables ?? {}).length;
  const [expanded, setExpanded] = useCollapsibleState(
    variableCount > 0 ? sectionKey : undefined,
    false,
    isDeepLinkTarget,
  );
  const variablesSchema = useMemo(
    () => ({
      type: 'object',
      properties: Object.fromEntries(
        Object.entries(server.variables ?? {}).map(([variableName, variable]) => [
          variableName,
          { type: 'string', ...variable },
        ]),
      ),
    }),
    [server.variables],
  );

  const keyword = variableCount === 1 ? 'variable' : 'variables';
  const action = expanded ? translate('actions.hide', 'Hide') : translate('actions.show', 'Show');

  return (
    <Server>
      {name && (
        <NameRow>
          <ServerName as={headingTag}>{name}</ServerName>
          {server.name && server.description && (
            <ServerDescriptionTooltip description={server.description} />
          )}
        </NameRow>
      )}
      <ServerUrl translate="no" suppressHydrationWarning>
        {resolveServerUrl(server.url)}
      </ServerUrl>
      {variableCount > 0 && (
        <NestedWrapper>
          <ShowProperty
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            <CircleIconSpan
              aria-hidden="true"
              $color={expanded ? cycleColorsByLevel(NESTED_LEVEL) : undefined}
            >
              {expanded ? '−' : '+'}
            </CircleIconSpan>
            <span>{`${action} ${variableCount} ${translate(keyword, keyword)}`}</span>
          </ShowProperty>
          {expanded && (
            <StyledNested $level={NESTED_LEVEL}>
              <DeepLinkSectionContext.Provider value={section}>
                <SchemaView schema={variablesSchema} level={NESTED_LEVEL + 1} />
              </DeepLinkSectionContext.Provider>
            </StyledNested>
          )}
        </NestedWrapper>
      )}
    </Server>
  );
}

const List = styled.div`
  margin-top: var(--spacing-sm);
`;

const Server = styled.div`
  margin-bottom: var(--spacing-lg);

  &:last-child {
    margin-bottom: 0;
  }
`;

const NameRow = styled.div`
  display: flex;
  align-items: center;
  gap: var(--spacing-xxs);
  margin-bottom: var(--spacing-xxs);
`;

const ServerUrl = styled(Title)`
  overflow-wrap: anywhere;
`;

const ServerName = styled(PropertyName).attrs({ translate: 'yes' })`
  margin: 0;
`;
