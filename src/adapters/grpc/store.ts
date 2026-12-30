import type { ServerData } from '../../types/common.js';
import type { ApiStore } from '../../types/store.js';
import type { ProtoDefinition } from '../../types/proto.js';

import { schemaDialect, schemaKind } from '../../types/common.js';
import { createStoreContext, registerSchema } from '../helpers.js';
import { enumSchema, grpcSchemaId, messageSchema } from './toJsonSchema.js';

export function populateGrpcStore(
  definition: ProtoDefinition,
  { servers, jsonNames }: { servers?: ServerData[]; jsonNames?: boolean } = {},
): ApiStore {
  const { schemaStore, exampleStore, securitySchemeStore, hashIndex } = createStoreContext({});

  for (const message of definition.messages) {
    registerSchema(schemaStore, hashIndex, {
      id: grpcSchemaId(message.fullName),
      kind: schemaKind.JSON_SCHEMA,
      dialect: schemaDialect.PROTOBUF,
      data: messageSchema(message, definition.package, jsonNames),
    });
  }
  for (const protoEnum of definition.enums) {
    registerSchema(schemaStore, hashIndex, {
      id: grpcSchemaId(protoEnum.fullName),
      kind: schemaKind.JSON_SCHEMA,
      dialect: schemaDialect.PROTOBUF,
      data: enumSchema(protoEnum, definition.package),
    });
  }

  return { schemaStore, exampleStore, securitySchemeStore, servers };
}
