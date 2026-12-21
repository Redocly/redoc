import { XMLBuilder } from 'fast-xml-parser';
import * as Sampler from 'openapi-sampler';

import { isRecord } from './is-record.js';
import { encodeJsonPointerSegment, localRefPath } from './refPointer.js';

type Schema = Record<string, unknown>;

const xmlBuilder = new XMLBuilder({
  format: true,
  cdataPropName: '#cdata',
});

const compactXmlBuilder = new XMLBuilder({
  cdataPropName: '#cdata',
});

export type JsonToXmlOptions = {
  /** Name of the root element. When not set, `openapi-sampler` names it from the `schema`, and without a schema it is `root`. */
  rootName?: string;
  compact?: boolean;
  schema?: Schema;
  /** The schema with the given store id, which is a local `$ref` without its `#/`. */
  resolveSchema?: (ref: string) => Schema | undefined;
};

/**
 * The value as XML. With a `schema`, `openapi-sampler` renders the value as an example of the schema, so the arrays
 * get the wrapper elements and item names of a generated sample. When it cannot, the value is rendered without the schema.
 */
export function jsonToXml(
  value: unknown,
  { rootName, compact = false, schema, resolveSchema }: JsonToXmlOptions = {},
): string {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'object') return String(value);

  const sampled = schema && sampleXml(value, schema, rootName, resolveSchema);
  if (sampled !== undefined) return compact ? sampled.replace(/>\n\s*</g, '><') : sampled;

  const document = Array.isArray(value) ? value : { [rootName ?? 'root']: value };
  return (compact ? compactXmlBuilder : xmlBuilder).build(document).trimEnd();
}

const SCHEMA_MAPS = new Set(['properties', 'patternProperties', 'dependentSchemas', '$defs']);
const VALUE_KEYWORDS = new Set(['example', 'examples', 'default', 'const', 'enum']);
const EXAMPLE_COPIES = '#examples';

function sampleXml(
  value: object,
  schema: Schema,
  rootName: string | undefined,
  resolveSchema: JsonToXmlOptions['resolveSchema'],
): string | undefined {
  const isRef = typeof schema.$ref === 'string';
  const name = isRef ? localRefPath(decodeURIComponent(String(schema.$ref)))?.at(-1) : 'root';
  const target = isRef ? resolveSchema?.(String(schema.$ref).replace(/^#\//, '')) : schema;
  if (name === undefined || !target) return undefined;
  try {
    const document = referencedSchemas(schema, resolveSchema);
    // The root is a `$ref` to a copy of its schema, under the name it gives the root element, that has the value as
    // its example: the sampler gives a `$ref` an element of its own, and would merge an `example` next to a `$ref`
    // into the example of the referenced schema.
    document[EXAMPLE_COPIES] = { [name]: { ...target, example: value } };
    const root: Schema = isRef
      ? Object.fromEntries(Object.entries(schema).filter(([key]) => !VALUE_KEYWORDS.has(key)))
      : {};
    root.$ref = `#/${encodeURIComponent(EXAMPLE_COPIES)}/${encodeURIComponent(encodeJsonPointerSegment(name))}`;
    if (rootName !== undefined) root.xml = { ...(isRecord(root.xml) && root.xml), name: rootName };
    const sampled = Sampler.sample(root, { format: 'xml', quiet: true }, document);
    return typeof sampled === 'string' ? sampled.trimEnd() : undefined;
  } catch {
    return undefined;
  }
}

/** A document that holds each schema that `schema` reaches through `$ref`, at the place its `$ref` points to. */
function referencedSchemas(
  schema: Schema,
  resolveSchema: JsonToXmlOptions['resolveSchema'],
): Schema {
  const document: Schema = {};
  const containers = new WeakSet<object>([document]);
  const place = (ref: string, target: Schema): void => {
    const path = localRefPath(decodeURIComponent(ref));
    if (!path) return;
    let container = document;
    for (const segment of path.slice(0, -1)) {
      const next = container[segment] ?? {};
      // A schema from the store is never written to: the subschemas it holds are already in it.
      if (!isRecord(next) || (container[segment] !== undefined && !containers.has(next))) return;
      containers.add(next);
      container = container[segment] = next;
    }
    const last = path[path.length - 1];
    const placed = container[last];
    if (placed === undefined || (isRecord(placed) && containers.has(placed))) {
      container[last] = target;
    }
  };

  const seen = new Set<unknown>();
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!isRecord(node) || seen.has(node)) return;
    seen.add(node);
    if (typeof node.$ref === 'string') {
      const target = resolveSchema?.(node.$ref.replace(/^#\//, ''));
      if (target) {
        place(node.$ref, target);
        visit(target);
      }
    }
    for (const [key, child] of Object.entries(node)) {
      if (SCHEMA_MAPS.has(key) && isRecord(child)) Object.values(child).forEach(visit);
      else if (!VALUE_KEYWORDS.has(key)) visit(child);
    }
  };
  visit(schema);
  return document;
}
