import { useCallback } from 'react';
import { useAtomValue } from 'jotai';

import type { TFunction } from '@redocly/theme/core/types';
import type { ApiSpecType } from '../types/common.js';

import { useThemeHooks } from '@redocly/theme/core/hooks/use-theme-hooks';

import { specTypeAtom } from '../jotai/store.js';

export type { TFunction };

const SPEC_PREFIXES = ['openapi.', 'asyncapi.', 'graphql.'] as const;

const specBareKeysOf = new WeakMap<readonly string[], Set<string>>();

function specBareKeys(allKeys: readonly string[]): Set<string> {
  const known = specBareKeysOf.get(allKeys);
  if (known) return known;
  const set = new Set<string>();
  for (const key of allKeys) {
    const prefix = SPEC_PREFIXES.find((p) => key.startsWith(p));
    if (prefix) set.add(key.slice(prefix.length));
  }
  specBareKeysOf.set(allKeys, set);
  return set;
}

export function useTranslate(specType?: ApiSpecType): TFunction {
  const { translate } = useThemeHooks().useTranslate();
  const bareKeys = specBareKeys(useThemeHooks().useTranslationKeys());

  return useCallback<TFunction>(
    (key, options) => {
      if (!key) {
        if (typeof options === 'string') return options;
        return String(options?.defaultValue ?? '');
      }

      if (specType && bareKeys.has(key)) {
        return translate(`${specType}.${key}`, options);
      }

      return translate(key, options);
    },
    [translate, specType, bareKeys],
  );
}

export function useSpecTranslate(): TFunction {
  const specType = useAtomValue(specTypeAtom);
  return useTranslate(specType);
}
