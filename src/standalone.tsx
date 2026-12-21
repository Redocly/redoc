import { createElement, startTransition, useEffect, useMemo, useState } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import {
  createPath,
  UNSAFE_createHashHistory,
  unstable_HistoryRouter as HistoryRouter,
  type To,
} from 'react-router';

import type { ComponentType, ReactElement, ReactNode } from 'react';
import type { RedocStandaloneProps } from './RedocStandalone.js';
import type { TypeOfUsage } from './telemetry/RedocTelemetry.js';

import { RedocStandalone, prepareApiDocs } from './RedocStandalone.js';
import { TypeOfUsageContext } from './telemetry/TypeOfUsageContext.js';
import { RedoclyApiDocsStandalone } from './RedoclyApiDocsStandalone.js';
import { ErrorBoundary } from './components/ErrorBoundary.js';
import { logoFromSpec } from './utils/x-logo.js';
import { installDeepLinkSeparatorRepair } from './utils/url-channel.js';
import { argValueToBoolean, isTelemetryDisabled } from './options/helpers.js';
import { prefetchDefinition } from './utils/definitionRequest.js';
import pkg from '../package.json' with { type: 'json' };

export { RedocStandalone };
export type { RedocStandaloneProps };

export type InitOptions = NonNullable<RedocStandaloneProps['options']> & {
  router?: 'hash' | 'history';
  disableTelemetry?: boolean;
  /**
   * How this Redoc is used, sent with telemetry: `html`, `cli`, `react`, `docker` or `vs-code`.
   * Any other value is reported as `html` by `init()` and as `cli` by `hydrate()`.
   */
  typeOfUsage?: TypeOfUsage;
  basePath?: string;
};

const TYPES_OF_USAGE: readonly TypeOfUsage[] = ['html', 'cli', 'react', 'docker', 'vs-code'];

function resolveTypeOfUsage(value: unknown, fallback: TypeOfUsage): TypeOfUsage {
  return TYPES_OF_USAGE.includes(value as TypeOfUsage) ? (value as TypeOfUsage) : fallback;
}

function querySelector(selector: string): Element | null {
  return typeof document !== 'undefined' ? document.querySelector(selector) : null;
}

function attributesMap(element: Element): Record<string, string> {
  const res: Record<string, string> = {};
  for (const attrib of Array.from(element.attributes)) {
    res[attrib.name] = attrib.value;
  }
  return res;
}

function parseOptionsFromElement(element: Element): Record<string, string> {
  const attrMap = attributesMap(element);
  const res: Record<string, string> = {};
  for (const attrName in attrMap) {
    const optionName = attrName.replace(/-(.)/g, (_, $1: string) => $1.toUpperCase());
    res[optionName] = attrMap[attrName];
  }
  return res;
}

type ResolvedArgs = {
  router?: 'hash' | 'history';
  typeOfUsage: TypeOfUsage;
  props: RedocStandaloneProps;
};

