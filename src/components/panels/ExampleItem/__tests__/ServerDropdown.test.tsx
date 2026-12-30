import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, render, fireEvent, screen, within } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { Provider, createStore } from 'jotai';
import '@testing-library/jest-dom/vitest';

import type { ServerEntry } from '../ServerDropdown.js';

import { ServerDropdown } from '../ServerDropdown.js';
import { appStore, environmentAtom } from '../../../../jotai/app.js';
import { writeAppState } from '../../../../utils/app-state-storage.js';

const SERVERS: ServerEntry[] = [
  { url: 'https://rest.test.example.com', description: 'Test env' },
  { url: 'https://rest.prod.example.com', description: 'Prod env' },
];

function renderDropdown(servers: ServerEntry[], store = createStore()) {
  const utils = render(
    <Provider store={store}>
      <ServerDropdown servers={servers} method="get" path="/pets" />
    </Provider>,
  );
  return { store, ...utils };
}

function openMenu() {
  fireEvent.click(screen.getByRole('button', { name: /get/i }));
}

beforeEach(() => {
  writeAppState('redoc.appStore', null);
  sessionStorage.clear();
});

describe('ServerDropdown', () => {
  it('renders the dropdown for a single server so its url stays visible', () => {
    renderDropdown([SERVERS[0]]);

    openMenu();

    expect(screen.getByText('Test env')).toBeInTheDocument();
    expect(screen.getByText('https://rest.test.example.com/pets')).toBeInTheDocument();
  });

  it('marks the url translate="no" when it stands in for the server name, and not a description', () => {
    renderDropdown([SERVERS[0], { url: 'https://plain.example.com' }]);

    openMenu();

    expect(screen.getByText('https://plain.example.com')).toHaveAttribute('translate', 'no');
    expect(screen.getByText('Test env').closest('[translate]')).toBeNull();
  });

  it('selecting the only server does not override the environment', () => {
    const { store } = renderDropdown([SERVERS[0]]);
    const [, seededName] = store.get(environmentAtom);

    openMenu();
    fireEvent.click(screen.getByText('Test env'));

    const [, envName] = store.get(environmentAtom);
    expect(envName).toBe(seededName);
  });

  it('hydrates with the server render selection, then marks the server the reader saved', async () => {
    const html = renderToString(
      <Provider store={createStore()}>
        <ServerDropdown servers={SERVERS} method="get" path="/pets" />
      </Provider>,
    );
    const saved = createStore();
    saved.set(environmentAtom, {
      environment: 'Prod env',
      environments: { 'Prod env': { server: 'https://rest.prod.example.com' } },
    });
    const container = document.createElement('div');
    container.innerHTML = html;
    const onRecoverableError = vi.fn();

    await act(async () => {
      hydrateRoot(
        container,
        <Provider store={saved}>
          <ServerDropdown servers={SERVERS} method="get" path="/pets" />
        </Provider>,
        { onRecoverableError },
      );
    });

    expect(onRecoverableError).not.toHaveBeenCalled();
    const prodItem = within(container).getByText('Prod env').closest('[role="menuitem"]');
    expect(prodItem?.querySelector('[data-testid="panel-item-checkmark"]')).not.toBeNull();
  });

  it('hydrates relative server urls and then resolves them against the page url', async () => {
    const dropdown = (
      <Provider store={createStore()}>
        <ServerDropdown
          servers={[{ url: 'api/v1', description: 'First' }, { url: '/v2' }]}
          method="get"
          path="/pets"
        />
      </Provider>
    );
    const html = renderToString(dropdown);
    const container = document.createElement('div');
    container.innerHTML = html;
    const onRecoverableError = vi.fn();

    await act(async () => {
      hydrateRoot(container, dropdown, { onRecoverableError });
    });

    expect(html).toContain('>api/v1/pets<');
    expect(onRecoverableError).not.toHaveBeenCalled();
    const { href, origin } = window.location;
    expect(container.innerHTML).toContain(`>${new URL('api/v1/pets', href).href}<`);
    expect(container.innerHTML).toContain(`>${origin}/v2<`);
    expect(container.innerHTML).toContain(`>${origin}/v2/pets<`);
  });

  it('renders a given label in the trigger and still joins the path to each server', () => {
    render(
      <Provider store={createStore()}>
        <ServerDropdown
          servers={[{ url: 'grpcs://grpc.example.com:443', description: 'Production' }]}
          method="unary"
          path="/shop.v1.Orders/Place"
          label={<span>Unary /shop.v1.Orders/Place</span>}
        />
      </Provider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Unary /shop.v1.Orders/Place' }));

    expect(screen.queryByText('unary')).not.toBeInTheDocument();
    expect(
      screen.getByText('grpcs://grpc.example.com:443/shop.v1.Orders/Place'),
    ).toBeInTheDocument();
  });

  it('renders a static path when there are no servers', () => {
    renderDropdown([]);

    expect(screen.queryByRole('button', { name: /get/i })).toBeNull();
    expect(screen.getByText('/pets')).toBeInTheDocument();
  });

  it('selecting a server stores the env under its display name with the raw server url', () => {
    const { store } = renderDropdown(SERVERS);

    openMenu();
    fireEvent.click(screen.getByText('Prod env'));

    const [env, envName] = store.get(environmentAtom);
    expect(envName).toBe('Prod env');
    expect(env.server).toBe('https://rest.prod.example.com');
  });

  it('stores each of two servers with the same description under its own name', () => {
    const { store } = renderDropdown([
      { url: 'https://eu.example.com', description: 'Production' },
      { url: 'https://us.example.com/', description: 'Production' },
    ]);

    openMenu();
    fireEvent.click(screen.getByText('https://us.example.com/pets'));

    expect(store.get(environmentAtom)).toEqual([
      { server: 'https://us.example.com' },
      'Production (https://us.example.com)',
    ]);
    expect(store.get(appStore).environments['Production']).toEqual({
      server: 'https://eu.example.com',
    });
  });

  it('does not clobber a saved selection on mount when environments are seeded', () => {
    const store = createStore();
    store.set(environmentAtom, {
      environment: 'Prod env',
      environments: {
        'Test env': { server: 'https://rest.test.example.com' },
        'Prod env': { server: 'https://rest.prod.example.com' },
      },
    });

    renderDropdown(SERVERS, store);

    const [env, envName] = store.get(environmentAtom);
    expect(envName).toBe('Prod env');
    expect(env.server).toBe('https://rest.prod.example.com');
  });

  it('keeps a saved environment name on mount even when its values are not yet seeded', () => {
    // Fresh session: the cookie still knows the env name while sessionStorage
    // (env values) is gone. The mount fallback may seed the first server's
    // values but must not overwrite the saved name.
    const store = createStore();
    store.set(environmentAtom, { environment: 'Prod env' });

    renderDropdown(SERVERS, store);

    const [env, envName] = store.get(environmentAtom);
    expect(store.get(appStore).environments['Prod env']).toEqual({
      server: 'https://rest.prod.example.com',
    });
    expect(envName).toBe('Prod env');
    expect(env.server).toBe('https://rest.prod.example.com');
  });

  it('keeps a saved name that matches none of its servers, resolving display via the getter fallback', () => {
    const store = createStore();
    store.set(environmentAtom, { environment: 'Other api env' });

    renderDropdown(SERVERS, store);

    const [env, envName] = store.get(environmentAtom);
    // Display resolves to the seeded fallback server…
    expect(envName).toBe('Test env');
    expect(env.server).toBe('https://rest.test.example.com');
    // …while the persisted name stays untouched for the api it belongs to.
    expect(store.get(appStore).environment).toBe('Other api env');
  });
});
