import { css, type RuleSet } from 'styled-components';

import { breakpoints } from '@redocly/theme/core/utils/media-css';

/** Applies `rules` to the styled component while the window is at least as wide as the large breakpoint. */
export function largePage<Props extends object>(rules: RuleSet<Props>): RuleSet<Props> {
  return css<Props>`
    @media screen and (min-width: ${breakpoints.large}) {
      ${rules}
    }
  `;
}
