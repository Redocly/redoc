import {
  useCallback,
  useEffect,
  useMemo,
  type ReactElement,
  type ReactNode,
  type MouseEvent,
} from 'react';
import { useAtom, useAtomValue } from 'jotai';
import { styled } from 'styled-components';

import { getOperationColor } from '@redocly/theme/core/utils/get-operation-color';
import { breakpoints } from '@redocly/theme/core/utils/media-css';
import { nameServerEnvironments } from '@redocly/theme/core/utils/name-server-environments';
import { Dropdown } from '@redocly/theme/components/Dropdown/Dropdown';
import { DropdownMenu } from '@redocly/theme/components/Dropdown/DropdownMenu';
import { DropdownMenuItem } from '@redocly/theme/components/Dropdown/DropdownMenuItem';
import { CopyButton } from '@redocly/theme/components/Buttons/CopyButton';

import { environmentAtom, savedEnvironmentNameAtom } from '../../../jotai/app.js';
import { useDisplayedEnvironment, useIsHydrating } from '../../../hooks/useDisplayedEnvironment.js';
import { resolveServerUrl } from '../../../services/code-samples/normalize-servers.js';
import { replaceServerVariables } from '../../../services/code-samples/server-variables.js';
import { useOperationEvents, type EventOperation } from '../../../events/useOperationEvents.js';
import { Header, PanelItem } from '../../common/PanelItem.js';
import { panelDropdownMenuColors } from '../panel-dropdown-menu-colors.js';
import { HttpVerb, PathLabel, PathWrapper, StaticPathWrapper } from './styled.js';

type ServerVariables = Record<string, { default?: string }>;

export type ServerEntry = {
  url: string;
  name?: string;
  description?: string;
  variables?: ServerVariables;
};

type ServerDropdownProps = {
  servers: ServerEntry[];
  method: string;
  path: string;
  operation?: EventOperation;
  /** Replaces the method and path in the trigger; the menu still joins `path` to each server. */
  label?: ReactNode;
  /** The atom that keeps the selected environment; `environmentAtom` by default. */
  selection?: typeof environmentAtom;
};

type ResolvedServer = ServerEntry & {
  resolvedUrl: string;
  envUrl: string;
  envName: string;
};

function joinWithSeparator(base = '', path = '', sep = '/'): string {
  if (base.endsWith(sep) && base !== sep) base = base.slice(0, -sep.length);
  if (path.startsWith(sep)) path = path.slice(sep.length);
  if (!base || !path || base === sep) return base + path;
  return base + sep + path;
}

const ServerDropdownMenu = styled(DropdownMenu)`
  ${panelDropdownMenuColors}

  /* This list is not portalled, so --panel-samples-content-color of the card would reach it.
     The color-mix() is invalid, and the page colors stay, while that variable is not set. */
  :where(&) {
    --panel-samples-server-list-color: color-mix(
      in srgb,
      var(--panel-samples-content-color) 0%,
      var(--dropdown-menu-item-color)
    );
    --text-color-secondary: var(
      --panel-samples-server-list-color,
      var(--panel-samples-dropdown-menu-text-color, inherit)
    );
    --button-content-color: var(
      --panel-samples-server-list-color,
      var(--panel-samples-dropdown-menu-text-color, inherit)
    );
    --button-color: var(
      --panel-samples-server-list-color,
      var(--panel-samples-dropdown-menu-text-color, inherit)
    );
    --button-color-hover: var(
      --panel-samples-server-list-color,
      var(--panel-samples-dropdown-menu-text-color, inherit)
    );
    --button-color-active: var(
      --panel-samples-server-list-color,
      var(--panel-samples-dropdown-menu-text-color, inherit)
    );
  }
`;

const StyledDropdownMenuItem = styled(DropdownMenuItem)`
  padding: calc(var(--spacing-unit) * 1.5) var(--spacing-xs) calc(var(--spacing-unit) * 1.5)
    var(--spacing-lg);
  @media screen and (max-width: ${breakpoints.large}) {
    max-width: 280px;
  }
`;

const StyledCopyButton = styled(CopyButton)`
  :hover {
    background-color: var(--dropdown-menu-item-bg-color-hover);
  }
`;

