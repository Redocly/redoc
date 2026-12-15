import type { ReactElement } from 'react';
import type { EventPayload } from '@redocly/redoc-opentelemetry';
import type { MCPClientType, PageAction } from '@redocly/theme/core/types';

import { Button } from '@redocly/theme/components/Button/Button';
import { DropdownMenu } from '@redocly/theme/components/Dropdown/DropdownMenu';
import { DropdownMenuItem } from '@redocly/theme/components/Dropdown/DropdownMenuItem';
import { PageActionsMenuItem } from '@redocly/theme/components/PageActions/PageActionsMenuItem';
import { SplitButton } from '@redocly/theme/components/SplitButton/SplitButton';
import { MCP_CLIENTS } from '@redocly/theme/core/constants/mcp';
import { generateMCPDeepLink, getMcpServerName } from '@redocly/theme/core/utils/mcp';
import { MCP_CLIENT_ICONS } from '@redocly/theme/icons/mcp-client-icons';

import { MenuScope } from '../common/BodyPortal.js';
import { useSpecTranslate } from '../../hooks/useTranslate.js';
import { RESOURCES, useTelemetry } from '../../telemetry/index.js';

type McpOption = EventPayload<'com.redocly.connectMcp.clicked'>[0]['option'];

const CLIENT_BY_ACTION: Partial<Record<string, MCPClientType & McpOption>> = {
  'mcp-cursor': 'cursor',
  'mcp-vscode': 'vscode',
};

export function ConnectMcpButton({
  actions,
  mcpUrl,
  mcpServerName,
}: {
  actions: string[];
  mcpUrl: string;
  mcpServerName?: string;
}): ReactElement | null {
  const translate = useSpecTranslate();
  const telemetry = useTelemetry();
  const serverName = getMcpServerName({ url: mcpUrl, name: mcpServerName });

  const pageActions: PageAction[] = actions
    .map((action) => CLIENT_BY_ACTION[action])
    .filter((option) => option !== undefined)
    .map((option) => {
      const client = MCP_CLIENTS[option];
      const title = translate(client.titleTranslationKey, client.titleDefault);
      return {
        buttonText: title,
        title,
        description: translate(client.descriptionTranslationKey, client.descriptionDefault),
        iconComponent: MCP_CLIENT_ICONS[option],
        onClick: () => {
          telemetry.sendConnectMcpClickedMessage([{ ...RESOURCES.connectMcp, option }]);
          window.open(generateMCPDeepLink(option, { serverName, url: mcpUrl }), '_blank');
        },
      };
    });
  const [main, ...rest] = pageActions;
  if (!main || !('onClick' in main)) return null;

  return (
    <SplitButton
      portalled
      variant="outlined"
      size="medium"
      toggleAriaLabel={translate('page.actions.moreActions', 'More actions')}
      button={
        <Button variant="outlined" icon={<main.iconComponent />} onClick={main.onClick}>
          {main.buttonText}
        </Button>
      }
    >
      {rest.length ? (
        <MenuScope>
          <DropdownMenu>
            {rest.map((action) => (
              <DropdownMenuItem
                key={action.title}
                onAction={() => 'onClick' in action && action.onClick()}
              >
                <PageActionsMenuItem pageAction={action} />
              </DropdownMenuItem>
            ))}
          </DropdownMenu>
        </MenuScope>
      ) : null}
    </SplitButton>
  );
}
