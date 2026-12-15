import type { SchemaEntry } from '../../types/store.js';

import { isRecord } from '../../utils/is-record.js';

export type TypeRef =
  | { kind: 'message'; name: string; file?: string }
  | { kind: 'enum'; name: string; file?: string }
  | { kind: 'scalar'; type: string }
  | { kind: 'wkt'; name: string };

export type TypedField = {
  name: string;
  oneof?: string;
  /** Explicit presence (proto3 `optional`). */
  optional?: boolean;
  value: TypedValue;
};

export type TypedValue =
  | { kind: 'message'; type: Extract<TypeRef, { kind: 'message' }>; fields: TypedField[] }
  | { kind: 'enum'; type: Extract<TypeRef, { kind: 'enum' }>; value: string }
  | { kind: 'scalar'; type: string; value: string | number | boolean }
  | { kind: 'wkt'; name: string; value: unknown }
  | { kind: 'list'; item: TypeRef; values: TypedValue[] }
  | { kind: 'map'; key: string; value: TypeRef; entries: Array<[string, TypedValue]> };

type Schemas = Record<string, SchemaEntry>;

const SCHEMA_ID_PREFIX = 'components/schemas/';

const SCALAR_FORMATS = new Set([
  'double',
  'float',
  'int32',
  'int64',
  'uint32',
  'uint64',
  'sint32',
  'sint64',
  'fixed32',
  'fixed64',
  'sfixed32',
  'sfixed64',
  'bytes',
]);

const WELL_KNOWN_TYPES = new Set([
  'google.protobuf.Any',
  'google.protobuf.BoolValue',
  'google.protobuf.BytesValue',
  'google.protobuf.DoubleValue',
  'google.protobuf.Duration',
  'google.protobuf.Empty',
  'google.protobuf.FieldMask',
  'google.protobuf.FloatValue',
  'google.protobuf.Int32Value',
  'google.protobuf.Int64Value',
  'google.protobuf.ListValue',
  'google.protobuf.NullValue',
  'google.protobuf.StringValue',
  'google.protobuf.Struct',
  'google.protobuf.Timestamp',
  'google.protobuf.UInt32Value',
  'google.protobuf.UInt64Value',
  'google.protobuf.Value',
]);

/** Pairs a generated proto3 JSON sample with the gRPC schemas it was sampled from. */
export function toTypedValue(schemaId: string, sample: unknown, schemas: Schemas): TypedValue {
  return valueOf(typeRefOf({ $ref: `#/${schemaId}` }, schemas), sample, schemas);
}

function valueOf(type: TypeRef, sample: unknown, schemas: Schemas): TypedValue {
  if (type.kind === 'wkt') return { kind: 'wkt', name: type.name, value: sample };
  if (type.kind === 'enum') return { kind: 'enum', type, value: String(sample ?? '') };
  if (type.kind === 'scalar')
    return { kind: 'scalar', type: type.type, value: scalarValue(sample) };

  const data = schemas[`${SCHEMA_ID_PREFIX}${type.name}`]?.data ?? {};
  const properties = isRecord(data.properties) ? data.properties : {};
  const fields: TypedField[] = [];
  for (const [name, value] of Object.entries(isRecord(sample) ? sample : {})) {
    const fieldSchema = properties[name];
    if (!isRecord(fieldSchema) || value === undefined) continue;
    fields.push({
      name,
      oneof:
        typeof fieldSchema['x-proto-oneof'] === 'string' ? fieldSchema['x-proto-oneof'] : undefined,
      optional: fieldSchema['x-proto-optional'] === true || undefined,
      value: fieldValueOf(fieldSchema, value, schemas),
    });
  }
  return { kind: 'message', type, fields };
}

function fieldValueOf(
  schema: Record<string, unknown>,
  sample: unknown,
  schemas: Schemas,
): TypedValue {
  const mapType = schema['x-proto-type'];
  if (typeof mapType === 'string' && isRecord(schema.additionalProperties)) {
    const valueType = typeRefOf(schema.additionalProperties, schemas);
    return {
      kind: 'map',
      key: mapKeyType(mapType),
      value: valueType,
      entries: Object.entries(isRecord(sample) ? sample : {}).map(([key, value]) => [
        key,
        valueOf(valueType, value, schemas),
      ]),
    };
  }
  if (schema.type === 'array' && isRecord(schema.items)) {
    const itemType = typeRefOf(schema.items, schemas);
    return {
      kind: 'list',
      item: itemType,
      values: (Array.isArray(sample) ? sample : []).map((value) =>
        valueOf(itemType, value, schemas),
      ),
    };
  }
  return valueOf(typeRefOf(schema, schemas), sample, schemas);
}

function typeRefOf(schema: Record<string, unknown>, schemas: Schemas): TypeRef {
  if (typeof schema.$ref === 'string') {
    const name = schema.$ref.slice(schema.$ref.lastIndexOf('/') + 1);
    if (WELL_KNOWN_TYPES.has(name)) return { kind: 'wkt', name };
    const data = schemas[`${SCHEMA_ID_PREFIX}${name}`]?.data;
    const file = typeof data?.['x-proto-file'] === 'string' ? data['x-proto-file'] : undefined;
    return Array.isArray(data?.enum)
      ? { kind: 'enum', name, file }
      : { kind: 'message', name, file };
  }
  if (typeof schema.format === 'string' && SCALAR_FORMATS.has(schema.format)) {
    return { kind: 'scalar', type: schema.format };
  }
  return { kind: 'scalar', type: schema.type === 'boolean' ? 'bool' : 'string' };
}

function mapKeyType(mapType: string): string {
  const start = mapType.indexOf('<') + 1;
  const end = mapType.indexOf(',');
  return start > 0 && end > start ? mapType.slice(start, end).trim() : 'string';
}

export function scalarValue(sample: unknown): string | number | boolean {
  return typeof sample === 'number' || typeof sample === 'boolean' ? sample : String(sample ?? '');
}
