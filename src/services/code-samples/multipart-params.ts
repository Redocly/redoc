import type * as HAR from './har.js';
import type { FormFieldEncoding } from '../../utils/form-urlencoded.js';
import type { ResolveSchema, SchemaFacts } from '../../utils/form-part-schema.js';

import { MediaTypes } from '../../constants/openapi.js';
import {
  definedValue,
  formUrlEncodeValue,
  hasSerializationStyle,
  isJsonDocument,
  keepsFormItem,
  serializeFormValue,
  stringifyFormFieldValue,
} from '../../utils/form-urlencoded.js';
import {
  FILE_NAME_VALUE,
  contentTypeRanges,
  declaredPartType,
  findItemsSchema,
  findPositionalItemSchema,
  findPropertySchema,
  isArraySchema,
  isFileValue,
  isStructured,
  schemaFacts,
} from '../../utils/form-part-schema.js';
import { isRecord } from '../../utils/is-record.js';
import { matchesMediaTypeRange, mediaTypeEssence } from '../../utils/media-type.js';
import { deepObjectEntries } from '../../utils/serialize-parameter.js';
import { jsonToXml } from '../../utils/xml.js';

export const BINARY_DATA_PLACEHOLDER = '[Binary data]';

type Schema = Record<string, unknown>;

export const MULTIPART_BOUNDARY = 'boundary-separator';

const FALLBACK_BOUNDARY_CHARACTERS = 'qzjxkvwy0123456789';

type FormDataTextOptions = {
  encoding?: Record<string, FormFieldEncoding>;
  prefixEncoding?: FormFieldEncoding[];
  itemEncoding?: FormFieldEncoding;
  schema?: Schema;
  resolveSchema?: ResolveSchema;
  enclosing?: string[];
};

export type MultipartSampleOptions = {
  prefixEncoding?: FormFieldEncoding[];
  itemEncoding?: FormFieldEncoding;
  resolveSchema?: ResolveSchema;
  isItemSchema?: boolean;
};

type NestedDocument = { contentType: string; text: string };

type Part = Omit<HAR.Param, 'name'> & { name?: string };

export function formDataText(body: unknown, options: FormDataTextOptions = {}): string | undefined {
  if (typeof body === 'string') return body;
  const boundary = outerBoundary(body);
  const params = formDataParams(body, { ...options, enclosing: [boundary] });
  return params?.length ? multipartFormDataText(params, boundary) : undefined;
}

export function outerBoundary(sample: unknown): string {
  const text = textOf(sample);
  let boundary = MULTIPART_BOUNDARY;
  for (let n = 1; containsDelimiterOf(text, [boundary]); n++) {
    boundary = `${MULTIPART_BOUNDARY}-${n}`;
  }
  return boundary;
}

function textOf(value: unknown, seen = new Set<unknown>()): string {
  if (typeof value === 'string') return value;
  if (typeof value !== 'object' || value === null || seen.has(value)) return '';
  seen.add(value);
  return Object.values(value)
    .map((item) => textOf(item, seen))
    .join('\n');
}

export function formDataParams(
  body: unknown,
  {
    encoding,
    prefixEncoding,
    itemEncoding,
    schema,
    resolveSchema,
    enclosing = [MULTIPART_BOUNDARY],
  }: FormDataTextOptions,
): HAR.Param[] | undefined {
  if (isRecord(body)) {
    return namesParts(prefixEncoding, itemEncoding)
      ? namedPositionParams(body, prefixEncoding, itemEncoding, schema, resolveSchema, enclosing)
      : buildMultipartParams(body, encoding, schema, resolveSchema, enclosing);
  }
  if (Array.isArray(body) && (prefixEncoding || itemEncoding)) {
    const params = buildPositionalMultipartParams(
      body,
      prefixEncoding,
      itemEncoding,
      schema,
      resolveSchema,
      enclosing,
    );
    return params.length > 0 ? params : undefined;
  }
  return undefined;
}

export function multipartFormDataText(params: Part[], boundary: string): string {
  const parts = params.map((param) =>
    [
      `--${boundary}`,
      ...partHeaderFields(param).map(([name, value]) => `${name}: ${value}`),
      '',
      param.fileName === undefined ? (param.value ?? '') : BINARY_DATA_PLACEHOLDER,
    ].join('\r\n'),
  );
  return `${parts.join('\r\n')}\r\n--${boundary}--`;
}

