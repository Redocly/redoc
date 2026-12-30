import { styled } from 'styled-components';

import type { DropdownMenuItemProps } from '@redocly/theme/components/Dropdown/DropdownMenuItem';

import { Button } from '@redocly/theme/components/Button/Button';
import { DropdownMenu } from '@redocly/theme/components/Dropdown/DropdownMenu';
import { DropdownMenuItem } from '@redocly/theme/components/Dropdown/DropdownMenuItem';

import { panelDropdownMenuColors } from '../panel-dropdown-menu-colors.js';

export const RightAlignedDropdownMenu = styled(DropdownMenu)`
  ${panelDropdownMenuColors}

  position: absolute;
  right: 0;
`;

export const LanguageTitle = styled.span<{ $active?: boolean }>`
  max-width: 150px;
  text-overflow: ellipsis;
  overflow: hidden;
  white-space: nowrap;
  padding: 0 var(--spacing-xxs);
  font-size: var(--font-size-base);
  line-height: var(--line-height-base);
  font-weight: ${({ $active }) =>
    $active ? 'var(--font-weight-medium)' : 'var(--font-weight-regular)'};
`;

export const LanguageTitleContainer = styled.span`
  width: 100%;
  display: inherit;
  gap: inherit;
  flex-direction: inherit;
  justify-content: inherit;
  align-items: inherit;
`;

export const LanguageIcon = styled.span`
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  overflow: hidden;
`;

export const StyledDropdownMenuItem = styled(DropdownMenuItem)<
  DropdownMenuItemProps & { $width?: number }
>`
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--spacing-xs);
  padding: calc(var(--spacing-unit) * 1.5) var(--spacing-xs) calc(var(--spacing-unit) * 1.5)
    var(--spacing-sm);
  width: ${({ $width = 204 }) => $width}px;
  fill: var(--menu-content-color-active);

  ${LanguageTitleContainer} {
    width: auto;
    justify-content: flex-start;
  }
`;

export const DropdownTriggerButton = styled(Button)`
  display: inline-flex;

  line-height: var(--line-height-base);
  font-size: var(--font-size-base);
  font-weight: var(--font-weight-medium);
  cursor: pointer;
`;

export const StaticLanguageLabel = styled.span`
  display: inline-flex;
  align-items: center;
  line-height: var(--line-height-base);
  font-size: var(--font-size-base);
  font-weight: var(--font-weight-regular);
  color: var(--text-color-secondary);
`;
