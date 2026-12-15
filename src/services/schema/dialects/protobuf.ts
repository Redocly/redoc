import type { SchemaProcessorDialect } from '../../../types/schema.js';

import { schemaDialect } from '../../../types/common.js';
import { jsonSchemaDialect } from './jsonSchema.js';

export const ProtobufDialectId = schemaDialect.PROTOBUF;

/** JSON Schema written by the gRPC adapter, shown with proto type names and oneof groups. */
export const protobufDialect: SchemaProcessorDialect = {
  id: ProtobufDialectId,
  process: (schema, document, options) =>
    jsonSchemaDialect.process(schema, document, { ...options, protobuf: true }),
};
