import { describe, it, expect, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import { useStore } from 'jotai';
import '@testing-library/jest-dom/vitest';

import type { ApiItem, ApiStore } from '../../types/store.js';
import type { RawApiDocsOptions } from '../../types/options.js';

import { withStoreProvider } from '../withStoreProvider.js';
import { appStore, environmentAtom } from '../../jotai/app.js';
import { writeAppState } from '../../utils/app-state-storage.js';

const NO_ITEMS: ApiItem[] = [];

function makeStore(servers?: ApiStore['servers']): ApiStore {
  return {
    schemaStore: {},
    exampleStore: {},
    securitySchemeStore: {},
    ...(servers && { servers }),
  };
}

const SERVERS: NonNullable<ApiStore['servers']> = [
  { url: 'https://rest.test.example.com', description: 'Test env' },
  { url: 'https://rest.prod.example.com', description: 'Prod env' },
  {
    url: 'https://{region}.vars.example.com',
    description: 'Vars env',
    variables: { region: { default: 'eu' } },
  },
];

let docsStore: ReturnType<typeof useStore> | undefined;

function StoreProbe(): null {
  docsStore = useStore();
  return null;
}

const Wrapped = withStoreProvider<{
  items: ApiItem[];
  store: ApiStore;
  options: RawApiDocsOptions;
}>(StoreProbe);

function currentDocsStore(): ReturnType<typeof useStore> {
  if (!docsStore) {
    throw new Error('the docs did not render');
  }
  return docsStore;
}

function renderDocs(apiStore: ApiStore) {
  render(<Wrapped items={NO_ITEMS} store={apiStore} options={{ specType: 'openapi' }} />);
  return currentDocsStore();
}

beforeEach(() => {
  docsStore = undefined;
  writeAppState('redoc.appStore', null);
  sessionStorage.clear();
});

describe('withStoreProvider server environment seeding', () => {
  it('seeds one environment per server, keyed by description || url', () => {
    const store = renderDocs(makeStore(SERVERS));

    expect(store.get(appStore).environments).toEqual({
      'Test env': { server: 'https://rest.test.example.com' },
      'Prod env': { server: 'https://rest.prod.example.com' },
      'Vars env': { server: 'https://{region}.vars.example.com', region: 'eu' },
    });
  });

  it('seeds nothing when the store has no servers', () => {
    const store = renderDocs(makeStore());
    expect(store.get(appStore).environments).toEqual({});
  });

  it('resolves a persisted environment name in a fresh session (no sessionStorage)', () => {
    // The env name is persisted while the env values (sessionStorage) are gone,
    // so seeding must restore them for the saved selection to stick.
    writeAppState('redoc.appStore', JSON.stringify({ environment: 'Prod env' }));

    const store = renderDocs(makeStore(SERVERS));

    const [env, envName] = store.get(environmentAtom);
    expect(envName).toBe('Prod env');
    expect(env.server).toBe('https://rest.prod.example.com');
  });

  it('defaults to its own first server when an earlier store in the session seeded others first', () => {
    renderDocs(makeStore(SERVERS.slice(1)));

    const store = renderDocs(makeStore(SERVERS));

    const [env, envName] = store.get(environmentAtom);
    expect(envName).toBe('Test env');
    expect(env.server).toBe('https://rest.test.example.com');
  });

  it('starts on the first of two servers with the same description', () => {
    const store = renderDocs(
      makeStore([
        { url: 'https://eu.example.com', description: 'Production' },
        { url: 'https://us.example.com', description: 'Production' },
      ]),
    );

    const [env, envName] = store.get(environmentAtom);
    expect(envName).toBe('Production');
    expect(env.server).toBe('https://eu.example.com');
  });

  it('keeps the environment values the reader edited when the docs build a new store', () => {
    const apiStore = makeStore(SERVERS);
    const { rerender } = render(
      <Wrapped items={[]} store={apiStore} options={{ specType: 'openapi' }} />,
    );
    const firstStore = currentDocsStore();

    firstStore.set(environmentAtom, {
      environment: 'Vars env',
      environments: { 'Vars env': { region: 'us' } },
    });

    rerender(<Wrapped items={[]} store={apiStore} options={{ specType: 'openapi' }} />);
    const secondStore = currentDocsStore();

    expect(secondStore).not.toBe(firstStore);
    expect(secondStore.get(appStore).environments['Vars env']).toEqual({
      server: 'https://{region}.vars.example.com',
      region: 'us',
    });
  });
});
