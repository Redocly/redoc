import { memo, useMemo, useLayoutEffect, type ComponentType, type FC } from 'react';
import { createStore, Provider } from 'jotai';

import type { ApiItem, ApiStore } from '../types/store.js';
import type { ApiDocsOptions, RawApiDocsOptions } from '../types/options.js';

import { normalizeOptions } from '../options/normalizeOptions.js';
import { globalOptionsAtom, globalStoreAtom, type GlobalStoreAtom } from '../jotai/store.js';
import { appStore, environmentAtom, layoutAtom } from '../jotai/app.js';
import { buildServerEnvValues } from '../services/code-samples/server-env.js';

type WithStoreProviderProps = {
  items: ApiItem[];
  store: ApiStore;
  options: RawApiDocsOptions;
  layout?: ApiDocsOptions['layout'];
  basePath?: string;
  spec?: Record<string, unknown> | string;
  specUrl?: string;
};

type JotaiStore = ReturnType<typeof createStore>;

/**
 * Creates the jotai store of one api-docs mount and seeds it. The store keeps `appStore`
 * subscribed for its lifetime, so the state saved in storage is loaded before anything reads it.
 */
function createApiDocsStore(
  content: GlobalStoreAtom,
  layout: ApiDocsOptions['layout'],
): JotaiStore {
  const store = createStore();
  store.set(globalStoreAtom, content);
  store.sub(appStore, () => undefined);
  store.set(layoutAtom, layout);
  seedServerEnvironments(store, content.store);
  return store;
}

/**
 * Seed one environment per global server. Without the seeds, a saved environment name
 * can't resolve to a server in a fresh session and the switcher resets to the
 * first server.
 */
function seedServerEnvironments(jotaiStore: JotaiStore, apiStore: ApiStore): void {
  if (!apiStore.servers?.length) {
    return;
  }

  const seed = buildServerEnvValues(apiStore.servers);
  const existing = jotaiStore.get(appStore).environments ?? {};
  const additions: Record<string, Record<string, string>> = {};
  for (const [name, values] of Object.entries(seed)) {
    const current = existing[name];
    const missing = current
      ? Object.fromEntries(Object.entries(values).filter(([field]) => !(field in current)))
      : values;
    if (Object.keys(missing).length > 0) {
      additions[name] = missing;
    }
  }

  if (Object.keys(additions).length === 0) {
    return;
  }
  jotaiStore.set(environmentAtom, { environments: additions });
}

export function withStoreProvider<P extends WithStoreProviderProps>(
  WrappedComponent: ComponentType<P>,
): FC<P> {
  const WithStoreProvider = memo((props: P) => {
    const { items, options, store: propsStore, layout, basePath = '', spec, specUrl } = props;

    const normalizedOptions = useMemo(
      () => normalizeOptions({ ...options, basePath }),
      [options, basePath],
    );
    const resolvedLayout = layout ?? normalizedOptions.layout;

    const store = useMemo(() => {
      const newStore = createApiDocsStore(
        {
          items,
          store: propsStore,
          options: normalizedOptions,
          definition: spec,
          definitionUrl: specUrl,
        },
        resolvedLayout,
      );
      return newStore;
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [items, propsStore]);

    useLayoutEffect(() => {
      store.set(layoutAtom, resolvedLayout);
      if (store.get(globalOptionsAtom) === normalizedOptions) {
        return;
      }
      store.set(globalOptionsAtom, normalizedOptions);
    }, [store, normalizedOptions, resolvedLayout]);

    return (
      <Provider store={store}>
        <WrappedComponent {...props} />
      </Provider>
    );
  });

  WithStoreProvider.displayName = `WithStoreProvider(${getDisplayName(WrappedComponent)})`;

  return WithStoreProvider;
}

function getDisplayName<T>(WrappedComponent: ComponentType<T>) {
  return WrappedComponent.displayName || WrappedComponent.name || 'Component';
}
