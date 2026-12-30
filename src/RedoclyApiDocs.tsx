import { memo, useEffect, type ReactElement } from 'react';
import { useAtomValue } from 'jotai';
import type { LayoutVariant } from '@redocly/config';

import type { ApiItem, ApiStore } from './types/store.js';
import type { RawApiDocsOptions } from './types/options.js';
import {
  type MarkdownAdapter,
  MarkdownAdapterProvider,
  useProvidedMarkdownAdapterCheck,
} from './contexts/markdownAdapter.js';
import {
  type InitialTelemetryContext,
  type RedocTelemetryConfig,
  sendBuildErrors,
  sendErrorTelemetry,
  setErrorSender,
  TelemetryContext,
  useRedocTelemetryInstance,
} from './telemetry/index.js';

import { LinkIconSymbol } from '@redocly/theme/icons/LinkIcon/LinkIconSymbol';

import { storeAtom } from './jotai/store.js';
import { routeIndexAtom } from './jotai/routes.js';
import { useVisitedChannelsTracker } from './hooks/useVisitedChannelsTracker.js';
import { useRouterHashBridge } from './hooks/useRouterHashBridge.js';
import { useRouterRootHrefTracker } from './hooks/useRouterRootHref.js';
import { useScrollSpyUrlSync } from './hooks/useScrollSpyUrlSync.js';
import { usePageTelemetry } from './hooks/usePageTelemetry.js';
import { EntryPage } from './pages/EntryPage.js';
import { ErrorBoundary } from './components/ErrorBoundary.js';
import { GlobalStyle } from './components/GlobalStyle.js';
import { compose } from './utils/compose.js';
import { isTelemetryDisabled } from './options/helpers.js';
import { withRouter } from './hoc/withRouter.js';
import { withStoreProvider } from './hoc/withStoreProvider.js';

type RedoclyApiDocsInnerProps = {
  basePath: string;
  markdownAdapter: MarkdownAdapter;
  options?: RawApiDocsOptions;
  telemetryConfig?: Partial<RedocTelemetryConfig>;
  initialTelemetry?: InitialTelemetryContext;
};

type RedoclyApiDocsProps = RedoclyApiDocsInnerProps & {
  items: ApiItem[];
  store: ApiStore;
  options: RawApiDocsOptions;
  layout?: LayoutVariant;
};

const RedoclyApiDocsComponent = (props: RedoclyApiDocsInnerProps): ReactElement => {
  const { basePath, markdownAdapter, telemetryConfig, initialTelemetry } = props;
  const disableTelemetry = isTelemetryDisabled(props.options?.disableTelemetry);
  const telemetry = useRedocTelemetryInstance({
    ...telemetryConfig,
    ...(disableTelemetry ? { disabled: true } : {}),
  });
  const { buildErrors } = useAtomValue(storeAtom);
  useEffect(() => {
    const unmount = setErrorSender(({ id, error }) => sendErrorTelemetry(telemetry, id, error));
    sendBuildErrors(telemetry, buildErrors);
    return unmount;
  }, [telemetry, buildErrors]);
  return (
    <MarkdownAdapterProvider value={markdownAdapter}>
      <TelemetryContext.Provider value={telemetry}>
        <RouterSubscribers initialTelemetry={initialTelemetry} />
        <RedoclyApiDocsBody basePath={basePath} />
      </TelemetryContext.Provider>
    </MarkdownAdapterProvider>
  );
};

/** Mounts the root-level singleton `useLocation()` subscribers so per-item
 *  components never subscribe to the router directly. */
function RouterSubscribers({
  initialTelemetry,
}: {
  initialTelemetry?: InitialTelemetryContext;
}): null {
  const routeIndex = useAtomValue(routeIndexAtom);
  useVisitedChannelsTracker();
  useRouterHashBridge();
  useScrollSpyUrlSync();
  usePageTelemetry(routeIndex, initialTelemetry);
  useRouterRootHrefTracker();
  return null;
}

const RedoclyApiDocsBody = ({ basePath }: { basePath: string }): ReactElement => {
  return (
    <>
      {/* Outside the boundary: a page crash must not unmount the global styles
          that the surrounding layout (e.g. the standalone sidebar) depends on. */}
      <GlobalStyle />
      {/* One copy of the link icon drawing that every deep link anchor on the page refers to. */}
      <LinkIconSymbol />
      <ErrorBoundary>
        <MarkdownAdapterCheck />
        <EntryPage basePath={basePath} />
      </ErrorBoundary>
    </>
  );
};

function MarkdownAdapterCheck(): null {
  useProvidedMarkdownAdapterCheck();
  return null;
}

const RedoclyApiDocs = compose(withStoreProvider, withRouter, memo)(RedoclyApiDocsComponent);

export { RedoclyApiDocs, RedoclyApiDocsComponent };
export type { RedoclyApiDocsProps };