export function nestedDocumentType(
  contentType: string,
  enclosing: readonly string[] = [MULTIPART_BOUNDARY],
): string | undefined {
  const type = mediaTypeEssence(contentType);
  if (type === MediaTypes.URL_ENCODED) return contentType;
  if (!type.startsWith('multipart/')) return undefined;
  return `${type}; boundary=${boundaryParam(contentType) ?? nestedBoundary(enclosing)}`;
}

function nestedBoundary(enclosing: readonly string[]): string {
  const depth = enclosing.length;
  const name = depth > 1 ? `nested-${depth}-boundary` : 'nested-boundary';
  if (enclosing.every((outer) => !name.includes(outer))) return name;
  const taken = new Set(enclosing.map((outer) => outer[0]));
  return [...FALLBACK_BOUNDARY_CHARACTERS]
    .filter((char) => !taken.has(char))
    .slice(0, 8)
    .join('');
}

export function nestedDocument(
  value: unknown,
  documentType: string,
  encoding: FormFieldEncoding | undefined,
  schema: Schema | undefined,
  resolveSchema: ResolveSchema | undefined,
  enclosing: readonly string[] = [MULTIPART_BOUNDARY],
): NestedDocument | undefined {
  const type = mediaTypeEssence(documentType);
  if (type === MediaTypes.URL_ENCODED) {
    return isRecord(value)
      ? { contentType: documentType, text: formUrlEncodeValue(value, encoding?.encoding) }
      : undefined;
  }
  const boundary = boundaryParam(documentType);
  if (!type.startsWith('multipart/') || !boundary) return undefined;
  if (typeof value === 'string') {
    const own = /^--\S/.test(value.trimStart()) ? delimiterBoundary(value) : undefined;
    const declared = boundaryParam(encoding?.contentType ?? '');
    return own !== undefined && (declared === undefined || declared === own)
      ? { contentType: `${type}; boundary=${headerBoundary(own)}`, text: value }
      : undefined;
  }
  if (!isStructured(value)) return undefined;
  const nested = {
    prefixEncoding: encoding?.prefixEncoding,
    itemEncoding: encoding?.itemEncoding,
    resolveSchema,
  };
  if (type !== MediaTypes.MULTIPART) {
    return {
      contentType: documentType,
      text: positionalDocument(normalizeValue(value), schema, nested, boundary, enclosing),
    };
  }
  const params = formDataParams(value, {
    ...nested,
    encoding: encoding?.encoding,
    schema,
    enclosing: [...enclosing, boundary],
  });
  return params && { contentType: documentType, text: multipartFormDataText(params, boundary) };
}

export function convertMultipartSample(
  sample: unknown,
  mime: string,
  schema: Schema | undefined,
  repeat: boolean,
  options: MultipartSampleOptions,
): string {
  const boundary = boundaryParam(mime) ?? outerBoundary(sample);
  const value = normalizeValue(sample);
  const item = repeat && options.isItemSchema === true;
  if (!item && isRecord(value)) {
    const params = formDataParams(value, { ...options, schema, enclosing: [boundary] });
    return multipartFormDataText(params ?? [], boundary);
  }
  const streamed =
    item || (repeat && !Array.isArray(value) && !isArraySchema(schema, options.resolveSchema));
  return streamed
    ? positionalDocument(
        Array.from({ length: 3 }, () => value),
        schema && { type: 'array', items: schema },
        options,
        boundary,
        [],
      )
    : positionalDocument(value, schema, options, boundary, []);
}

function positionalDocument(
  value: unknown,
  schema: Schema | undefined,
  options: MultipartSampleOptions,
  boundary: string,
  outer: readonly string[],
): string {
  return multipartFormDataText(
    multipartParts(value, schema, options, [...outer, boundary]),
    boundary,
  );
}

function multipartParts(
  value: unknown,
  schema: Schema | undefined,
  { prefixEncoding, itemEncoding, resolveSchema }: MultipartSampleOptions,
  enclosing: readonly string[],
): Part[] {
  const partEncoding = (index: number): FormFieldEncoding | undefined =>
    prefixEncoding?.[index] ?? itemEncoding;
  if (!Array.isArray(value)) {
    return [multipartPart(value, schema, partEncoding(0), resolveSchema, enclosing)];
  }
  return value.map((item, index) =>
    multipartPart(
      item,
      findPositionalItemSchema(schema, index, resolveSchema) ?? schema,
      partEncoding(index),
      resolveSchema,
      enclosing,
    ),
  );
}

