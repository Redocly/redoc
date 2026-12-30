import { createEmptyRedoclyConfig } from '@redocly/openapi-core/lib/bundle-oas';
import {
  BaseResolver,
  bundle,
  detectSpec,
  isSupportedExtension,
  parseYaml,
  readFileFromUrl,
  Source,
  YamlParseError,
  type Document,
} from '@redocly/openapi-core';

import type { RedocConfig } from '@redocly/config';
import type { OpenAPIDefinition, ParsedDocument } from '../types/openapi.js';

import { IS_BROWSER } from '@redocly/theme/core/utils/dom';

import { bundleChangesNothing } from './bundleChangesNothing.js';
import { fetchDefinition, resolveDefinitionRef } from './definitionRequest.js';
import { DefinitionLoadError, errorMessage } from './definitionLoadError.js';
import { reportError } from '../telemetry/reportError.js';

const JSON_START_PATTERN = /^\s*[[{]/;

/**
 * Parses a root document that starts like JSON with `JSON.parse`, the rest with the YAML parser.
 * In the browser, every reference is a URL and every document is read with the configured fetch.
 */
class DefinitionResolver extends BaseResolver {
  /** The error of each document that the browser could not request, by URL. */
  readonly failedRequests = new Map<string, unknown>();

  resolveExternalRef(base: string | null, ref: string): string {
    return IS_BROWSER && base
      ? resolveDefinitionRef(base, ref)
      : super.resolveExternalRef(base, ref);
  }

  async loadExternalRef(absoluteRef: string): Promise<Source> {
    if (!IS_BROWSER) return super.loadExternalRef(absoluteRef);
    // `resolveDefinitionRef` keeps a ref relative when its document URL cannot be a base;
    // `fetch` would resolve it against the page instead.
    try {
      new URL(absoluteRef);
    } catch {
      throw new Error(`Cannot resolve ${absoluteRef}: its document URL cannot be a base URL`);
    }
    try {
      const { body, mimeType } = await readFileFromUrl(absoluteRef, this.config.http);
      return new Source(absoluteRef, body, mimeType);
    } catch (error) {
      this.failedRequests.set(absoluteRef, error);
      throw error;
    }
  }

  parseDocument(source: Source, isRoot = false): Document {
    if (isRoot && JSON_START_PATTERN.test(source.body)) {
      try {
        return { source, parsed: JSON.parse(source.body) };
      } catch {
        return this.parseYamlDocument(source, isRoot);
      }
    }
    return this.parseYamlDocument(source, isRoot);
  }

  private parseYamlDocument(source: Source, isRoot: boolean): Document {
    if (!IS_BROWSER) return super.parseDocument(source, isRoot);
    // `super.parseDocument` calls `URL.canParse`, which Chrome 109 does not have.
    const { absoluteRef, body, mimeType } = source;
    const isYaml =
      isRoot ||
      isSupportedExtension(new URL(absoluteRef).pathname) ||
      /json|yaml|openapi/.test(mimeType ?? '');
    if (!isYaml) return { source, parsed: body };
    try {
      return { source, parsed: parseYaml(body, { filename: absoluteRef }) };
    } catch (error) {
      throw new YamlParseError(error as Error, source);
    }
  }
}

export async function loadOpenapiConfig(): Promise<RedocConfig> {
  try {
    const config = createEmptyRedoclyConfig();
    return (config?.resolvedConfig.openapi || {}) as RedocConfig;
  } catch {
    return {};
  }
}

export async function loadAndBundleDefinition(
  specUrlOrObject: Record<string, unknown> | string,
): Promise<OpenAPIDefinition> {
  const config = createEmptyRedoclyConfig();

  const bundleOpts: Parameters<typeof bundle>[0] = {
    config,
    base: IS_BROWSER
      ? document.baseURI || window.location.href
      : typeof (globalThis as unknown as { process: { cwd: () => string } }).process !== 'undefined'
        ? (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
        : '',
  };

  let lastStatus: number | undefined;
  if (IS_BROWSER) {
    const trackedFetch = async (url: string, init?: RequestInit): Promise<Response> => {
      lastStatus = undefined;
      const response = await fetchDefinition(url, init);
      lastStatus = response.status;
      return response;
    };
    config.resolve.http.customFetch = trackedFetch as typeof config.resolve.http.customFetch;
  }

  // Shared with the bundle, so the fallback below reads the already-fetched root document.
  const externalRefResolver = new DefinitionResolver(config.resolve);
  bundleOpts.externalRefResolver = externalRefResolver;

  if (typeof specUrlOrObject === 'object' && specUrlOrObject !== null) {
    // Relative $refs in an inline spec resolve against the page; with an empty ref openapi-core
    // falls back to `process.cwd()`, which does not exist in the browser.
    const absoluteRef = (IS_BROWSER && bundleOpts.base) || '';
    bundleOpts.doc = createParsedDocument(specUrlOrObject, absoluteRef) as unknown as Document;
  } else {
    bundleOpts.ref = specUrlOrObject;
  }

  let parsed: ParsedDocument;
  try {
    const root = await readRoot(bundleOpts, externalRefResolver);
    if (root instanceof Error) throw root;
    if (bundleChangesNothing(root.parsed, detectSpec(root.parsed), config)) {
      return root.parsed as ParsedDocument;
    }
    ({
      bundle: { parsed },
    } = (await bundle(bundleOpts)) as { bundle: { parsed: ParsedDocument } });
  } catch (error) {
    const message = errorMessage(error);
    const stage =
      lastStatus !== undefined && lastStatus >= 400
        ? 'fetch'
        : error instanceof YamlParseError
          ? 'parse'
          : 'bundle';
    const unbundled =
      stage === 'bundle' ? await readUnbundled(bundleOpts, externalRefResolver) : undefined;
    if (unbundled === undefined) throw new DefinitionLoadError(stage, message, lastStatus);
    reportError(
      'bundleDocument',
      error,
      'Could not bundle the API description; rendering it as is',
    );
    parsed = unbundled;
  }

  for (const [url, error] of externalRefResolver.failedRequests) {
    reportError('loadExternalRef', error, `Could not load ${url}`);
  }
  return parsed;
}

// The root document as parsed, when it parsed into a supported description: external `$ref`s
// stay unresolved.
async function readUnbundled(
  opts: Parameters<typeof bundle>[0],
  resolver: BaseResolver,
): Promise<ParsedDocument | undefined> {
  const document = await readRoot(opts, resolver);
  if (document instanceof Error) return undefined;
  try {
    detectSpec(document.parsed);
  } catch {
    return undefined;
  }
  return document.parsed as ParsedDocument;
}

/** The root document `bundle()` starts from, read once per resolver. */
async function readRoot(
  opts: Parameters<typeof bundle>[0],
  resolver: BaseResolver,
): Promise<Document | Error> {
  return opts.doc ?? resolver.resolveDocument(opts.base ?? null, opts.ref as string, true);
}

function createParsedDocument(specUrlOrObject: Record<string, unknown>, absoluteRef: string) {
  return {
    source: { absoluteRef },
    parsed: specUrlOrObject,
  };
}
