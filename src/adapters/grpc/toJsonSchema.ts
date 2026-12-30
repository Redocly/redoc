import type { ProtoEnum, ProtoField, ProtoMessage, ProtoScalarType } from '../../types/proto.js';

import { displayName } from './names.js';

type JsonSchema = Record<string, unknown>;

export const grpcSchemaId = (fullName: string): string => `components/schemas/${fullName}`;

const refTo = (fullName: string): JsonSchema => ({ $ref: `#/${grpcSchemaId(fullName)}` });

const SCALAR_SCHEMAS: Record<ProtoScalarType, JsonSchema> = {
  double: { type: 'number', format: 'double' },
  float: { type: 'number', format: 'float' },
  int32: { type: 'integer', format: 'int32' },
  sint32: { type: 'integer', format: 'sint32' },
  sfixed32: { type: 'integer', format: 'sfixed32' },
  uint32: { type: 'integer', format: 'uint32' },
  fixed32: { type: 'integer', format: 'fixed32' },
  int64: { type: 'string', format: 'int64', examples: ['0'] },
  sint64: { type: 'string', format: 'sint64', examples: ['0'] },
  sfixed64: { type: 'string', format: 'sfixed64', examples: ['0'] },
  uint64: { type: 'string', format: 'uint64', examples: ['0'] },
  fixed64: { type: 'string', format: 'fixed64', examples: ['0'] },
  bool: { type: 'boolean' },
  string: { type: 'string' },
  bytes: { type: 'string', format: 'bytes', examples: ['SGVsbG8='] },
};

const WELL_KNOWN_SCHEMAS: Record<string, JsonSchema> = {
  'google.protobuf.Timestamp': { type: 'string', format: 'date-time' },
  'google.protobuf.Duration': { type: 'string', examples: ['1.5s'] },
  'google.protobuf.FieldMask': { type: 'string', examples: ['name,updateTime'] },
  'google.protobuf.Struct': { type: 'object', additionalProperties: true },
  'google.protobuf.Value': {},
  'google.protobuf.ListValue': { type: 'array', items: {} },
  'google.protobuf.NullValue': { type: 'null' },
  'google.protobuf.Empty': { type: 'object' },
  'google.protobuf.Any': {
    type: 'object',
    properties: { '@type': { type: 'string' } },
    required: ['@type'],
    additionalProperties: true,
  },
  'google.protobuf.DoubleValue': SCALAR_SCHEMAS.double,
  'google.protobuf.FloatValue': SCALAR_SCHEMAS.float,
  'google.protobuf.Int64Value': SCALAR_SCHEMAS.int64,
  'google.protobuf.UInt64Value': SCALAR_SCHEMAS.uint64,
  'google.protobuf.Int32Value': SCALAR_SCHEMAS.int32,
  'google.protobuf.UInt32Value': SCALAR_SCHEMAS.uint32,
  'google.protobuf.BoolValue': SCALAR_SCHEMAS.bool,
  'google.protobuf.StringValue': SCALAR_SCHEMAS.string,
  'google.protobuf.BytesValue': SCALAR_SCHEMAS.bytes,
};

export function isWellKnownType(fullName: string): boolean {
  return fullName in WELL_KNOWN_SCHEMAS;
}

export function messageSchema(
  message: ProtoMessage,
  entryPackage?: string,
  jsonNames = false,
): JsonSchema {
  const wellKnown = WELL_KNOWN_SCHEMAS[message.fullName];
  if (wellKnown) return compact({ ...wellKnown, description: message.description });

  const nameOf = (field: ProtoField) => (jsonNames ? field.jsonName : field.name);
  const required = message.fields.filter(isRequired).map(nameOf);
  return compact({
    type: 'object',
    title: displayName(message.fullName, entryPackage),
    description: message.description,
    deprecated: message.deprecated,
    properties: Object.fromEntries(
      message.fields.map((field) => {
        const name = nameOf(field);
        const schema = fieldSchema(field);
        return [name, name === field.name ? schema : { ...schema, 'x-proto-name': field.name }];
      }),
    ),
    required: required.length > 0 ? required : undefined,
    'x-proto-file': message.file,
  });
}

export function enumSchema(protoEnum: ProtoEnum, entryPackage?: string): JsonSchema {
  const wellKnown = WELL_KNOWN_SCHEMAS[protoEnum.fullName];
  if (wellKnown) return wellKnown;

  return compact({
    type: 'string',
    title: displayName(protoEnum.fullName, entryPackage),
    description: protoEnum.description,
    deprecated: protoEnum.deprecated,
    enum: protoEnum.values.map((value) => value.name),
    'x-proto-file': protoEnum.file,
  });
}

function isRequired(field: ProtoField): boolean {
  if (field.cardinality === 'required') return true;
  const behavior = field.options?.['(google.api.field_behavior)'];
  return Array.isArray(behavior) ? behavior.includes('REQUIRED') : behavior === 'REQUIRED';
}

function fieldSchema(field: ProtoField): JsonSchema {
  const value =
    field.typeKind === 'scalar'
      ? (SCALAR_SCHEMAS[field.type as ProtoScalarType] ?? { format: field.type })
      : refTo(field.type);
  return compact({
    ...shapeOf(field, value),
    description: field.description,
    deprecated: field.deprecated,
    default: field.defaultValue,
    'x-proto-oneof': field.oneof,
    'x-proto-optional': field.cardinality === 'optional' ? true : undefined,
  });
}

function shapeOf(field: ProtoField, value: JsonSchema): JsonSchema {
  if (field.cardinality === 'repeated') return { type: 'array', items: value };
  if (field.cardinality === 'map') {
    return {
      type: 'object',
      additionalProperties: { ...value, 'x-additionalPropertiesName': 'key' },
      'x-proto-type': `map<${field.keyType}, ${field.type}>`,
    };
  }
  return value;
}

function compact(schema: JsonSchema): JsonSchema {
  return Object.fromEntries(Object.entries(schema).filter(([, value]) => value !== undefined));
}
