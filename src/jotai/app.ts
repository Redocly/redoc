import { atom } from 'jotai';
import { atomWithStorage, createJSONStorage } from 'jotai/utils';
import { LayoutVariant } from '@redocly/config';

import { firstServerEnv } from '../services/code-samples/server-env.js';
import { readAppState, writeAppState } from '../utils/app-state-storage.js';
import { mergeEnvData, IS_BROWSER } from '../utils/environments.js';
import type { EnvironmentData } from '../utils/environments.js';
import { keepReadingSectionAnchored } from '../utils/scroll-anchoring.js';
import { safeJsonParse } from '../utils/string.js';
import { readWebStorage, writeWebStorage } from '../utils/web-storage.js';
import { DEFAULT_LAYOUT } from '../options/constants.js';
import { globalOptionsAtom, storeAtom } from './store.js';

export type TabType<T extends object = object> = {
  title: string;
  key: string;
} & T;

export type AppSessionStore = {
  collapsedSidebar: boolean;
  unsupportedFeatureScreen: boolean;
};

export type AppStore = {
  activeMimeName: string;
  colorMode: string;
  language: string;
  environment: string;
  environments: EnvironmentData;
};

type LanguageAtom = {
  languages?: (TabType & { order?: number; lang: string })[];
  activeLanguage: string;
};

const defaultAppStoreValue: AppStore = {
  activeMimeName: '',
  colorMode: '',
  language: '',
  environment: '',
  environments: {},
};

/** Raw `light` | `dark`; localStorage so it survives on `file://`, where cookies are dropped. */
export const COLOR_MODE_STORAGE_KEY = 'redoc.colorMode';

const APP_STATE_KEYS = [
  'activeMimeName',
  'language',
  'environment',
] as const satisfies readonly (keyof AppStore)[];

function pickAppState(value: unknown): Partial<AppStore> {
  if (typeof value !== 'object' || value === null) return {};
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => (APP_STATE_KEYS as readonly string[]).includes(key)),
  );
}

const sessionKey = (ctx: string) => 'redoc.' + ctx;

// environments → sessionStorage, colorMode → localStorage, only APP_STATE_KEYS → writeAppState
const customStorage = {
  getItem: (ctx: string) => {
    const persistedValue = safeJsonParse<unknown>(readAppState(ctx) ?? '');
    const appState = pickAppState(persistedValue);
    const sessionValue = safeJsonParse<object>(
      readWebStorage('sessionStorage', sessionKey(ctx)) ?? '',
    );
    const stored = {
      ...defaultAppStoreValue,
      ...sessionValue,
      ...appState,
    };
    if (!IS_BROWSER) return stored;

    if (
      typeof persistedValue === 'object' &&
      persistedValue !== null &&
      Object.keys(persistedValue).length > Object.keys(appState).length
    ) {
      writeAppState(ctx, Object.keys(appState).length ? JSON.stringify(appState) : null);
    }

    const persistedColorMode =
      typeof persistedValue === 'object' &&
      persistedValue !== null &&
      'colorMode' in persistedValue &&
      typeof persistedValue.colorMode === 'string'
        ? persistedValue.colorMode
        : '';
    const colorMode = readWebStorage('localStorage', COLOR_MODE_STORAGE_KEY) || persistedColorMode;
    if (colorMode) writeWebStorage('localStorage', COLOR_MODE_STORAGE_KEY, colorMode);
    return { ...stored, colorMode };
  },
  setItem: (ctx: string, value: AppStore) => {
    const { environments, colorMode } = value;
    writeAppState(ctx, JSON.stringify(pickAppState(value)));
    const sessionValue = JSON.stringify({
      environments,
    });
    writeWebStorage('sessionStorage', sessionKey(ctx), sessionValue);
    if (colorMode) writeWebStorage('localStorage', COLOR_MODE_STORAGE_KEY, colorMode);
  },
  removeItem: (ctx: string) => {
    writeAppState(ctx, null);
    writeWebStorage('sessionStorage', sessionKey(ctx), null);
    writeWebStorage('localStorage', COLOR_MODE_STORAGE_KEY, null);
  },
};

export const appStore = atomWithStorage<AppStore>(
  'redoc.appStore',
  defaultAppStoreValue,
  customStorage,
);

export const environmentAtom = atom<
  [Record<string, string>, string],
  [
    {
      environment?: string;
      environments?: Record<string, Record<string, string>>;
    },
  ],
  void