function multipartPart(
  item: unknown,
  schema: Schema | undefined,
  encoding: FormFieldEncoding | undefined,
  resolveSchema: ResolveSchema | undefined,
  enclosing: readonly string[],
): Part {
  const value = normalizeValue(item);
  const headers = partHeaders(encoding);
  const {
    ranges,
    explicit: explicitType,
    binary: declaredBinary,
  } = contentTypeRanges(encoding?.contentType);

  const declared = declaredPartType(encoding?.contentType);
  const documentType = declared && nestedDocumentType(declared, enclosing);
  const document =
    documentType &&
    !containsDelimiterOf(value, enclosing) &&
    nestedDocument(value, documentType, encoding, schema, resolveSchema, enclosing);
  if (document) return { contentType: document.contentType, value: document.text, headers };

  const facts = schemaFacts(schema, resolveSchema);
  const untyped = facts.untyped === true;
  const schemaType = facts.contentMediaType;
  if (facts.binary === 'encoded') {
    return {
      contentType: declaredType(ranges, explicitType, 'application/octet-stream'),
      value: (typeof value === 'string' && value) || encodedPlaceholder(facts.contentEncoding),
      headers: withTransferEncoding(headers, facts.contentEncoding),
    };
  }
  if (isStructured(value)) {
    if (explicitType && /xml/i.test(explicitType)) {
      return {
        contentType: explicitType,
        value: jsonToXml(value, { rootName: facts.xmlName, schema, resolveSchema }),
        headers,
      };
    }
    const enhanced = Array.isArray(value)
      ? value.map((subItem) => withBinaryPlaceholders(subItem, schema, resolveSchema))
      : withBinaryPlaceholders(value, schema, resolveSchema);
    return {
      contentType: declaredType(
        ranges,
        explicitType,
        untyped ? 'application/octet-stream' : 'application/json',
      ),
      value: JSON.stringify(enhanced, null, 2),
      headers,
    };
  }
  const binary =
    facts.binary === 'raw' ||
    facts.binaryMediaType === true ||
    declaredBinary ||
    (schema
      ? untyped && isFileValue(value)
      : value === null || value === undefined || value === '');
  if (binary) {
    return {
      contentType: declaredType(ranges, explicitType, schemaType ?? 'application/octet-stream'),
      value: BINARY_DATA_PLACEHOLDER,
      headers,
    };
  }
  return {
    contentType: declaredType(
      ranges,
      explicitType,
      schemaType ?? (untyped ? 'application/octet-stream' : 'text/plain'),
    ),
    value: String(value),
    headers,
  };
}

function containsDelimiterOf(value: unknown, enclosing: readonly string[]): boolean {
  return (
    typeof value === 'string' &&
    value
      .split(/\r?\n/)
      .some((line) => enclosing.some((boundary) => line.startsWith(`--${boundary}`)))
  );
}

function declaredType(ranges: string[], explicit: string | undefined, fallback: string): string {
  if (explicit) return explicit;
  const range = ranges[0];
  return !range || matchesMediaTypeRange(fallback, range) ? fallback : range;
}

const BOUNDARY_PARAM = /;\s*boundary=(?:"([^"]*)"|([^;]+))/i;

function boundaryParam(mime: string): string | undefined {
  const match = BOUNDARY_PARAM.exec(mime);
  const value = (match?.[1] ?? match?.[2])?.trim();
  return value || undefined;
}

function delimiterBoundary(text: string): string | undefined {
  const lines = text.split(/\r?\n/).map((line) => line.trimEnd());
  const delimiters = lines.filter((line) => /^--\S/.test(line));
  const delimiter = delimiters.find((line) => lines.includes(`${line}--`)) ?? delimiters[0];
  return delimiter?.slice(2).replace(/--$/, '').trim() || undefined;
}

function headerBoundary(boundary: string): string {
  return /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(boundary) ? boundary : `"${boundary}"`;
}

const isArrayLikeObject = (obj: unknown): obj is Record<string, unknown> => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return false;
  }

  const keys = Object.keys(obj);
  if (keys.length === 0) {
    return false;
  }

  return keys.every((key) => /^\d+$/.test(key));
};

