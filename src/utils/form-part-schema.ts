import { MediaTypes } from '../constants/openapi.js';
import { isRecord } from './is-record.js';
import { mediaTypeEssence } from './media-type.js';

type Schema = Record<string, unknown>;

export type ResolveSchema = (ref: string) => Schema | undefined;

export type SchemaFacts = {
  type?: string;
  xmlName?: string;
  contentMediaType?: string;
  binaryMediaType?: true;
  emptySchema?: true;
  untyped?: true;
} & ({ binary?: 'raw' } | { binary: 'encoded'; contentEncoding: string });

const TEXTUAL_TYPE =
  /^text\/|json|xml|x-www-form-urlencoded|[/+](?:x-)?(?:yaml|javascript|ecmascript|sql|graphql|toml|csv)\b/i;

type ContentTypeRanges = {
  ranges: string[];
  concrete: string[];
  explicit?: string;
  binary: boolean;
};

export function contentTypeRanges(contentType: string | undefined): ContentTypeRanges {
  const ranges = (contentType ?? '')
    .split(',')
    .map((range) => range.trim())
    .filter(Boolean);
  const concrete = ranges.filter((range) => !mediaTypeEssence(range).includes('*'));
  return {
    ranges,
    concrete,
    explicit: concrete[0],
    binary: ranges.length > 0 && !TEXTUAL_TYPE.test(ranges[0]),
  };
}

/** The key of the parts that `itemEncoding` describes, in part-keyed maps of a body. */
export const ITEM_PART_KEY = '[i]';

/** The key of the part that `prefixEncoding[index]` describes, in part-keyed maps of a body. */
export function prefixPartKey(index: number): string {
  return `[${index}]`;
}

/** The `prefixEncoding` index of a part key, or `undefined` for a field name or `[i]`. */
export function prefixIndexOfPartKey(key: string): number | undefined {
  const index = /^\[(\d+)\]$/.exec(key)?.[1];
  return index === undefined ? undefined : Number(index);
}

/** The part key of a body schema row: a field name, `[k]` for a prefix item, `[i]` for the rows after them. */
export function partKeyOfRow(name: string): string {
  return /^\[\d+\.\.\.\]$/.test(name) ? ITEM_PART_KEY : name;
}

export function declaredPartType(contentType: string | undefined): string | undefined {
  const { ranges, explicit } = contentTypeRanges(contentType);
  if (explicit) return explicit;
  return ranges[0] && mediaTypeEssence(ranges[0]) === 'multipart/*'
    ? MediaTypes.MULTIPART_MIXED
    : undefined;
}

export function isStructured(value: unknown): value is Record<string, unknown> | unknown[] {
  return typeof value === 'object' && value !== null;
}

export const FILE_NAME_VALUE = /^[^\\/]+\.[a-z0-9]{1,5}$/i;

const STRUCTURAL_KEYWORDS: ReadonlySet<string> = new Set(['$ref', 'allOf']);

const ANNOTATION_KEYWORDS: ReadonlySet<string> = new Set([
  ...STRUCTURAL_KEYWORDS,
  '$comment',
  'title',
  'description',
  'example',
  'examples',
  'deprecated',
  'contentMediaType',
]);

export function findPropertySchema(
  schema: Schema | undefined,
  name: string,
  resolveSchema: ResolveSchema | undefined,
): Schema | undefined {
  return mergeMatches(
    schemaClosure(schema, resolveSchema).members.map((member) =>
      isRecord(member.properties) ? member.properties[name] : undefined,
    ),
  );
}

export function findItemsSchema(
  schema: Schema | undefined,
  resolveSchema: ResolveSchema | undefined,
): Schema | undefined {
  return mergeMatches(schemaClosure(schema, resolveSchema).members.map((member) => member.items));
}

export function findPositionalItemSchema(
  schema: Schema | undefined,
  index: number,
  resolveSchema: ResolveSchema | undefined,
): Schema | undefined {
  return mergeMatches(
    schemaClosure(schema, resolveSchema).members.map((member) => {
      const tuple = Array.isArray(member.items) ? member.items : undefined;
      const prefix = Array.isArray(member.prefixItems) ? member.prefixItems : (tuple ?? []);
      return index < prefix.length ? prefix[index] : tuple ? undefined : member.items;
    }),
  );
}

export function isArraySchema(
  schema: Schema | undefined,
  resolveSchema: ResolveSchema | undefined,
): boolean {
  return schemaClosure(schema, resolveSchema).members.some(
    (member) =>
      firstType(member.type) === 'array' ||
      Array.isArray(member.prefixItems) ||
      isRecord(member.items),
  );
}

export function isFileValue(item: unknown): boolean {
  return (
    item === null ||
    item === undefined ||
    item === '' ||
    (typeof item === 'string' && FILE_NAME_VALUE.test(item))
  );
}

export function schemaFacts(
  schema: Schema | undefined,
  resolveSchema?: ResolveSchema,
): SchemaFacts {
  if (!schema) return {};
  const { members, unresolved } = schemaClosure(schema, resolveSchema);
  const type = members.map((member) => firstType(member.type)).find(Boolean);
  const xmlName = members
    .map((member) => (isRecord(member.xml) ? member.xml.name : undefined))
    .find((name): name is string => typeof name === 'string' && name !== '');
  const contentEncoding =
    members
      .map((member) => member.contentEncoding)
      .find((value): value is string => typeof value === 'string') ??
    (members.some((member) => member.format === 'byte') ? 'base64' : undefined);

  if (contentEncoding && contentEncoding.toLowerCase() !== 'binary') {
    return { type, xmlName, binary: 'encoded', contentEncoding };
  }
  const mediaType = members
    .map((member) => member.contentMediaType)
    .find((value): value is string => typeof value === 'string');
  const facts: SchemaFacts = { type, xmlName };
  if (mediaType !== undefined) {
    facts.contentMediaType = mediaType;
    if (!TEXTUAL_TYPE.test(mediaType)) facts.binaryMediaType = true;
  }
  if (contentEncoding !== undefined || members.some((member) => member.format === 'binary')) {
    return { ...facts, binary: 'raw' };
  }
  const onlyKeywords = (keywords: ReadonlySet<string>): boolean =>
    !unresolved && members.every((member) => Object.keys(member).every((key) => keywords.has(key)));
  if (onlyKeywords(STRUCTURAL_KEYWORDS)) facts.emptySchema = true;
  if (onlyKeywords(ANNOTATION_KEYWORDS)) facts.untyped = true;
  return facts;
}

function mergeMatches(candidates: unknown[]): Schema | undefined {
  const matches = candidates.filter(isRecord);
  return matches.length > 1 ? { allOf: matches } : matches[0];
}

export function schemaClosure(
  schema: Schema | undefined,
  resolveSchema: ResolveSchema | undefined,
): { members: Schema[]; unresolved: boolean } {
  const members: Schema[] = [];
  let unresolved = false;
  const visit = (candidate: unknown): void => {
    if (!isRecord(candidate) || members.includes(candidate)) return;
    members.push(candidate);
    if (typeof candidate.$ref === 'string') {
      const target = resolveSchema?.(candidate.$ref.replace(/^#\//, ''));
      if (target) visit(target);
      else unresolved = true;
    }
    if (Array.isArray(candidate.allOf)) candidate.allOf.forEach(visit);
  };
  visit(schema);
  return { members, unresolved };
}

function firstType(type: unknown): string | undefined {
  if (typeof type === 'string') return type;
  return Array.isArray(type)
    ? type.find((entry): entry is string => typeof entry === 'string' && entry !== 'null')
    : undefined;
}
