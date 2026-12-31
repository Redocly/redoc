import type { AvroSchema } from '../../../types/asyncapi.js';

type JsonSchemaObject = Record<string, unknown>;

/** A name without a dot belongs to the namespace; a dotted one is already full. */
function toFullName(name: string, namespace: string): string {
  return namespace && !name.includes('.') ? `${namespace}.${name}` : name;
}

function convertPrimitiveType(
  type: string,
  namedTypes: Record<string, JsonSchemaObject>,
  namespace: string,
): JsonSchemaObject {
  switch (type) {
    case 'null':
      return { type: 'null' };
    case 'boolean':
      return { type: 'boolean' };
    case 'int':
    case 'long':
      return { type: 'integer' };
    case 'float':
    case 'double':
      return { type: 'number' };
    case 'bytes':
      return { type: 'string', contentEncoding: 'base64' };
    case 'string':
      return { type: 'string' };
    default: {
      const resolved = namedTypes[toFullName(type, namespace)] ?? namedTypes[type];
      if (resolved) {
        return { ...resolved };
      }
      return { type: 'null' };
    }
  }
}

function convertEnum(schema: AvroSchema): JsonSchemaObject {
  return {
    type: 'string',
    enum: schema.symbols,
    title: schema.name,
    description: schema.doc,
  };
}

function convertFixed(schema: AvroSchema): JsonSchemaObject {
  return {
    type: 'string',
    contentEncoding: 'base64',
    title: schema.name,
    description: schema.doc,
  };
}

function convertRecord(
  schema: AvroSchema,
  namedTypes: Record<string, JsonSchemaObject>,
  namespace: string,
): JsonSchemaObject {
  const properties: Record<string, JsonSchemaObject> = {};
  const required: string[] = [];

  schema.fields?.forEach((field) => {
    properties[field.name] = convertType(field.type, namedTypes, namespace);
    if (field.doc) {
      properties[field.name].description = field.doc;
    }
    if (field.default !== undefined) {
      properties[field.name].default = field.default;
    }
    if (field.default === undefined && !isNullableType(field.type)) {
      required.push(field.name);
    }
  });

  return {
    type: 'object',
    title: schema.name,
    description: schema.doc,
    properties,
    required: required.length > 0 ? required : undefined,
    additionalProperties: false,
  };
}

function isNullableType(type: AvroSchema | string | (string | AvroSchema)[]): boolean {
  if (Array.isArray(type)) {
    return type.some(
      (t) => t === 'null' || (typeof t === 'object' && !Array.isArray(t) && t.type === 'null'),
    );
  }
  return false;
}

function convertArray(
  schema: AvroSchema,
  namedTypes: Record<string, JsonSchemaObject>,
  namespace: string,
): JsonSchemaObject {
  return {
    type: 'array',
    items: convertType(schema.items, namedTypes, namespace),
    description: schema.doc,
  };
}

function convertMap(
  schema: AvroSchema,
  namedTypes: Record<string, JsonSchemaObject>,
  namespace: string,
): JsonSchemaObject {
  return {
    type: 'object',
    additionalProperties: convertType(schema.values, namedTypes, namespace),
    description: schema.doc,
  };
}

function convertUnion(
  types: (string | AvroSchema)[],
  namedTypes: Record<string, JsonSchemaObject>,
  namespace: string,
): JsonSchemaObject {
  const nullIndex = types.findIndex(
    (t) => t === 'null' || (typeof t === 'object' && !Array.isArray(t) && t.type === 'null'),
  );
  if (nullIndex !== -1) {
    const nonNullTypes = [...types];
    nonNullTypes.splice(nullIndex, 1);
    if (nonNullTypes.length === 1) {
      return { ...convertType(nonNullTypes[0], namedTypes, namespace), nullable: true };
    } else {
      return {
        oneOf: nonNullTypes.map((t) => convertType(t, namedTypes, namespace)),
        nullable: true,
      };
    }
  }
  return { oneOf: types.map((t) => convertType(t, namedTypes, namespace)) };
}

function convertType(
  avroType: AvroSchema | string | (string | AvroSchema)[] | undefined,
  namedTypes: Record<string, JsonSchemaObject>,
  namespace: string,
): JsonSchemaObject {
  if (typeof avroType === 'string') {
    return convertPrimitiveType(avroType, namedTypes, namespace);
  }

  if (!avroType) {
    return { type: 'null' };
  }

  let type: JsonSchemaObject = {};
  let fullName: string | undefined;

  if (!Array.isArray(avroType) && typeof avroType.name === 'string') {
    fullName = toFullName(avroType.name, avroType.namespace ?? namespace);
    // Types declared inside this one inherit its namespace.
    namespace = fullName.slice(0, Math.max(fullName.lastIndexOf('.'), 0));
  }

  if (Array.isArray(avroType)) {
    type = convertUnion(avroType, namedTypes, namespace);
  } else if (typeof avroType.type === 'string') {
    switch (avroType.type) {
      case 'record':
        type = convertRecord(avroType, namedTypes, namespace);
        break;
      case 'enum':
        type = convertEnum(avroType);
        break;
      case 'fixed':
        type = convertFixed(avroType);
        break;
      case 'array':
        type = convertArray(avroType, namedTypes, namespace);
        break;
      case 'map':
        type = convertMap(avroType, namedTypes, namespace);
        break;
      default:
        type = convertPrimitiveType(avroType.type, namedTypes, namespace);
    }
  } else if (avroType.items) {
    type = convertArray(avroType, namedTypes, namespace);
  } else if (avroType.values) {
    type = convertMap(avroType, namedTypes, namespace);
  }

  if (!Array.isArray(avroType) && avroType.name && fullName) {
    // A copy, because the caller adds the field's own description and default to `type`.
    namedTypes[fullName] = { ...type };
    namedTypes[avroType.name] ??= { ...type };
  }
  return type;
}

export function avroToJsonSchema(avroSchema: AvroSchema): JsonSchemaObject {
  const namedTypes: Record<string, JsonSchemaObject> = {};
  const jsonSchema = convertType(avroSchema, namedTypes, '');
  return {
    ...jsonSchema,
  };
}