>(
  (get) => {
    const state = get(appStore);
    let envs = mergeEnvData(state.environments, {});
    const selectedEnvironment = state.environment;
    // Environments are keyed by server name/description when present, but the
    // docs use server URLs — so also match the selection against env `server` urls.
    const serverKeyedName = Object.keys(envs).find(
      (name) => envs[name]?.['server'] === selectedEnvironment,
    );
    const firstServerEnvName = firstServerEnv(get(storeAtom).servers)?.[1];
    const defaultEnvName =
      firstServerEnvName && envs[firstServerEnvName] ? firstServerEnvName : Object.keys(envs)[0];
    const envName = envs[selectedEnvironment]
      ? selectedEnvironment
      : (serverKeyedName ?? defaultEnvName);
    let env = envs[envName] || {};
    // Selection by URL with a user-provided env keyed by that URL: the seeded
    // entry (keyed by server name) holds the `server` field — merge it in.
    if (!env['server'] && serverKeyedName) {
      env = { ...envs[serverKeyedName], ...env };
    }
    return [env, envName || ''];
  },
  (get, set, { environment, environments }) => {
    const state = get(appStore);
    set(appStore, {
      ...state,
      environment: environment || state.environment,
      environments: mergeEnvData(state.environments || {}, environments),
    });
  },
);

/** The environment of the store's first server with its variable defaults; `[{}, '']` without servers. */
export const serverRenderEnvironmentAtom = atom<[Record<string, string>, string]>(
  (get) => firstServerEnv(get(storeAtom).servers) ?? [{}, ''],
);

export const savedEnvironmentNameAtom = atom((get) => get(appStore).environment);

export const activeMimeNameAtom = atom<string, [string], void>(
  (get) => get(appStore).activeMimeName,
  (get, set, activeMimeName) => {
    const state = get(appStore);
    set(appStore, { ...state, activeMimeName });
  },
);

// Transient media-type selection (a `ct=` deep link, an authored default). Kept
// out of the cookie-backed store so it never overwrites the visitor's persisted
// media-type preference for the rest of the site.
export const mediaTypeOverrideAtom = atom<string | undefined>(undefined);

export const activeMediaTypeAtom = atom<string | undefined, [string | undefined], void>(
  (get) => get(mediaTypeOverrideAtom) ?? (get(activeMimeNameAtom) || undefined),
  (get, set, value) => {
    // A genuine user pick replaces any transient selection.
    set(mediaTypeOverrideAtom, undefined);
    // Global switch can reshape every mounted section; keep the visible one anchored.
    if ((value ?? '') !== get(activeMimeNameAtom)) {
      keepReadingSectionAnchored();
    }
    set(activeMimeNameAtom, value ?? '');
  },
);

const layoutValueAtom = atom<LayoutVariant>(DEFAULT_LAYOUT);

export const layoutAtom = atom<LayoutVariant, LayoutVariant[], void>(
  (get) => get(layoutValueAtom),
  (_get, set, layout = LayoutVariant.STACKED) => set(layoutValueAtom, layout),
);

/**
 * appSessionStore saved to session storage
 */
const appSessionStore = atomWithStorage<AppSessionStore>(
  'redoc.appSessionStore',
  {
    collapsedSidebar: false,
    unsupportedFeatureScreen: false,
  },
  IS_BROWSER
    ? createJSONStorage<AppSessionStore>(() => ({
        getItem: (key) => readWebStorage('sessionStorage', key),
        setItem: (key, value) => writeWebStorage('sessionStorage', key, value),
        removeItem: (key) => writeWebStorage('sessionStorage', key, null),
      }))
    : undefined,
);

/** Mobile sidebar drawer — open state is per-view, never persisted. */
export const isSidebarOpenedAtom = atom<boolean>(false);

export const collapsedSidebarAtom = atom<boolean, boolean[], void>(
  (get) => get(appSessionStore).collapsedSidebar,
  (get, set, collapsedSidebar) => {
    const state = get(appSessionStore);
    set(appSessionStore, { ...state, collapsedSidebar });
  },
);

export const languageAtom = atom<LanguageAtom, [string], void>(
  (get) => {
    const options = get(globalOptionsAtom);
    const { codeSamples } = options;
    if (!codeSamples?.languages) {
      return { languages: [], activeLanguage: get(appStore).language || '' };
    }
    // `lang` stays the configured language. Both consumers need it that way: the grammar is
    // resolved where the highlighter is fed, and the icon can only be resolved from a language.
    const languages = codeSamples.languages.map(({ key, label, lang }, order) => ({
      key,
      lang,
      title: label,
      order,
    }));
    const activeLanguage = get(appStore).language || languages[0]?.key;
    return {
      languages,
      activeLanguage:
        languages.find(({ key }: { key: string }) => key === activeLanguage)?.key ||
        languages[0]?.key,
    };
  },
  (get, set, activeLanguage) => {
    const state = get(appStore);
    set(appStore, { ...state, language: activeLanguage });
  },
);

/**
 * The `data-section-id` of whatever section is currently nearest the top of
 * the viewport (computed by `useScrollSpyUrlSync` via `useActiveSectionId`).
 * Used only for the standalone API docs with sidebar.
 */
export const activeScrollSectionAtom = atom<string | null>(null);

/** Main content `<main>` node in standalone docs: gives hooks a DOM anchor whose parent chain
 *  contains any outer element that scrolls the docs instead of `window`. */
export const redocMainContentAtom = atom<HTMLElement | null>(null);

/**
 * Lowercased pathnames visited this session. Written only by the root-mounted
 * `useVisitedChannelsTracker` so per-item panels don't subscribe to the router.
 */
export const visitedChannelsAtom = atom<string[]>([]);