const convertArrayLikeToArray = (obj: Record<string, unknown>): unknown[] => {
  const keys = Object.keys(obj)
    .map((k) => parseInt(k, 10))
    .sort((a, b) => a - b);
  return keys.map((key) => obj[String(key)]);
};

const normalizeValue = (value: unknown): unknown =>
  isArrayLikeObject(value) ? convertArrayLikeToArray(value) : value;

function withBinaryPlaceholders(
  value: unknown,
  schema: Schema | undefined,
  resolveSchema: ResolveSchema | undefined,
): unknown {
  if (!isRecord(value)) return binaryPlaceholder(value, schema, resolveSchema);
  return Object.fromEntries(
    Object.entries(value).map(([name, field]) => [
      name,
      binaryPlaceholder(field, findPropertySchema(schema, name, resolveSchema), resolveSchema),
    ]),
  );
}

function binaryPlaceholder(
  value: unknown,
  schema: Schema | undefined,
  resolveSchema: ResolveSchema | undefined,
): unknown {
  if (typeof value !== 'string') return value;
  const facts = schemaFacts(schema, resolveSchema);
  if (facts.binary === 'raw') return BINARY_DATA_PLACEHOLDER;
  if (facts.binary === 'encoded') return encodedPlaceholder(facts.contentEncoding);
  return value;
}

function encodedPlaceholder(contentEncoding: string): string {
  return /base64/i.test(contentEncoding) ? '[Base64 encoded data]' : '[Encoded data]';
}

const EXTENSION_BY_TYPE: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'application/pdf': 'pdf',
  'application/zip': 'zip',
  'application/gzip': 'gz',
  'text/csv': 'csv',
  'text/plain': 'txt',
  'application/octet-stream': 'bin',
};

export function buildMultipartParams(
  body: Record<string, unknown>,
  encoding: Record<string, FormFieldEncoding> = {},
  schema?: Schema,
  resolveSchema?: ResolveSchema,
  enclosing: readonly string[] = [MULTIPART_BOUNDARY],
): HAR.Param[] {
  return Object.entries(body).flatMap(([name, value]) => {
    const fieldEncoding = encoding[name];
    const property = findPropertySchema(schema, name, resolveSchema);
    return fieldEncoding && hasSerializationStyle(fieldEncoding)
      ? styledParts(name, value, fieldEncoding, property, resolveSchema)
      : contentParts(name, value, fieldEncoding, property, resolveSchema, enclosing);
  });
}

function buildPositionalMultipartParams(
  items: unknown[],
  prefixEncoding: FormFieldEncoding[] | undefined,
  itemEncoding: FormFieldEncoding | undefined,
  schema: Schema | undefined,
  resolveSchema: ResolveSchema | undefined,
  enclosing: readonly string[],
): HAR.Param[] {
  return items.flatMap((item, index) => {
    const encoding = prefixEncoding?.[index] ?? itemEncoding;
    if (encoding?.partName === undefined) return [];
    return kindParts(
      encoding.partName,
      [item],
      encoding,
      findPositionalItemSchema(schema, index, resolveSchema),
      resolveSchema,
      enclosing,
    );
  });
}

export function namesParts(
  prefixEncoding: FormFieldEncoding[] | undefined,
  itemEncoding: FormFieldEncoding | undefined,
): boolean {
  return [...(prefixEncoding ?? []), ...(itemEncoding ? [itemEncoding] : [])].some(
    (encoding) => encoding.partName !== undefined,
  );
}

type NamedPosition = {
  name: string;
  value: unknown;
  encoding: FormFieldEncoding;
  index: number;
};

export function namedPositions(
  body: Record<string, unknown>,
  prefixEncoding: FormFieldEncoding[] = [],
  itemEncoding: FormFieldEncoding | undefined,
): { positions: NamedPosition[]; rest: Array<[name: string, values: unknown[]]> } {
  const queues = new Map(
    Object.entries(body).map(([name, value]) => [
      name,
      Array.isArray(value) ? [...value] : [value],
    ]),
  );
  const positions: NamedPosition[] = [];
  const take = (encoding: FormFieldEncoding | undefined, index: number): boolean => {
    const name = encoding?.partName;
    const queue = name ? queues.get(name) : undefined;
    if (!encoding || !name || !queue?.length) return false;
    positions.push({ name, value: queue.shift(), encoding, index });
    return true;
  };
  prefixEncoding.forEach((encoding, index) => take(encoding, index));
  let index = prefixEncoding.length;
  while (take(itemEncoding, index)) index++;
  return { positions, rest: [...queues].filter(([, queue]) => queue.length > 0) };
}

