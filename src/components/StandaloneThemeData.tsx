import { useContext } from 'react';

import type { PropsWithChildren, ReactElement } from 'react';
import type { ThemeDataTransferObject } from '@redocly/theme/core/contexts';

import { ThemeDataContext } from '@redocly/theme/core/contexts/ThemeDataContext';

import { STANDALONE_THEME_CONFIG } from '../standaloneThemeConfig.js';
import { useCodeHighlight } from '../hooks/useCodeHighlight.js';

const STANDALONE_THEME_DATA = {
  hooks: { useCodeHighlight },
  ...(STANDALONE_THEME_CONFIG ? { config: STANDALONE_THEME_CONFIG } : {}),
} as ThemeDataTransferObject;

/** Gives theme components the code highlighter and theme config; theme data from an outer provider wins unchanged. */
export function StandaloneThemeDataProvider({ children }: PropsWithChildren): ReactElement {
  const outerThemeData = useContext(ThemeDataContext);
  if (outerThemeData) {
    return <>{children}</>;
  }
  return (
    <ThemeDataContext.Provider value={STANDALONE_THEME_DATA}>{children}</ThemeDataContext.Provider>
  );
}
