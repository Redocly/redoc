import { LayoutVariant, type RedocConfig } from '@redocly/config';

import type { ApiSpecType } from '../types/common.js';
import type {
  ApiDocsOptions,
  GrpcProtocol,
  RawApiDocsOptions,
  ScrollContainerOption,
} from '../types/options.js';
import type { CodeSamplesConfig } from '../types/code-samples-config.js';

import { apiSpecType } from '../types/common.js';
import { DEFAULT_LAYOUT } from './constants.js';
import { DEFAULT_LANGUAGES, getLangKey } from '../utils/languages.js';
import { isRecord } from '../utils/is-record.js';

export function argValueToBoolean(val?: string | boolean, defaultValue?: boolean): boolean {
  if (val === undefined) {
    return defaultValue ?? false;
  }
  if (typeof val === 'string') {
    return val !== 'false';
  }
  return val;
}

export function isTelemetryDisabled(value: unknown): boolean {
  return value === true || String(value) === 'true';
}

export function argValueToNumber(value: number | string | undefined, defaultValue = 0): number {
  if (typeof value === 'string') {
    return parseInt(value, 10);
  }
  if (typeof value === 'number') {
    return value;
  }
  return defaultValue;
}

export function argValueToInt(value: number | string | undefined, defaultValue = 0): number {
  if (typeof value === 'string') {
    return parseInt(value, 10);
  }
  if (typeof value === 'number') {
    return Math.ceil(value);
  }
  return defaultValue;
}

export function argValueToExpandLevel(
  value?: number | string | undefined,
  defaultValue?: number,
): number | undefined {
  if (value === undefined) return defaultValue;
  if (value === 'all') return Infinity;
  return argValueToInt(value, defaultValue);
}

export function normalizePath(path: string): string {
  let p = path;
  if (p.length > 1 && p.endsWith('/')) {
    p = p.slice(0, -1);
  }
  if (!p.startsWith('/')) {
    p = '/' + p;
  }
  return p;
}

export function normalizeShowExtensions(value: RedocConfig['showExtensions']): string[] | boolean {
  if (typeof value === 'undefined') {
    return false;
  }
  if (value === '') {
    return true;
  }
  if (typeof value !== 'string') {
    return value;
  }
  switch (value) {
    case 'true':
      return true;
    case 'false':
      return false;
    default:
      return value
        .split(',')
        .map((ext) => ext.trim())
        .filter(Boolean);
  }
}

function isNumeric(value: string): boolean {
  return /^-?\d+(\.\d+)?$/.test(value);
}

/** Normalize scrollYOffset for OpenAPI options. Safe for SSR: no DOM (querySelector). */
export function normalizeScrollYOffset(value: RedocConfig['scrollYOffset']): () => number {
  if (typeof value === 'number') {
    return () => value;
  }
  if (typeof value === 'string' && isNumeric(value)) {
    return () => parseFloat(value);
  }
  if (typeof value === 'function') {
    return () => {
      try {
        const res = value();
        return typeof res === 'number' ? res : 0;
      } catch (error) {
        console.warn('Using 0 for "scrollYOffset": the function threw an error:', error);
        return 0;
      }
    };
  }
  return () => 0;
}

/** Normalize scrollContainer lazily for OpenAPI options. Safe for SSR: no DOM (querySelector). */
export function normalizeScrollContainer(
  value: ScrollContainerOption | undefined,
): (() => HTMLElement | null) | undefined {
  if (!value) return undefined;
  if (typeof value === 'function') {
    return () => {
      try {
        return value() ?? null;
      } catch (error) {
        console.warn('Using window for "scrollContainer": the function threw an error:', error);
        return null;
      }
    };
  }
  if (typeof value !== 'string') {
    const element = value;
    return () => element;
  }
  if (value.trim() === '') return undefined;
  return () => {
    if (typeof document === 'undefined') return null;
    try {
      return document.querySelector<HTMLElement>(value);
    } catch (error) {
      console.warn('Using window for "scrollContainer": invalid selector:', value, error);
      return null;
    }
  };
}

export function normalizeCodeSamples(value?: RedocConfig['codeSamples']): CodeSamplesConfig {
  const config = typeof value === 'object' && value !== null ? value : {};
  const configured =
    config.languages ??
    DEFAULT_LANGUAGES.map(({ label }): { lang: string; label?: string } => ({ lang: label }));
  return {
    ...config,
    // oxlint-disable-next-line oxc/no-map-spread -- must not mutate the caller's options
    languages: configured.map((entry) => ({
      ...entry,
      key: getLangKey(entry),
      label: entry.label ?? entry.lang,
    })),
  };
}

export function normalizeIgnoreNamedSchemas(
  value: RawApiDocsOptions['ignoreNamedSchemas'],
): string[] {
  if (Array.isArray(value)) {
    return value;
  }
  if (typeof value === 'string') {
    return value.split(',').map((s) => s.trim());
  }
  return [];
}

