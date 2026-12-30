import type {
  OpenAPIEncoding,
  OpenAPIExample,
  OpenAPIHeader,
  OpenAPIMediaType,
} from '../../../types/openapi.js';
import type { FormFieldEncoding } from '../../../utils/form-urlencoded.js';

import { MediaTypes } from '../../../constants/openapi.js';
import { declaredPartType } from '../../../utils/form-part-schema.js';
import { hasSerializationStyle, pickFormEncoding } from '../../../utils/form-urlencoded.js';
import {
  isFormUrlEncodedMediaType,
  isPositionalMultipartMediaType,
  mediaTypeEssence,
} from '../../../utils/media-type.js';
import { parameterValue } from '../../../utils/serialize-parameter.js';
import { isRecord, resolveRef, resolveRefOrValue } from '../../helpers.js';
import { resolveOpenApiExampleValue } from '../resolve-openapi-example-value.js';

const CLIENT_PART_HEADERS = new Set(['content-type', 'content-disposition']);

const CONTENT_TYPE_HEADER = new Set(['content-type']);

/** How deep the samples nest multipart parts in parts. */
export const NESTING_LIMIT = 4;

type PositionalSource = Pick<OpenAPIMediaType, 'prefixEncoding' | 'itemEncoding'>;

export function pickStoredFormEncoding(
  mediaType: string,
  media: OpenAPIMediaType,
  doc: Record<string, unknown>,
): Record<string, FormFieldEncoding> | undefined {
  if (isFormUrlEncodedMediaType(mediaType)) {
    return withXmlNames(pickFormEncoding(media.encoding), media.schema, doc);
  }
  return positionalKind(mediaType) === 'form-data'
    ? pickFormFieldEncoding(mediaType, media.encoding, doc, media.schema)
    : undefined;
}

export function pickFormFieldEncoding(
  mediaType: string,
  encoding: OpenAPIMediaType['encoding'],
  doc: Record<string, unknown> = {},
  schema?: unknown,
  depth = 0,
): Record<string, FormFieldEncoding> | undefined {
  const isMultipart = mediaType.toLowerCase().includes(MediaTypes.MULTIPART);
  if (!encoding || (!isMultipart && !isFormUrlEncodedMediaType(mediaType))) return undefined;
  const serializes = !isMultipart || !isOpenApi30(doc.openapi);

  const picked: Record<string, FormFieldEncoding> = {};
  for (const [field, raw] of Object.entries(encoding)) {
    if (!raw || typeof raw !== 'object') continue;
    const contentType = typeof raw.contentType === 'string' ? raw.contentType : undefined;
    const headers = isMultipart ? pickHeaderSamples(raw.headers, doc) : undefined;
    const fileName = isMultipart ? dispositionOf(raw.headers, doc).fileName : undefined;
    const serialization: OpenAPIEncoding = serializes ? raw : {};
    const fields: FormFieldEncoding = {
      ...(typeof serialization.style === 'string' && { style: serialization.style }),
      ...(typeof serialization.explode === 'boolean' && { explode: serialization.explode }),
      ...(typeof serialization.allowReserved === 'boolean' && {
        allowReserved: serialization.allowReserved,
      }),
      ...(contentType !== undefined && { contentType }),
      ...(headers && { headers }),
      ...(fileName && { fileName }),
    };
    const entry =
      isMultipart && depth < NESTING_LIMIT && !hasSerializationStyle(fields)
        ? { ...fields, ...nestedEncodings(contentType, raw, doc, depth + 1) }
        : fields;
    if (Object.keys(entry).length > 0) picked[field] = entry;
  }

  if (Object.keys(picked).length === 0) return undefined;
  return isMultipart ? picked : withXmlNames(picked, schema, doc);
}

function isOpenApi30(openapi: unknown): boolean {
  return /^3\.0(?:\.|$)/.test(String(openapi ?? ''));
}