function namedPositionParams(
  body: Record<string, unknown>,
  prefixEncoding: FormFieldEncoding[] | undefined,
  itemEncoding: FormFieldEncoding | undefined,
  schema: Schema | undefined,
  resolveSchema: ResolveSchema | undefined,
  enclosing: readonly string[],
): HAR.Param[] {
  const { positions, rest } = namedPositions(body, prefixEncoding, itemEncoding);
  return [
    ...positions.flatMap(({ name, value, encoding, index }) =>
      kindParts(
        name,
        [value],
        encoding,
        findPositionalItemSchema(schema, index, resolveSchema),
        resolveSchema,
        enclosing,
      ),
    ),
    ...rest.flatMap(([name, queue]) =>
      contentParts(
        name,
        queue.length === 1 ? queue[0] : queue,
        undefined,
        undefined,
        resolveSchema,
        enclosing,
      ),
    ),
  ];
}

function contentParts(
  name: string,
  value: unknown,
  encoding: FormFieldEncoding | undefined,
  property: Schema | undefined,
  resolveSchema: ResolveSchema | undefined,
  enclosing: readonly string[],
): HAR.Param[] {
  const values = Array.isArray(value) ? value : [value];
  return kindParts(
    name,
    values,
    encoding,
    itemSchema(property, value, resolveSchema),
    resolveSchema,
    enclosing,
  );
}

function kindParts(
  name: string,
  values: unknown[],
  encoding: FormFieldEncoding | undefined,
  schema: Schema | undefined,
  resolveSchema: ResolveSchema | undefined,
  enclosing: readonly string[],
): HAR.Param[] {
  const facts = schemaFacts(schema, resolveSchema);
  const {
    ranges,
    explicit: explicitType,
    binary: declaredBinary,
  } = contentTypeRanges(encoding?.contentType);
  const serializationType = explicitType ?? ranges[0];
  const items = values.filter((item) => keepsFormItem(item, serializationType));
  const headers = partHeaders(encoding);

  const declared = declaredPartType(encoding?.contentType);
  const documentType = declared && nestedDocumentType(declared, enclosing);
  const documents = documentType
    ? items.map((item) =>
        nestedDocument(item, documentType, encoding, schema, resolveSchema, enclosing),
      )
    : [];
  if (documents.length > 0 && documents.every((document) => document !== undefined)) {
    return documents.map((document) => {
      const part: HAR.Param = { name, value: document.text, contentType: document.contentType };
      if (headers) part.headers = headers;
      return part;
    });
  }

  if (facts.binary === 'encoded') {
    const encodedHeaders = withTransferEncoding(headers, facts.contentEncoding);
    return items.map((item) => ({
      name,
      value: stringifyFormFieldValue(item),
      contentType: explicitType ?? 'application/octet-stream',
      headers: encodedHeaders,
    }));
  }
  if (isFileField(facts, values) || declaredBinary) {
    return fileParts(name, values, explicitType, headers, encoding?.fileName);
  }
  return items.map((item) => {
    const contentType =
      explicitType ?? (ranges.length === 0 ? defaultPartType(item, facts) : undefined);
    const part: HAR.Param = {
      name,
      value: serializeFormValue(item, serializationType, {
        rootName: facts.xmlName ?? name,
        schema,
        resolveSchema,
      }),
    };
    if (contentType) part.contentType = contentType;
    if (headers) part.headers = headers;
    return part;
  });
}

function defaultPartType(item: unknown, facts: SchemaFacts): string | undefined {
  const json =
    isStructured(item) ||
    facts.type === 'object' ||
    facts.type === 'array' ||
    (facts.type === undefined && typeof item === 'string' && isJsonDocument(item));
  return json ? 'application/json' : undefined;
}

