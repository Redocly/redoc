import type {
  PropertyType,
  ProtoTypeLabel,
  SchemaNode,
  SwitcherOptionType,
} from '../../types/schema.js';

import { isSchemaNode, switcherLabel } from '../../types/schema.js';

/** The proto type of a field schema written by the gRPC adapter (`int64`, `repeated Shelf`, `map<…>`). */
export function protoTypeOf(schema: SchemaNode): ProtoTypeLabel {
  const mapType = schema['x-proto-type'];
  if (typeof mapType === 'string') return { prefix: '', name: mapType };

  const items = schema.type === 'array' && isSchemaNode(schema.items) ? schema.items : undefined;
  const element = items ?? schema;
  const prefix = items ? 'repeated ' : '';
  const refName = element['x-original-ref']?.split('/').pop();
  if (refName) return { prefix, name: element.title || refName, schemaName: refName };
  return { prefix, name: scalarName(element) };
}

function scalarName(schema: SchemaNode): string {
  if (typeof schema.format === 'string') return schema.format;
  if (schema.type === 'boolean') return 'bool';
  return typeof schema.type === 'string' ? schema.type : 'any';
}

/**
 * Replaces the members of each oneof with one entry, placed where the first member was. The entry
 * is a `oneOf` switcher with one option per member, so expansion and cycle checks treat it like
 * any other switcher.
 */
export function groupProtoOneofs(
  properties: Record<string, PropertyType>,
  schemas: Record<string, SchemaNode>,
): Record<string, PropertyType> {
  const result: Record<string, PropertyType> = {};
  const groups = new Map<string, Record<string, SwitcherOptionType>>();
  for (const [name, property] of Object.entries(properties)) {
    const group = schemas[name]?.['x-proto-oneof'];
    if (typeof group !== 'string') {
      result[name] = property;
      continue;
    }
    let options = groups.get(group);
    if (!options) {
      options = {};
      groups.set(group, options);
      // Proto identifiers have no spaces, so this key cannot clash with a field.
      result[`oneof ${group}`] = {
        type: 'oneof',
        protoOneof: group,
        switcher: { type: 'oneOf', label: switcherLabel.ONE_OF, options },
      };
    }
    options[name] = {
      isDeprecated: Boolean(property.isDeprecated),
      isDefaultMapping: false,
      properties: { [name]: property },
    };
  }
  return result;
}