export function ServerDropdown({
  servers,
  method,
  path,
  operation,
  label,
  selection = environmentAtom,
}: ServerDropdownProps): ReactElement {
  const [environment, setEnvironment] = useAtom(selection);
  const events = useOperationEvents(operation);
  const activeEnv = environment[0];
  const displayedServer = useDisplayedEnvironment(selection)[0].server;
  const isHydrating = useIsHydrating();
  const savedEnvName = useAtomValue(savedEnvironmentNameAtom);
  const isAdditionalOperation = ![
    'get',
    'post',
    'put',
    'delete',
    'patch',
    'head',
    'options',
    'trace',
    'query',
    'x-query',
  ].includes(method.toLowerCase());
  const httpColor = getOperationColor({
    httpVerb: method.toLowerCase(),
    isAdditionalOperation,
  });

  const resolvedServers = useMemo<ResolvedServer[]>(() => {
    const envServers = servers.map((s) => ({ ...s, url: resolveServerUrl(s.url) }));
    return nameServerEnvironments(envServers).map(({ environmentName, server }, index) =>
      Object.assign({}, servers[index], {
        resolvedUrl: replaceServerVariables(servers[index]),
        envUrl: server.url,
        envName: environmentName,
      }),
    );
  }, [servers]);

  const activeServerUrl = useMemo(() => {
    const match = resolvedServers.find(
      (s) =>
        s.url === displayedServer ||
        s.resolvedUrl === displayedServer ||
        s.envUrl === displayedServer,
    );
    if (match) return match.resolvedUrl;
    return resolvedServers[0]?.resolvedUrl ?? '';
  }, [displayedServer, resolvedServers]);

  useEffect(() => {
    if (!activeEnv.server && resolvedServers.length > 0) {
      const saved = savedEnvName
        ? resolvedServers.find((s) => s.envName === savedEnvName)
        : undefined;
      const target = saved ?? resolvedServers[0];
      setEnvironment({
        ...(!savedEnvName && { environment: target.envName }),
        environments: { [target.envName]: { server: target.envUrl } },
      });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const onCopyClick = useCallback((e: MouseEvent<HTMLElement>) => {
    e.stopPropagation();
  }, []);

  const handleSelect = useCallback(
    (server: ResolvedServer) => () => {
      if (servers.length <= 1) return;
      const envName = server.envName;
      setEnvironment({
        environment: envName,
        environments: {
          [envName]: { server: server.envUrl },
        },
      });
      events.serverSwitched({
        url: server.url,
        index: resolvedServers.indexOf(server),
        total: servers.length,
      });
    },
    [servers.length, setEnvironment, events, resolvedServers],
  );

  // A callback runtime expression ({$request...}) can't resolve against a
  // server, so render it static (no switcher).
  const isRuntimeExpression = path.includes('{$');

  const content = label ?? (
    <>
      <HttpVerb color={httpColor}>{method}</HttpVerb>
      <PathLabel>{path}</PathLabel>
    </>
  );

  if (servers.length === 0 || isRuntimeExpression) {
    return <StaticPathWrapper>{content}</StaticPathWrapper>;
  }

  const trigger = <PathWrapper variant="ghost">{content}</PathWrapper>;

  const items = resolvedServers.map((server) => {
    // The server render does not know the page URL that a relative server URL resolves against.
    const displayUrl = isHydrating ? server.resolvedUrl : resolveServerUrl(server.resolvedUrl);
    const fullUrl = joinWithSeparator(displayUrl, path);
    return (
      <StyledDropdownMenuItem key={server.url} onAction={handleSelect(server)}>
        <PanelItem
          header={server.name || server.description || <Header translate="no">{displayUrl}</Header>}
          title={<span translate="no">{fullUrl}</span>}
          actions={[
            <StyledCopyButton
              data={fullUrl}
              key={fullUrl}
              toasterPlacement="left"
              onCopyClick={onCopyClick}
            />,
          ]}
          active={server.resolvedUrl === activeServerUrl}
          withCheckmark
        />
      </StyledDropdownMenuItem>
    );
  });

  return (
    <Dropdown trigger={trigger} withArrow alignment="start">
      <ServerDropdownMenu>{items}</ServerDropdownMenu>
    </Dropdown>
  );
}