function nestedEncodings(
  contentType: string | undefined,
  raw: OpenAPIEncoding,
  doc: Record<string, unknown>,
  depth: number,
): Pick<FormFieldEncoding, 'encoding' | 'prefixEncoding' | 'itemEncoding'> | undefined {
  const declared = declaredPartType(contentType);
  if (!declared) return undefined;
  const kind = positionalKind(declared);
  const byName = pickFormFieldEncoding(declared, raw.encoding, doc, undefined, depth);
  return {
    ...(kind && positionalEntries(raw, doc, kind === 'form-data', depth)),
    ...(byName && { encoding: byName }),
  };
}

export function pickPositionalEncoding(
  mediaType: string,
  media: PositionalSource,
  doc: Record<string, unknown> = {},
): Pick<FormFieldEncoding, 'prefixEncoding' | 'itemEncoding'> | undefined {
  const kind = positionalKind(mediaType);
  if (!kind) return undefined;
  return positionalEntries(media, doc, kind === 'form-data', 0);
}

function positionalKind(mediaType: string): 'mixed' | 'form-data' | undefined {
  if (isPositionalMultipartMediaType(mediaType)) return 'mixed';
  if (mediaTypeEssence(mediaType) === MediaTypes.MULTIPART) return 'form-data';
  return undefined;
}

function positionalEntries(
  source: PositionalSource,
  doc: Record<string, unknown>,
  named: boolean,
  depth: number,
): Pick<FormFieldEncoding, 'prefixEncoding' | 'itemEncoding'> | undefined {
  const prefix = Array.isArray(source.prefixEncoding)
    ? source.prefixEncoding.map((raw) => pickPartEncoding(raw, doc, named, depth))
    : undefined;
  const item = isRecord(source.itemEncoding)
    ? pickPartEncoding(source.itemEncoding, doc, named, depth)
    : undefined;
  if (!prefix?.length && !item) return undefined;
  return {
    ...(prefix?.length && { prefixEncoding: prefix }),
    ...(item && { itemEncoding: item }),
  };
}

function pickPartEncoding(
  raw: OpenAPIEncoding,
  doc: Record<string, unknown>,
  named: boolean,
  depth: number,
): FormFieldEncoding {
  if (!isRecord(raw)) return {};
  const contentType = typeof raw.contentType === 'string' ? raw.contentType : undefined;
  const headers = pickHeaderSamples(
    raw.headers,
    doc,
    named ? CLIENT_PART_HEADERS : CONTENT_TYPE_HEADER,
  );
  return {
    ...(contentType !== undefined && { contentType }),
    ...(headers && { headers }),
    ...(named && dispositionOf(raw.headers, doc)),
    ...(depth < NESTING_LIMIT && nestedEncodings(contentType, raw, doc, depth + 1)),
  };
}

function dispositionOf(
  headers: OpenAPIEncoding['headers'],
  doc: Record<string, unknown>,
): Pick<FormFieldEncoding, 'partName' | 'fileName'> {
  const raw = Object.entries(headers ?? {}).find(
    ([name]) => name.toLowerCase() === 'content-disposition',
  )?.[1];
  if (!raw) return {};
  const header = resolveRefOrValue<OpenAPIHeader>(doc, raw);
  const result: Pick<FormFieldEncoding, 'partName' | 'fileName'> = {};
  for (const segment of sampleHeaderValue(header, doc).split(';')) {
    const [key, ...rest] = segment.split('=');
    if (rest.length === 0) continue;
    const value = rest
      .join('=')
      .trim()
      .replace(/^"(.*)"$/, '$1');
    if (!value) continue;
    const param = key.trim().toLowerCase();
    if (param === 'name') result.partName = value;
    else if (param === 'filename') result.fileName = value;
  }
  return result;
}

function withXmlNames(
  encoding: Record<string, FormFieldEncoding> | undefined,
  schema: unknown,
  doc: Record<string, unknown>,
): Record<string, FormFieldEncoding> | undefined {
  if (!encoding) return undefined;
  return Object.fromEntries(
    Object.entries(encoding).map(([field, entry]) => {
      const xmlName = /xml/i.test(entry.contentType ?? '')
        ? propertyXmlName(schema, field, doc)
        : undefined;
      return [field, xmlName && xmlName !== field ? { ...entry, xmlName } : entry];
    }),
  );
}

