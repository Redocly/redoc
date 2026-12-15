import type { GrpcCallSource } from '../../types/proto.js';
import type { SchemaEntry } from '../../types/store.js';
import type { GrpcFiles } from './names.js';
import type { GrpcSampleInput } from './types.js';

import { toTypedValue } from './typed-value.js';
import { generateGrpcurl } from './grpcurl.js';
import { generateNode } from './node.js';
import { generatePython } from './python.js';
import { generateGo } from './go.js';

/** The same keys as the HTTP code samples, so a picked language carries across spec types. */
export const GRPC_SAMPLE_LANGUAGES = [
  { key: 'curl', lang: 'curl', title: 'grpcurl' },
  { key: 'node', lang: 'Node.js', title: 'Node.js' },
  { key: 'python', lang: 'Python', title: 'Python' },
  { key: 'go', lang: 'Go', title: 'Go' },
] as const;

export type GrpcSampleLanguage = (typeof GRPC_SAMPLE_LANGUAGES)[number]['key'];

export const GRPC_PLACEHOLDER_ADDRESS = 'localhost:50051';

const GENERATORS: Record<GrpcSampleLanguage, (input: GrpcSampleInput) => string> = {
  curl: generateGrpcurl,
  node: generateNode,
  python: generatePython,
  go: generateGo,
};

export function isGrpcSampleLanguage(key: string): key is GrpcSampleLanguage {
  return key in GENERATORS;
}

export type GrpcCodeSampleRequest = {
  call: GrpcCallSource;
  requestSchemaId: string;
  sample: unknown;
  schemas: Record<string, SchemaEntry>;
  files: GrpcFiles;
  /** A configured server URL; the placeholder address without one. */
  server?: string;
};

/** `grpcs://` is TLS; `grpc://` or no scheme is plaintext. The address carries no scheme. */
function grpcTarget(server = GRPC_PLACEHOLDER_ADDRESS): { address: string; tls: boolean } {
  const scheme = /^(grpcs?):\/\//.exec(server);
  return {
    address: scheme ? server.slice(scheme[0].length) : server,
    tls: scheme?.[1] === 'grpcs',
  };
}

export function generateGrpcCodeSample(
  language: GrpcSampleLanguage,
  { call, requestSchemaId, sample, schemas, files, server }: GrpcCodeSampleRequest,
): string {
  return GENERATORS[language]({
    call,
    sample,
    request: toTypedValue(requestSchemaId, sample, schemas),
    files,
    ...grpcTarget(server),
  });
}
