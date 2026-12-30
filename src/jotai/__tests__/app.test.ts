import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore } from 'jotai';
import { LayoutVariant } from '@redocly/config';

import {
  activeMimeNameAtom,
  appStore,
  collapsedSidebarAtom,
  environmentAtom,
  languageAtom,
  layoutAtom,
} from '../app.js';
import { globalStoreAtom } from '../store.js';
import { readAppState, writeAppState } from '../../utils/app-state-storage.js';
import { normalizeOptions } from '../../options/normalizeOptions.js';

import type { RawApiDocsOptions } from '../../types/options.js';

function setupStore(codeSamples: RawApiDocsOptions['codeSamples']) {
  const jotaiStore = createStore();
  jotaiStore.set(globalStoreAtom, {
    items: [],
    store: { schemaStore: {}, exampleStore: {}, securitySchemeStore: {} },
    options: normalizeOptions({
      specType: 'openapi',
      downloadUrls: [],
      metadata: {},
      basePath: '',
      codeSamples,
    }),
  });
  return jotaiStore;
}

beforeEach(() => {
  // A persisted `language` would leak between tests.
  writeAppState('redoc.appStore', null);
  sessionStorage.clear();
  localStorage.clear();
});

function mountedStore() {
  const store = createStore();
  store.sub(appStore, () => undefined);
  return store;
}

function persistedAppState(): Record<string, unknown> {
  return JSON.parse(readAppState('redoc.appStore') ?? '{}');
}

describe('appStore persistence', () => {
  it('never persists the layout', () => {
    const store = mountedStore();

    store.set(layoutAtom, LayoutVariant.STACKED);
    store.set(activeMimeNameAtom, 'application/json');

    expect(store.get(layoutAtom)).toBe(LayoutVariant.STACKED);
    expect(persistedAppState()).toEqual({
      activeMimeName: 'application/json',
      language: '',
      environment: '',
    });
  });

  it('persists preferences and keeps environment values in sessionStorage only', () => {
    const store = mountedStore();

    store.set(activeMimeNameAtom, 'application/xml');
    store.set(environmentAtom, {
      environment: 'prod',
      environments: { prod: { token: 'secret' } },
    });

    expect(persistedAppState()).toEqual({
      activeMimeName: 'application/xml',
      language: '',
      environment: 'prod',
    });
    expect(document.cookie).not.toContain('secret');
    expect(sessionStorage.getItem('redoc.redoc.appStore')).toContain('secret');
  });

  it('keeps the color mode in localStorage only', () => {
    const store = mountedStore();

    store.set(appStore, { ...store.get(appStore), colorMode: 'dark' });

    expect(localStorage.getItem('redoc.colorMode')).toBe('dark');
    expect(persistedAppState()).not.toHaveProperty('colorMode');
  });

  it('rewrites a stored value of an earlier version without its non-preference keys', () => {
    writeAppState(
      'redoc.appStore',
      JSON.stringify({
        language: 'curl',
        layout: 'stacked',
        allowedEnvironments: ['prod'],
        userClaims: { federatedIdToken: 'x' },
      }),
    );

    const store = mountedStore();

    expect(store.get(appStore).language).toBe('curl');
    expect(persistedAppState()).toEqual({ language: 'curl' });
  });

  it('removes a stored value of an earlier version that holds no preferences', () => {
    writeAppState('redoc.appStore', JSON.stringify({ layout: 'stacked', userClaims: {} }));

    mountedStore();

    expect(readAppState('redoc.appStore')).toBeUndefined();
  });

  it('keeps the color mode of a stored value of an earlier version', () => {
    writeAppState('redoc.appStore', JSON.stringify({ language: 'curl', colorMode: 'dark' }));

    const store = mountedStore();

    expect(store.get(appStore).colorMode).toBe('dark');
    expect(localStorage.getItem('redoc.colorMode')).toBe('dark');
    expect(persistedAppState()).toEqual({ language: 'curl' });
  });
});

describe('languageAtom', () => {
  it('titles each tab with the configured label and keeps lang as the configured language', () => {
    const store = setupStore({
      languages: [{ lang: 'curl', label: 'Shell' }, { lang: 'C#+Newtonsoft' }],
    });

    expect(store.get(languageAtom)).toEqual({
      languages: [
        { key: 'shell', lang: 'curl', title: 'Shell', order: 0 },
        { key: 'csharpnewtonsoft', lang: 'C#+Newtonsoft', title: 'C#+Newtonsoft', order: 1 },
      ],
      activeLanguage: 'shell',
    });
  });

  it('keeps a renamed tab distinguishable from the language it shares a grammar with', () => {
    const store = setupStore({
      languages: [{ lang: 'Node.js', label: 'kuku' }, { lang: 'JavaScript' }],
    });

    expect(store.get(languageAtom).languages).toEqual([
      { key: 'kuku', lang: 'Node.js', title: 'kuku', order: 0 },
      { key: 'javascript', lang: 'JavaScript', title: 'JavaScript', order: 1 },
    ]);
  });
});

describe('blocked site storage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the app state in memory when the browser denies storage access', () => {
    const denied = () => {
      throw new DOMException('Access is denied for this document.', 'SecurityError');
    };
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(denied);
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(denied);

    const store = createStore();
    store.sub(appStore, () => undefined);
    store.sub(collapsedSidebarAtom, () => undefined);
    store.set(appStore, { ...store.get(appStore), colorMode: 'dark', environments: { Prod: {} } });
    store.set(activeMimeNameAtom, 'application/xml');
    store.set(collapsedSidebarAtom, true);

    expect(store.get(appStore)).toMatchObject({
      colorMode: 'dark',
      activeMimeName: 'application/xml',
      environments: { Prod: {} },
    });
    expect(store.get(collapsedSidebarAtom)).toBe(true);
  });

  it('starts from the defaults when a storage read throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw Object.assign(new Error(''), { name: 'NS_ERROR_FILE_CORRUPTED' });
    });

    const store = createStore();
    store.sub(appStore, () => undefined);
    store.sub(collapsedSidebarAtom, () => undefined);

    expect(store.get(appStore)).toMatchObject({ colorMode: '', environments: {} });
    expect(store.get(collapsedSidebarAtom)).toBe(false);
  });
});
