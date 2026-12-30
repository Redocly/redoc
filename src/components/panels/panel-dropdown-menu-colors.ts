import { css } from 'styled-components';

/**
 * Colors the open list of a panel dropdown from `--panel-samples-dropdown-menu-*`. A list keeps the
 * site-wide `--dropdown-menu-*` colors while these variables are not set.
 */
export const panelDropdownMenuColors = css`
  :where(&) {
    --panel-samples-dropdown-menu-tint: color-mix(
      in srgb,
      var(--panel-samples-dropdown-menu-text-color) 7%,
      transparent
    );
    --dropdown-menu-bg-color: var(--panel-samples-dropdown-menu-bg-color, inherit);
    --dropdown-menu-text-color: var(--panel-samples-dropdown-menu-text-color, inherit);
    --dropdown-menu-item-color: var(--panel-samples-dropdown-menu-text-color, inherit);
    --dropdown-menu-item-color-hover: var(--panel-samples-dropdown-menu-text-color, inherit);
    --dropdown-menu-item-color-active: var(--panel-samples-dropdown-menu-text-color, inherit);
    --dropdown-menu-item-bg-color-hover: var(--panel-samples-dropdown-menu-tint, inherit);
    --dropdown-menu-item-bg-color-active: var(--panel-samples-dropdown-menu-tint, inherit);
    --menu-content-color-active: var(--panel-samples-dropdown-menu-text-color, inherit);
    --menu-content-title-color: var(--panel-samples-dropdown-menu-text-color, inherit);
    --text-color-secondary: var(--panel-samples-dropdown-menu-text-color, inherit);
  }
`;
