import { MediaTypes } from '../constants/openapi.js';

const SEQUENTIAL_MEDIA_TYPES: ReadonlySet<string> = new Set([
  MediaTypes.JSONL,
  MediaTypes.NDJSON,
  MediaTypes.JSON_SEQ,
  MediaTypes.EVENT_STREAM,
  MediaTypes.MULTIPART_MIXED,
]);

export function mediaTypeEssence(contentType: string): string {
  return contentType.split(';')[0].trim().toLowerCase();
}

export function matchesMediaTypeRange(contentType: string, range: string): boolean {
  const type = mediaTypeEssence(contentType);
  const pattern = mediaTypeEssence(range);
  if (pattern === '*/*' || pattern === type) return true;
  return pattern.endsWith('/*') && type.startsWith(pattern.slice(0, -1));
}

export function isPositionalMultipartMediaType(contentType: string | undefined): boolean {
  if (!contentType) return false;
  const essence = mediaTypeEssence(contentType);
  return essence.startsWith('multipart/') && essence !== MediaTypes.MULTIPART;
}

export function isSequentialMediaType(contentType: string | undefined): boolean {
  if (!contentType) return false;
  return (
    SEQUENTIAL_MEDIA_TYPES.has(mediaTypeEssence(contentType)) ||
    isPositionalMultipartMediaType(contentType)
  );
}

export function usesItemSchema(media: { schema?: unknown; itemSchema?: unknown }): boolean {
  return media.schema === undefined && media.itemSchema !== undefined;
}

export function isJsonLikeMediaType(contentType: string | undefined): boolean {
  if (!contentType) return false;
  return contentType.search(/json/i) !== -1;
}

export function langFromMime(contentType: string | undefined): string {
  if (!contentType) return 'clike';

  const normalized = contentType.toLowerCase();

  if (mediaTypeEssence(normalized).includes('xml')) return 'xml';
  if (normalized.includes('application/json-seq')) return 'json-seq';
  if (normalized.includes('application/jsonl') || normalized.includes('application/x-ndjson')) {
    return 'jsonl';
  }
  if (mediaTypeEssence(normalized).startsWith('multipart/')) return 'multipart-mixed';
  if (normalized.includes('text/event-stream')) return 'yaml';
  if (mediaTypeEssence(normalized).includes('yaml')) return 'yaml';
  if (isCsvMediaType(normalized)) return 'text';
  if (normalized.includes('json')) return 'json';

  return 'clike';
}

export function normalizeLanguageForHighlight(language: string | undefined): string {
  if (!language) return 'clike';

  const normalized = language.toLowerCase();
  if (normalized.includes('/')) {
    return langFromMime(normalized);
  }

  return normalized;
}

export function isFormUrlEncodedMediaType(contentType: string | undefined): boolean {
  return !!contentType && contentType.toLowerCase().includes(MediaTypes.URL_ENCODED);
}

const CSV_SUBTYPES: ReadonlySet<string> = new Set(['csv', 'x-csv', 'comma-separated-values']);

export function isCsvMediaType(contentType: string | undefined): boolean {
  if (!contentType) return false;
  const subtype = contentType.toLowerCase().split(';')[0].trim().split('/')[1] ?? '';
  return CSV_SUBTYPES.has(subtype) || subtype.endsWith('+csv');
}
