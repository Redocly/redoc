import { useContext, useMemo } from 'react';

import type { PropsWithChildren, ReactElement } from 'react';
import type { ThemeDataTransferObject } from '@redocly/theme/core/contexts';
import type { TFunction } from '../hooks/useTranslate.js';

import { ThemeDataContext } from '@redocly/theme/core/contexts/ThemeDataContext';

import { STANDALONE_THEME_CONFIG } from '../standaloneThemeConfig.js';
import { useCodeHighlight } from '../hooks/useCodeHighlight.js';

const STANDALONE_THEME_DATA = {
  hooks: { useCodeHighlight },
  ...(STANDALONE_THEME_CONFIG ? { config: STANDALONE_THEME_CONFIG } : {}),
} as ThemeDataTransferObject;

type StandaloneThemeDataProviderProps = PropsWithChildren<{
  /** Texts of the interface by translation key. */
  labels?: Record<string, string>;
}>;

function createTranslate(labels: Record<string, string>): TFunction {
  return (key, options) => {
    const params = typeof options === 'string' ? { defaultValue: options } : options;
    if (!key || !Object.hasOwn(labels, key)) return params?.defaultValue || key || '';
    return labels[key].replace(/{{\s*(\w+)\s*}}/g, (placeholder, name: string) =>
      String(params?.[name] ?? placeholder),
    );
  };
}

function createThemeData(labels?: Record<string, string>): ThemeDataTransferObject {
  const keys = Object.keys(labels ?? {});
  if (!labels || !keys.length) return STANDALONE_THEME_DATA;
  const translation = { translate: createTranslate(labels) };
  return {
    ...STANDALONE_THEME_DATA,
    hooks: {
      ...STANDALONE_THEME_DATA.hooks,
      useTranslate: () => translation,
      useTranslationKeys: () => keys,
    },
  } as ThemeDataTransferObject;
}

/** Gives theme components the code highlighter, the labels and theme config; theme data from an outer provider wins unchanged. */
export function StandaloneThemeDataProvider({
  labels,
  children,
}: StandaloneThemeDataProviderProps): ReactElement {
  const outerThemeData = useContext(ThemeDataContext);
  const themeData = useMemo(() => createThemeData(labels), [labels]);
  if (outerThemeData) {
    return <>{children}</>;
  }
  return (
    <ThemeDataContext.Provider value={themeData}>{children}</ThemeDataContext.Provider>
  );
}