function styledParts(
  name: string,
  value: unknown,
  encoding: FormFieldEncoding,
  property: Schema | undefined,
  resolveSchema: ResolveSchema | undefined,
): HAR.Param[] {
  const headers = partHeaders(encoding);
  const style = encoding.style ?? 'form';
  const explode = encoding.explode ?? style === 'form';
  const valuePart = (partName: string, item: unknown): HAR.Param => ({
    name: partName,
    value: stringifyFormFieldValue(item),
    ...(headers && { headers }),
  });

  const defined = definedValue(value);
  if (defined === undefined) return [];
  const items = Array.isArray(defined) ? defined : [defined];
  const isFile = isFileField(
    schemaFacts(itemSchema(property, defined, resolveSchema), resolveSchema),
    items,
  );
  if (Array.isArray(defined) && explode && style !== 'deepObject') {
    return isFile
      ? fileParts(name, defined, undefined, headers, encoding.fileName)
      : defined.map((item) => valuePart(name, item));
  }
  if (!isStructured(defined)) {
    return isFile
      ? fileParts(name, [defined], undefined, headers, encoding.fileName)
      : [valuePart(name, defined)];
  }

  const delimiter = style === 'spaceDelimited' ? ' ' : style === 'pipeDelimited' ? '|' : ',';
  if (Array.isArray(defined)) {
    return [valuePart(name, defined.map(stringifyFormFieldValue).join(delimiter))];
  }
  if (style === 'deepObject') {
    return deepObjectEntries(name, defined).map(([key, item]) => valuePart(key, item));
  }
  const entries = Object.entries(defined);
  if (explode) {
    return entries.map(([key, item]) => valuePart(key, item));
  }
  return [
    valuePart(
      name,
      entries.flatMap(([key, item]) => [key, stringifyFormFieldValue(item)]).join(delimiter),
    ),
  ];
}

function fileParts(
  name: string,
  items: unknown[],
  contentType: string | undefined,
  headers: HAR.Header[] | undefined,
  fileName?: string,
): HAR.Param[] {
  const extension = extensionFor(contentType ?? 'application/octet-stream');
  return items.map((item, index) => ({
    name,
    fileName:
      typeof item === 'string' && FILE_NAME_VALUE.test(item)
        ? item
        : (fileName ?? `${name}${items.length > 1 ? `-${index + 1}` : ''}.${extension}`),
    ...(contentType && { contentType }),
    ...(headers && { headers }),
  }));
}

function partHeaders(encoding: FormFieldEncoding | undefined): HAR.Header[] | undefined {
  const entries = Object.entries(encoding?.headers ?? {});
  return entries.length > 0 ? entries.map(([name, value]) => ({ name, value })) : undefined;
}

function withTransferEncoding(
  headers: HAR.Header[] | undefined,
  contentEncoding: string,
): HAR.Header[] {
  const declared = headers ?? [];
  return declared.some((header) => header.name.toLowerCase() === 'content-transfer-encoding')
    ? declared
    : [...declared, { name: 'Content-Transfer-Encoding', value: contentEncoding }];
}

function extensionFor(contentType: string): string {
  const known = EXTENSION_BY_TYPE[mediaTypeEssence(contentType)];
  if (known) return known;
  const subtype = mediaTypeEssence(contentType).split('/')[1] ?? '';
  const bare = subtype.split('+')[0].replace(/^(x-|vnd\.)/, '');
  return /^[a-z0-9-]{1,8}$/i.test(bare) ? bare : 'bin';
}

function itemSchema(
  property: Schema | undefined,
  value: unknown,
  resolveSchema: ResolveSchema | undefined,
): Schema | undefined {
  return Array.isArray(value) || schemaFacts(property, resolveSchema).type === 'array'
    ? findItemsSchema(property, resolveSchema)
    : property;
}

function isFileField(facts: SchemaFacts, items: unknown[]): boolean {
  return (
    facts.binary === 'raw' ||
    facts.binaryMediaType === true ||
    (facts.emptySchema === true && items.every(isFileValue))
  );
}

export function partHeaderFields(param: Part): Array<[name: string, value: string]> {
  const fileName = param.fileName === undefined ? undefined : baseName(param.fileName);
  const contentType =
    param.contentType ?? (fileName === undefined ? undefined : 'application/octet-stream');
  const fields: Array<[name: string, value: string]> = [];
  if (param.name !== undefined) {
    fields.push([
      'Content-Disposition',
      `form-data; name="${dispositionValue(param.name)}"` +
        (fileName === undefined ? '' : `; filename="${dispositionValue(fileName)}"`),
    ]);
  }
  if (contentType) fields.push(['Content-Type', contentType]);
  for (const header of param.headers ?? []) fields.push([header.name, header.value]);
  return fields;
}

export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function dispositionValue(value: string): string {
  return value.replace(/"/g, '%22').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}
