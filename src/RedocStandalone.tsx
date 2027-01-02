import { useContext, useEffect, useMemo, useRef, useState } from 'react';

import type { ReactElement, ReactNode } from 'react';
import type { ApiItem, ApiStore } from './types/store.js';
import type { ApiSpecType } from './types/common.js';
import type { RawApiDocsOptions } from './types/options.js';
import type { MarkdownAdapter } from './contexts/markdownAdapter.js';
import type { RedoclyApiDocsStandaloneProps } from './RedoclyApiDocsStandalone.js';
import type { BuildTimings, RedocTelemetryConfig } from './telemetry/index.js';
import type { ResolvedSpec } from './utils/resolveSpec.js';

import { Loading } from '@redocly/theme/components/Loaders/Loading';

import { RedoclyApiDocsStandalone } from './RedoclyApiDocsStandalone.js';
import { buildItems } from './adapters/build.js';
import { stableStringify } from './adapters/helpers.js';
import { ErrorBoundary } from './components/ErrorBoundary.js';
import { markdocParser } from './components/markdoc/markdocParser.js';
import { TypeOfUsageContext } from './telemetry/TypeOfUsageContext.js';
import { reportDefinitionLoadFailed } from './telemetry/index.js';
import {
  argValueToBoolean,
  isTelemetryDisabled,
  normalizeDownloadUrls,
} from './options/helpers.js';
import { normalizePath } from './utils/url.js';
import { convertedDownloadUrl, convertedFileName, resolveSpec } from './utils/resolveSpec.js';
import { logoFromSpec } from './utils/x-logo.js';
import { apiSpecType } from './types/common.js';

type RedocStandaloneProps = {
  /** Parsed API description object, its JSON or YAML text, or a GraphQL SDL string. */
  spec?: Record<string, unknown> | string;
  /** URL of the API description. Ignored when `spec` is provided. */
  specUrl?: string;
  /**
   * Compared by content after mount: a change rebuilds the docs, an equal new object does not.
   * A change only to function values (`events`, `onDeepLinkClick`, a `scrollYOffset` function)
   * does not rebuild; the latest functions apply from the next rebuild.
   */
  options?: Partial<RawApiDocsOptions>;
  basePath?: string;
  logo?: RedoclyApiDocsStandaloneProps['logo'];
  markdownAdapter?: MarkdownAdapter;
  /** Called after every load or rebuild, with the error when it failed; the latest callback is used. */
  onLoaded?: (error?: Error) => void;
  /** Rendered while the spec is loading. */
  children?: ReactNode;
};

type PreparedApiDocs = {
  items: ApiItem[];
  store: ApiStore;
  options: RawApiDocsOptions;
  specType: ApiSpecType;
  /** Bundled spec, or the raw SDL string for GraphQL. */
  document?: Record<string, unknown> | string;
  timings: BuildTimings;
  /** The `blob:` URL of the converted download that Redoc created; the caller revokes it. */
  createdDownloadUrl?: string;
};

type PrepareInput = Pick<RedocStandaloneProps, 'spec' | 'specUrl' | 'options' | 'basePath'> & {
  convertedDownload?: boolean;
};

type ResolvedApiDocs = {
  source: Pick<RedocStandaloneProps, 'spec' | 'specUrl'>;
  resolved: ResolvedSpec;
  resolveSpecMs: number;
};

async function resolveApiDocs(
  source: ResolvedApiDocs['source'],
  skipBundle: boolean,
): Promise<ResolvedApiDocs> {
  const resolveStart = performance.now();
  const resolved = await resolveSpec({ ...source, skipBundle });
  return {
    source,
    resolved,
    resolveSpecMs: Math.round(performance.now() - resolveStart),
  };
}

/**
 * Resolves the spec and builds the item model. `convertedDownload: false` keeps the default
 * download on `specUrl` for an AsyncAPI 2.x source instead of a `blob:` URL of the converted
 * document, which a server pass cannot create; the caller revokes `createdDownloadUrl`.
 */
