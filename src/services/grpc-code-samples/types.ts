import type { GrpcCallSource } from '../../types/proto.js';
import type { GrpcFiles } from './names.js';
import type { TypedValue } from './typed-value.js';

export type GrpcSampleInput = {
  call: GrpcCallSource;
  /** The request as proto3 JSON. */
  sample: unknown;
  /** The same request with its proto types. */
  request: TypedValue;
  files: GrpcFiles;
  address: string;
  tls: boolean;
};
