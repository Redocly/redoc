import type { ServerData } from '../../types/common.js';
import type { ApiStore } from '../../types/store.js';
import type { ProtoDefinition, ProtoFile } from '../../types/proto.js';

import { schemaDialect, schemaKind } from '../../types/common.js';
import { createStoreContext, registerSchema } from '../helpers.js';
import { enumSchema, grpcSchemaId, messageSchema } from './toJsonSchema.js';

export function populateGrpcStore(definition: ProtoDefinition, servers?: ServerData[]): ApiStore {
  const { schemaStore, exampleStore, securitySchemeStore, hashIndex } = createStoreContext({});

  for (const message of definition.messages) {
    registerSchema(schemaStore, hashIndex, {
      id: grpcSchemaId(message.fullName),
      kind: schemaKind.JSON_SCHEMA,
      dialect: schemaDialect.PROTOBUF,
      data: messageSchema(message, definition.package),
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

  const declaring = new Set([...definition.messages, ...definition.enums].map(({ file }) => file));
  const grpcFiles = Object.fromEntries(
    definition.files
      .filter((file) => !file.bundled || declaring.has(file.path))
      .map((file) => [
        file.path,
        { package: file.package, goPackage: goPackageOption(file), importRoot: file.importRoot },
      ]),
  );

  return { schemaStore, exampleStore, securitySchemeStore, grpcFiles, servers };
}

function goPackageOption(file: ProtoFile): string | undefined {
  const option = file.options?.go_package;
  return typeof option === 'string' && option ? option : undefined;
}