export function normalizeDownloadUrls(
  downloadUrls: unknown,
  type: ApiSpecType,
): { title: string; url: string }[] {
  const entries = parseListOption(downloadUrls, 'downloadUrls').map((entry) =>
    typeof entry === 'string' ? { url: entry } : entry,
  );
  const valid = entries.filter(hasStringUrl);
  if (valid.length !== entries.length) {
    console.warn('Ignoring "downloadUrls" entries without a string "url":', downloadUrls);
  }
  // oxlint-disable-next-line oxc/no-map-spread -- must not mutate the caller's options
  return valid.map((url) => ({
    ...url,
    title: typeof url.title === 'string' ? url.title : getFileNameFromUrl(url.url, type),
  }));
}

export function normalizeServers(
  servers: unknown,
): NonNullable<RawApiDocsOptions['servers']> | undefined {
  const entries = parseListOption(servers, 'servers');
  const valid = entries.filter(hasStringUrl);
  if (valid.length !== entries.length) {
    console.warn('Ignoring "servers" entries without a string "url":', servers);
  }
  const copies = valid.map(({ url, description }) =>
    typeof description === 'string' ? { url, description } : { url },
  );
  return copies.length > 0 ? copies : undefined;
}

const GRPC_PROTOCOLS: readonly unknown[] = ['connect', 'grpc', 'grpc-web'] satisfies GrpcProtocol[];

export function normalizeGrpcProtocols(value: unknown): ApiDocsOptions['protocols'] {
  const list = typeof value === 'string' ? value.split(',').map((entry) => entry.trim()) : value;
  const entries: unknown[] = Array.isArray(list) ? list : [];
  const known = entries.filter((entry): entry is GrpcProtocol => GRPC_PROTOCOLS.includes(entry));
  if (known.length !== entries.length) {
    console.warn('Ignoring unknown "protocols" entries:', value);
  }
  return known.length > 0 ? [...new Set(known)] : undefined;
}

export function normalizeGrpcHeaders(value: unknown): ApiDocsOptions['headers'] {
  if (Array.isArray(value)) return value;
  if (value !== undefined && value !== null) {
    console.warn('Ignoring "headers": expected an array of { name, ... }:', value);
  }
  return undefined;
}

function hasStringUrl(entry: unknown): entry is { url: string; [key: string]: unknown } {
  return (
    typeof entry === 'object' && entry !== null && 'url' in entry && typeof entry.url === 'string'
  );
}

function parseListOption(value: unknown, name: string): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    if (!/^[[{]/.test(trimmed)) return [{ url: trimmed }];
    try {
      return parseListOption(JSON.parse(trimmed), name);
    } catch {
      console.warn(`Ignoring "${name}": not valid JSON:`, value);
      return [];
    }
  }
  if (typeof value === 'object' && value !== null) return [value];
  if (value !== undefined && value !== null) {
    console.warn(`Ignoring "${name}": expected an array of { url, ... }:`, value);
  }
  return [];
}

const DOWNLOAD_FILE_EXTENSIONS = ['yaml', 'json', 'gql', 'graphql', '.proto'];

function getFileNameFromUrl(url: string, type: ApiSpecType): string {
  const filename = url
    .split('?')[0]
    .split(/[\\/]/) // handle backslash for Windows system
    .pop();

  if (filename && DOWNLOAD_FILE_EXTENSIONS.some((ext) => filename.includes(ext))) {
    return filename;
  }

  switch (type) {
    case apiSpecType.OPENAPI:
      return 'openapi.yaml';
    case apiSpecType.ASYNCAPI:
      return 'asyncapi.yaml';
    case apiSpecType.GRAPHQL:
      return 'graphql.gql';
    case apiSpecType.GRPC:
      return 'grpc.proto';
    default:
      return 'description.json';
  }
}

export function normalizeNavigation(value: unknown): ApiDocsOptions['navigation'] {
  let navigation = value;
  if (typeof value === 'string') {
    try {
      navigation = JSON.parse(value);
    } catch {
      console.warn('Ignoring "navigation": not valid JSON:', value);
    }
  }
  const actions = isRecord(navigation) && isRecord(navigation.actions) ? navigation.actions : {};
  return {
    actions: {
      ...(typeof actions.hide === 'boolean' && { hide: actions.hide }),
      ...(Array.isArray(actions.items) && {
        items: actions.items.filter((item): item is string => typeof item === 'string'),
      }),
    },
  };
}

export function normalizeLayout(layout: RawApiDocsOptions['layout']): LayoutVariant {
  if (layout === undefined) {
    return DEFAULT_LAYOUT;
  }
  if (layout === LayoutVariant.STACKED) {
    return LayoutVariant.STACKED;
  }
  return LayoutVariant.THREE_PANEL;
}