async function prepareApiDocs({ spec, specUrl, ...input }: PrepareInput): Promise<PreparedApiDocs> {
  const skipBundle = argValueToBoolean(input.options?.skipBundle, false);
  return buildApiDocs(await resolveApiDocs({ spec, specUrl }, skipBundle), input);
}

async function buildApiDocs(
  { source: { spec, specUrl }, resolved, resolveSpecMs }: ResolvedApiDocs,
  {
    options = {},
    basePath = '/',
    convertedDownload = true,
  }: Omit<PrepareInput, 'spec' | 'specUrl'>,
): Promise<PreparedApiDocs> {
  const usesDefaultDownload =
    spec === undefined &&
    specUrl !== undefined &&
    normalizeDownloadUrls(options.downloadUrls ?? [], resolved.type).length === 0;
  const convertedUrl =
    usesDefaultDownload &&
    convertedDownload &&
    resolved.convertedFrom &&
    resolved.type === apiSpecType.ASYNCAPI
      ? convertedDownloadUrl(resolved.document)
      : undefined;
  const downloadUrls =
    usesDefaultDownload && specUrl !== undefined
      ? [
          convertedUrl
            ? { url: convertedUrl, title: convertedFileName(specUrl) }
            : {
                url:
                  typeof document === 'undefined'
                    ? specUrl
                    : new URL(specUrl, document.baseURI).href,
              },
        ]
      : options.downloadUrls;

  const mergedOptions = {
    ...options,
    downloadUrls,
    specType: resolved.type,
    metadata: { ...options.metadata, type: resolved.type },
  } as RawApiDocsOptions;

  const buildStart = performance.now();
  const { items, store } = await buildItems({
    type: resolved.type,
    document: resolved.document,
    options: mergedOptions,
    basePath: normalizePath(basePath),
    markdownParser: markdocParser,
  } as Parameters<typeof buildItems>[0]);
  const buildItemsMs = Math.round(performance.now() - buildStart);

  return {
    items,
    store: { ...store, convertedFrom: resolved.convertedFrom },
    options: mergedOptions,
    specType: resolved.type,
    timings: { resolveSpecMs, buildItemsMs },
    createdDownloadUrl: convertedUrl,
    document:
      resolved.type === apiSpecType.GRAPHQL
        ? resolved.sdl
        : (resolved.document as Record<string, unknown>),
  };
}

type Resolution = ResolvedApiDocs & { skipBundle: boolean; startedAt: number };

type LoadCallbacks = {
  onLoaded: RedocStandaloneProps['onLoaded'];
  telemetryConfig: Partial<RedocTelemetryConfig>;
  buildOptions: Partial<RawApiDocsOptions>;
};

function reportLoadFailure(
  err: Error,
  { spec, specUrl }: ResolvedApiDocs['source'],
  startedAt: number,
  { onLoaded, telemetryConfig }: LoadCallbacks,
): void {
  onLoaded?.(err);
  reportDefinitionLoadFailed(err, {
    source: spec !== undefined ? 'inline' : 'url',
    durationMs: Math.round(performance.now() - startedAt),
    specUrl,
    telemetryConfig,
  });
}