function resolveArgs(
  specOrSpecUrl: string | Record<string, unknown>,
  options: InitOptions,
  element: Element,
  defaultTypeOfUsage: TypeOfUsage,
): ResolvedArgs {
  const { router, typeOfUsage, basePath, ...restOptions }: InitOptions & Record<string, unknown> = {
    ...options,
    ...parseOptionsFromElement(element),
  };

  let specUrl: string | undefined;
  let spec: Record<string, unknown> | string | undefined;

  if (typeof specOrSpecUrl === 'string') {
    // A raw GraphQL SDL, JSON or YAML string is a spec, not a URL.
    const value = specOrSpecUrl.trim();
    if (!isUrlLike(value) || /^[[{]/.test(value)) {
      spec = specOrSpecUrl;
    } else {
      specUrl = value;
    }
  } else if (typeof specOrSpecUrl === 'object') {
    spec = specOrSpecUrl;
  }

  return {
    router,
    typeOfUsage: resolveTypeOfUsage(typeOfUsage, defaultTypeOfUsage),
    props: {
      spec,
      specUrl,
      options: restOptions,
      basePath,
    },
  };
}

type HashHistory = ReturnType<typeof UNSAFE_createHashHistory>;
type HashRouterProps = { history: HashHistory; children?: ReactNode };

type RoutedApp = {
  element: ReactElement;
  /** Stops what the router installed on the page; call it when the root unmounts. */
  stopRouting: () => void;
};

function wrapInRouter(
  app: ReactElement,
  router: 'hash' | 'history' | undefined,
  Router: ComponentType<HashRouterProps> = HistoryRouter,
): RoutedApp {
  // hash routing works from file:// and any static host, so it's the default
  if (router === 'history') return { element: app, stopRouting: () => {} };
  const stopRouting = installDeepLinkSeparatorRepair();
  return {
    element: createElement(Router, { history: createDocumentHashHistory() }, app),
    stopRouting,
  };
}

// React keeps mismatched attributes during hydration, so hash hrefs are written in a later update.
function HashRouterAfterHydration({ history, children }: HashRouterProps): ReactElement {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const serverHrefs = useMemo(
    () =>
      Object.assign(Object.create(history) as HashHistory, {
        createHref: (to: To) => (typeof to === 'string' ? to : createPath(to)),
      }),
    [history],
  );
  return createElement(HistoryRouter, { history: hydrated ? history : serverHrefs }, children);
}

function createDocumentHashHistory(): HashHistory {
  const history = UNSAFE_createHashHistory({ v5Compat: true });
  if (document.baseURI.split('#')[0] === window.location.href.split('#')[0]) return history;
  const createHref = history.createHref;
  history.createHref = (to) => new URL(createHref(to), window.location.href).href;
  return history;
}

function requireElement(element: Element | null): Element {
  if (element === null) {
    throw new Error('"element" argument is not provided and <redoc> tag is not found on the page');
  }
  return element;
}

/**
 * True, after a console warning, in a DOM emulator in Node, such as jsdom: the page window's
 * `Event` class is not the global scope's, or the global scope has no `cancelAnimationFrame`.
 * The client reads browser APIs from the global scope.
 */
function skipInDomEmulator(): boolean {
  if (window.Event === globalThis.Event && typeof globalThis.cancelAnimationFrame === 'function') {
    return false;
  }
  console.warn(
    'Redoc did not render: the global scope does not have the browser APIs of the page window, as in jsdom in Node. Render Redoc in a browser, or in a test environment where window is the global scope.',
  );
  return true;
}

/**
 * Renders the docs into the element and returns its root. Under a DOM emulator in Node,
 * such as jsdom, it renders nothing, leaves the element as is and returns an empty root.
 */
export function init(
  specOrSpecUrl: string | Record<string, unknown>,
  options: InitOptions = {},
  element: Element | null = querySelector('redoc'),
): Root {
  const target = requireElement(element);
  if (skipInDomEmulator()) return createRoot(target);
  const { router, typeOfUsage, props } = resolveArgs(specOrSpecUrl, options, target, 'html');
  const releasePrefetch =
    props.specUrl !== undefined && !argValueToBoolean(props.options?.skipBundle, false)
      ? prefetchDefinition(props.specUrl)
      : undefined;

  const app = createElement(
    TypeOfUsageContext.Provider,
    { value: typeOfUsage },
    createElement(RedocStandalone, props),
  );
  const { element: routedApp, stopRouting } = wrapInRouter(app, router);
  const root = createRoot(target);
  root.render(routedApp);
  const unmount = root.unmount.bind(root);
  root.unmount = () => {
    releasePrefetch?.();
    stopRouting();
    unmount();
  };
  return root;
}

// #418/#423: the server pass renders the first entry, the client the entry the URL names
const HYDRATION_MISMATCH =
  /server rendered (HTML|text) didn't match the client|error while hydrating|Minified React error #(418|423)/;

/**
 * Attaches to server-rendered markup instead of replacing it. The spec must be
 * the same pre-bundled document the server pass rendered from. Under a DOM emulator
 * in Node, such as jsdom, it leaves the markup as is.
 */
export async function hydrate(
  specOrSpecUrl: string | Record<string, unknown>,
  options: InitOptions = {},
  element: Element | null = querySelector('redoc'),
): Promise<void> {
  const target = requireElement(element);
  if (skipInDomEmulator()) return;
  const { router, typeOfUsage, props } = resolveArgs(specOrSpecUrl, options, target, 'cli');
  const basePath = props.basePath ?? '/';

  // hydration must render the post-resolution tree, as the server pass does
  const prepared = await prepareApiDocs({ ...props, basePath, convertedDownload: false });

  const telemetryConfig = {
    typeOfUsage,
    ...(isTelemetryDisabled(props.options?.disableTelemetry) ? { disabled: true } : {}),
  };
  const app: ReactElement = (
    <ErrorBoundary scope="root" telemetryConfig={telemetryConfig}>
      <RedoclyApiDocsStandalone
        items={prepared.items}
        store={prepared.store}
        basePath={basePath}
        options={prepared.options}
        logo={logoFromSpec(prepared.document)}
        telemetryConfig={telemetryConfig}
        spec={prepared.document}
        specUrl={props.specUrl}
      />
    </ErrorBoundary>
  );

  // hydrate() hands out no root to unmount, so its routing lasts as long as the page.
  if (target.childElementCount === 0) {
    createRoot(target).render(wrapInRouter(app, router).element);
    return;
  }

  startTransition(() => {
    hydrateRoot(target, wrapInRouter(app, router, HashRouterAfterHydration).element, {
      onRecoverableError: (error, errorInfo) => {
        const message = error instanceof Error ? error.message : String(error);
        if (HYDRATION_MISMATCH.test(message)) {
          return;
        }
        console.error(message, errorInfo);
      },
    });
  });
}

function isUrlLike(value: string): boolean {
  return !value.includes('\n') && /^[^\s]+$/.test(value);
}

/** Auto-initializes when a `<redoc spec-url="...">` tag is present on the page. */
function autoInit(): void {
  const element = querySelector('redoc');
  if (!element) {
    return;
  }
  const specUrl = element.getAttribute('spec-url');
  if (specUrl) {
    init(specUrl, {}, element);
  }
}

if (typeof document !== 'undefined') {
  console.info(
    `\n%c Redoc %c ${pkg.version} %c\n\n%chttps://github.com/Redocly/redoc\n`,
    'background:#0044D4 ; padding: 1px; border-radius: 3px 0 0 3px;  color: #fff; border:1px solid #0044D4',
    'background:#ffffff ; padding: 1px; border:1px solid #0044D4; border-radius: 0 3px 3px 0; color: #0044D4',
    'background:transparent',
    'font-size: 10px; font-style: italic;',
  );
}

autoInit();