function propertyXmlName(
  schema: unknown,
  field: string,
  doc: Record<string, unknown>,
): string | undefined {
  const property = schemaMembers(schema, doc)
    .map((member) => (isRecord(member.properties) ? member.properties[field] : undefined))
    .find(isRecord);
  const propertyMembers = schemaMembers(property, doc);
  const items = propertyMembers.map((member) => member.items).find(isRecord);
  return (items ? schemaMembers(items, doc) : propertyMembers)
    .map((member) => (isRecord(member.xml) ? member.xml.name : undefined))
    .find((name): name is string => typeof name === 'string' && name !== '');
}

/** The schema, the target of its `$ref` and its `allOf` members, recursively. */
export function schemaMembers(
  schema: unknown,
  doc: Record<string, unknown>,
  seen = new Set<unknown>(),
): Record<string, unknown>[] {
  if (!isRecord(schema) || seen.has(schema)) return [];
  seen.add(schema);
  const target = typeof schema.$ref === 'string' ? resolveRef(doc, schema) : undefined;
  const allOf = Array.isArray(schema.allOf) ? schema.allOf : [];
  return [
    schema,
    ...schemaMembers(target, doc, seen),
    ...allOf.flatMap((member) => schemaMembers(member, doc, seen)),
  ];
}

function pickHeaderSamples(
  headers: OpenAPIEncoding['headers'],
  doc: Record<string, unknown>,
  excluded: ReadonlySet<string> = CLIENT_PART_HEADERS,
): Record<string, string> | undefined {
  if (!headers || typeof headers !== 'object') return undefined;
  const samples: Record<string, string> = {};
  for (const [name, raw] of Object.entries(headers)) {
    if (excluded.has(name.toLowerCase()) || /[\r\n]/.test(name)) continue;
    const header = resolveRefOrValue<OpenAPIHeader | null>(doc, raw) ?? undefined;
    if ((header as { schema?: unknown } | undefined)?.schema === false) continue;
    samples[name] = sampleHeaderValue(header, doc)
      .split(/[\r\n]+/)
      .map((line) => line.trim())
      .filter(Boolean)
      .join(' ');
  }
  return Object.keys(samples).length > 0 ? samples : undefined;
}

function sampleHeaderValue(
  header: OpenAPIHeader | undefined,
  doc: Record<string, unknown>,
): string {
  const content = firstContentEntry(header, doc);
  const schema = (header?.schema ?? content?.schema ?? {}) as Record<string, unknown>;
  const candidates = [
    header?.example,
    firstExampleValue(header?.examples, doc),
    content?.example,
    firstExampleValue(content?.examples, doc),
    schema.example,
    Array.isArray(schema.examples) ? schema.examples[0] : undefined,
    schema.const,
    schema.default,
    Array.isArray(schema.enum) ? schema.enum[0] : undefined,
  ];
  const found = candidates.find((candidate) => candidate !== undefined && candidate !== null);
  if (found !== undefined) {
    return parameterValue(
      { name: '', in: 'header', style: header?.style, explode: header?.explode },
      found,
    );
  }
  switch (schema.type) {
    case 'integer':
    case 'number':
      return '0';
    case 'boolean':
      return 'true';
    default:
      return 'string';
  }
}

function firstContentEntry(
  header: OpenAPIHeader | undefined,
  doc: Record<string, unknown>,
): OpenAPIMediaType | undefined {
  const raw = Object.values(header?.content ?? {})[0];
  if (!raw) return undefined;
  return resolveRefOrValue<OpenAPIMediaType>(doc, raw);
}

function firstExampleValue(
  examples: OpenAPIMediaType['examples'],
  doc: Record<string, unknown>,
): unknown {
  const raw = Object.values(examples ?? {})[0];
  if (!raw) return undefined;
  return resolveOpenApiExampleValue(resolveRefOrValue<OpenAPIExample>(doc, raw));
}
