import { useEffect, useRef, useState } from 'react';
import { styled } from 'styled-components';
import { useAtomValue } from 'jotai';

import type { ComponentType, JSX } from 'react';
import type { PageAction } from '@redocly/theme/core/types';
import type { EventPayload } from '@redocly/redoc-opentelemetry';
import type { SliceContentKind } from '../../services/spec-slice/index.js';

import { Button } from '@redocly/theme/components/Button/Button';
import { SplitButton } from '@redocly/theme/components/SplitButton/SplitButton';
import { DropdownMenu } from '@redocly/theme/components/Dropdown/DropdownMenu';
import { DropdownMenuItem } from '@redocly/theme/components/Dropdown/DropdownMenuItem';
import { PageActionsMenuItem } from '@redocly/theme/components/PageActions/PageActionsMenuItem';
import { CopyIcon } from '@redocly/theme/icons/CopyIcon/CopyIcon';
import { ChatGptIcon } from '@redocly/theme/icons/ChatGptIcon/ChatGptIcon';
import { ClaudeIcon } from '@redocly/theme/icons/ClaudeIcon/ClaudeIcon';
import { Spinner } from '@redocly/theme/icons/Spinner/Spinner';
import { CheckmarkFilledIcon } from '@redocly/theme/icons/CheckmarkFilledIcon/CheckmarkFilledIcon';
import { ClipboardService } from '@redocly/theme/core/utils/clipboard-service';

import { MenuScope } from '../common/BodyPortal.js';
import { SrOnly } from '../common/SrOnly.js';
import { useSpecTranslate } from '../../hooks/useTranslate.js';
import { RESOURCES, useTelemetry } from '../../telemetry/index.js';
import { useCopySpecSlice } from '../../hooks/useCopySpecSlice.js';
import { globalOptionsAtom } from '../../jotai/store.js';
import {
  ASSISTANT_LINK_BASES,
  buildInlinePromptLink,
  buildFetchSpecPromptLink,
  wrapSliceForCopy,
} from '../../services/spec-slice/index.js';

type CopyState = 'idle' | 'processing' | 'done';
type ClickAction = Extract<PageAction, { onClick: unknown }>;

type AssistantType = keyof typeof ASSISTANT_LINK_BASES;
type PageActionsPayload = EventPayload<'com.redocly.pageActions.clicked'>[0];
type ActionType = PageActionsPayload['actionType'];
type Outcome = PageActionsPayload['outcome'];
type Tier = NonNullable<PageActionsPayload['tier']>;

const DONE_DISPLAY_DURATION = 1000;

const COPY_DESCRIPTIONS: Record<SliceContentKind, string> = {
  yaml: 'Copy page as YAML for LLMs',
  proto: 'Copy page as Protocol Buffers for LLMs',
  graphql: 'Copy page as GraphQL SDL for LLMs',
};

function resolveSpecUrl(specUrl: string | undefined): string | undefined {
  if (!specUrl) return undefined;
  try {
    return new URL(specUrl, document.baseURI).toString();
  } catch {
    return undefined;
  }
}

