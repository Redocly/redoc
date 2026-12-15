import type { GrpcCallKind } from '../types/proto.js';

/** Keyed by call kind, which is also a method item's `httpVerb`, so `tag-<kind>` colours it. */
export const GRPC_CALL_KIND_LABELS: Record<GrpcCallKind, string> = {
  unary: 'unary',
  'server-stream': 'stream',
  'client-stream': 'stream',
  'bidi-stream': 'stream',
};

export function requestStreams(kind: GrpcCallKind): boolean {
  return kind === 'client-stream' || kind === 'bidi-stream';
}

export function responseStreams(kind: GrpcCallKind): boolean {
  return kind === 'server-stream' || kind === 'bidi-stream';
}