/** Loads and bundles the spec, builds the item model, and renders `RedoclyApiDocsStandalone`. */
const RedocStandalone = ({
  spec,
  specUrl,
  options,
  basePath = '/',
  logo,
  markdownAdapter,
  onLoaded,
  children,
}: RedocStandaloneProps): ReactElement | null => {
  const [resolution, setResolution] = useState<Resolution | null>(null);
  const [prepared, setPrepared] = useState<PreparedApiDocs | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const typeOfUsage = useContext(TypeOfUsageContext);
  const disableTelemetry = isTelemetryDisabled(options?.disableTelemetry);
  const telemetryConfig = useMemo(
    () => ({
      ...(typeOfUsage ? { typeOfUsage } : {}),
      ...(disableTelemetry ? { disabled: true } : {}),
    }),
    [typeOfUsage, disableTelemetry],
  );
  // The opt-out stays live through telemetryConfig; a copy frozen in the prepared options would outlive it.
  // scrollContainer is a DOM target (often carrying React Fiber/Props keys and mounting after
  // load), like disableTelemetry it is applied live to the rendered docs rather than baked
  // into `buildItems` options (serializing a mounted element recurses through Fiber fields).
  const buildOptions = {
    ...options,
    disableTelemetry: undefined,
    scrollContainer: undefined,
  };
  const buildOptionsKey = stableStringify(buildOptions);
  const latest = useRef<LoadCallbacks>({ onLoaded, telemetryConfig, buildOptions });
  useEffect(() => {
    latest.current = { onLoaded, telemetryConfig, buildOptions };
  });
  const builtFrom = useRef<Resolution | null>(null);
  const skipBundle = argValueToBoolean(options?.skipBundle, false);
  const currentResolution =
    resolution &&
    resolution.source.spec === spec &&
    resolution.source.specUrl === specUrl &&
    resolution.skipBundle === skipBundle
      ? resolution
      : null;

  useEffect(() => {
    let cancelled = false;
    const startedAt = performance.now();
    setResolution(null);
    setPrepared(null);
    setError(null);

    resolveApiDocs({ spec, specUrl }, skipBundle)
      .then((result) => {
        if (!cancelled) setResolution({ ...result, skipBundle, startedAt });
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setError(err);
        reportLoadFailure(err, { spec, specUrl }, startedAt, latest.current);
      });

    return () => {
      cancelled = true;
    };
  }, [spec, specUrl, skipBundle]);

  useEffect(() => {
    if (!currentResolution) return;
    const resolution = currentResolution;
    let cancelled = false;
    const startedAt = builtFrom.current === resolution ? performance.now() : resolution.startedAt;
    builtFrom.current = resolution;
    setError(null);

    buildApiDocs(resolution, { options: latest.current.buildOptions, basePath })
      .then((result) => {
        if (cancelled) {
          if (result.createdDownloadUrl) URL.revokeObjectURL(result.createdDownloadUrl);
          return;
        }
        setPrepared(result);
        latest.current.onLoaded?.();
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setError(err);
        reportLoadFailure(err, resolution.source, startedAt, latest.current);
      });

    return () => {
      cancelled = true;
    };
  }, [currentResolution, buildOptionsKey, basePath]);

  useEffect(() => {
    const url = prepared?.createdDownloadUrl;
    if (!url) return;
    return () => URL.revokeObjectURL(url);
  }, [prepared]);

  const scrollContainerOption = options?.scrollContainer;
  const renderedOptions = useMemo(() => {
    if (!prepared) return null;
    return { ...prepared.options, scrollContainer: scrollContainerOption };
  }, [prepared, scrollContainerOption]);

  if (error) {
    return (
      <div role="alert" style={{ padding: '1em', fontFamily: 'monospace', color: '#e53e3e' }}>
        Failed to load API description: {error.message}
      </div>
    );
  }

  if (!prepared) {
    if (children !== undefined) {
      return <>{children}</>;
    }
    return argValueToBoolean(options?.hideLoading, false) ? null : (
      <Loading color="--loading-spinner-color" />
    );
  }

  return (
    <ErrorBoundary scope="root" telemetryConfig={telemetryConfig}>
      <RedoclyApiDocsStandalone
        items={prepared.items}
        store={prepared.store}
        basePath={basePath}
        options={renderedOptions ?? prepared.options}
        logo={logo ?? logoFromSpec(prepared.document)}
        markdownAdapter={markdownAdapter}
        telemetryConfig={telemetryConfig}
        spec={prepared.document}
        specUrl={specUrl}
        buildTimings={prepared.timings}
      />
    </ErrorBoundary>
  );
};

export { RedocStandalone, prepareApiDocs };
export type { RedocStandaloneProps };
export default RedocStandalone;