export function PageActions({ pageSlug }: { pageSlug: string }): JSX.Element | null {
  const translate = useSpecTranslate();
  const telemetry = useTelemetry();
  const specSlice = useCopySpecSlice(pageSlug);
  const { hide, items } = useAtomValue(globalOptionsAtom).navigation.actions;
  const [state, setState] = useState<CopyState>('idle');
  const doneTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(doneTimerRef.current), []);

  if (!specSlice || hide) return null;

  const report = (actionType: ActionType, outcome: Outcome, tier?: Tier): void => {
    telemetry.sendPageActionsClickedMessage([
      {
        ...RESOURCES.pageActions,
        actionType,
        outcome,
        ...(tier ? { tier } : {}),
      },
    ]);
  };

  const handleCopy = async (): Promise<void> => {
    if (state === 'processing') return;
    clearTimeout(doneTimerRef.current);
    setState('processing');
    try {
      const text = wrapSliceForCopy(await specSlice.getText(), {
        ...specSlice,
        specUrl: resolveSpecUrl(specSlice.specUrl),
      });
      const copied = ClipboardService.copyCustom(text);
      setState(copied ? 'done' : 'idle');
      report('copy', copied ? 'copied' : 'failed');
      if (copied) {
        doneTimerRef.current = setTimeout(() => setState('idle'), DONE_DISPLAY_DURATION);
      }
    } catch (error) {
      console.error(error);
      setState('idle');
      report('copy', 'failed');
    }
  };

  const openInAssistant = async (assistant: AssistantType): Promise<void> => {
    const baseUrl = ASSISTANT_LINK_BASES[assistant];
    const assistantTab = window.open('', '_blank');
    let tier: Tier | undefined;
    try {
      const text = await specSlice.getText();
      const specUrl = resolveSpecUrl(specSlice.specUrl);
      const inlineUrl = buildInlinePromptLink(baseUrl, text, specSlice.contentKind);
      const url =
        inlineUrl ??
        (specUrl ? buildFetchSpecPromptLink(baseUrl, specUrl, specSlice.scope) : undefined);
      tier = inlineUrl ? 'inline' : url ? 'fetch' : undefined;

      if (!url) {
        assistantTab?.close();
        report(assistant, 'unavailable');
        return;
      }

      if (assistantTab) {
        assistantTab.location.href = url;
      } else {
        window.open(url, '_blank');
      }
      report(assistant, 'opened', tier);
    } catch (error) {
      assistantTab?.close();
      console.error(error);
      report(assistant, 'failed', tier);
    }
  };

  const copyAction: ClickAction = {
    buttonText: translate('page.actions.copyButtonText', 'Copy'),
    title: translate('page.actions.copyTitle', 'Copy for LLM'),
    description: translate(
      'page.actions.copyDescription',
      COPY_DESCRIPTIONS[specSlice.contentKind],
    ),
    iconComponent: CopyIcon,
    onClick: handleCopy,
  };

  const available = new Map<string, ClickAction>([['copy', copyAction]]);
  if (specSlice.specUrl) {
    available.set('claude', {
      buttonText: translate('page.actions.claudeButtonText', 'Open in Claude'),
      title: translate('page.actions.claudeTitle', 'Open in Claude'),
      description: translate('page.actions.claudeDescription', 'Get insights from Claude'),
      iconComponent: ClaudeIcon,
      onClick: () => openInAssistant('claude'),
    });
    available.set('chatgpt', {
      buttonText: translate('page.actions.chatGptButtonText', 'Open in ChatGPT'),
      title: translate('page.actions.chatGptTitle', 'Open in ChatGPT'),
      description: translate('page.actions.chatGptDescription', 'Get insights from ChatGPT'),
      iconComponent: ChatGptIcon,
      onClick: () => openInAssistant('chatgpt'),
    });
  }

  const actions = (items ?? [...available.keys()]).flatMap((id) => available.get(id) ?? []);
  const [primary] = actions;
  if (!primary) return null;

  const primaryButton = (
    <Button
      variant="outlined"
      size="small"
      icon={renderIcon(primary === copyAction ? state : 'idle', primary.iconComponent)}
      onClick={primary.onClick}
    >
      {primary.buttonText}
    </Button>
  );

  const copyStatus = actions.includes(copyAction) && (
    <SrOnly role="status">
      {state === 'done' ? translate('codeSnippet.copy.buttonText', 'Copied!') : null}
    </SrOnly>
  );

  if (actions.length === 1) {
    return (
      <PageActionsWrapper data-testid="page-actions">
        {primaryButton}
        {copyStatus}
      </PageActionsWrapper>
    );
  }

  const menuItems = actions.map((action, index) => (
    <DropdownMenuItem key={`${action.title}-${index}`} onAction={() => action.onClick()}>
      <PageActionsMenuItem pageAction={action} />
    </DropdownMenuItem>
  ));

  return (
    <PageActionsWrapper data-testid="page-actions">
      <SplitButton
        portalled
        variant="outlined"
        size="small"
        toggleAriaLabel={translate('page.actions.moreActions', 'More actions')}
        button={primaryButton}
      >
        <MenuScope>
          <StyledDropdownMenu>{menuItems}</StyledDropdownMenu>
        </MenuScope>
      </SplitButton>
      {copyStatus}
    </PageActionsWrapper>
  );
}

function renderIcon(state: CopyState, Icon: ComponentType): JSX.Element {
  switch (state) {
    case 'processing':
      return <Spinner color="var(--page-actions-processing-icon-color)" />;
    case 'done':
      return <CheckmarkFilledIcon color="var(--page-actions-done-icon-color)" />;
    default:
      return <Icon />;
  }
}

const PageActionsWrapper = styled.div`
  margin-left: auto;
  padding-left: var(--page-actions-padding-left);
  user-select: none;
  --button-color: var(--page-actions-button-text-color);

  && .button.button-size-small {
    --button-icon-left-padding: var(--page-actions-button-padding);
    --button-icon-padding: var(--page-actions-toggle-padding);
  }
`;

const StyledDropdownMenu = styled(DropdownMenu)`
  --dropdown-menu-max-height: var(--page-actions-dropdown-max-height);
`;
