import protobuf from 'protobufjs';
import descriptorJson from 'protobufjs/google/protobuf/descriptor.json' with { type: 'json' };
import apiJson from 'protobufjs/google/protobuf/api.json' with { type: 'json' };
import typeJson from 'protobufjs/google/protobuf/type.json' with { type: 'json' };
import sourceContextJson from 'protobufjs/google/protobuf/source_context.json' with { type: 'json' };
import annotationsJson from 'protobufjs/google/api/annotations.json' with { type: 'json' };
import httpJson from 'protobufjs/google/api/http.json' with { type: 'json' };

import { clientJson, fieldBehaviorJson, launchStageJson, resourceJson } from './google-api.js';

import type { INamespace } from 'protobufjs';
import type { ProtoOptions } from '../../types/proto.js';

/** `syntax` is set only for the proto2 file; the others are proto3. */
type BundledFile = {
  json: INamespace;
  imports: string[];
  options?: ProtoOptions;
  syntax?: 'proto2';
};

const GOOGLE_API_ANNOTATIONS = {
  go_package: 'google.golang.org/genproto/googleapis/api/annotations;annotations',
};

/**
 * Definitions that resolve without being on the import path: protobuf.js's pre-parsed copies, and
 * the Google API option files converted the same way (`google-api.ts`). protobuf.js's copies inline
 * what they depend on (`annotations` carries `HttpRule` and a stub `MethodOptions`), so they are
 * merged name by name after their real imports are loaded.
 */
const FILES: Record<string, BundledFile> = {
  'google/protobuf/descriptor.proto': { json: descriptorJson, imports: [], syntax: 'proto2' },
  'google/protobuf/api.proto': { json: apiJson, imports: [] },
  'google/protobuf/type.proto': { json: typeJson, imports: [] },
  'google/protobuf/source_context.proto': { json: sourceContextJson, imports: [] },
  'google/api/annotations.proto': {
    json: annotationsJson,
    imports: ['google/api/http.proto', 'google/protobuf/descriptor.proto'],
    options: GOOGLE_API_ANNOTATIONS,
  },
  'google/api/http.proto': { json: httpJson, imports: [], options: GOOGLE_API_ANNOTATIONS },
  'google/api/field_behavior.proto': {
    json: fieldBehaviorJson,
    imports: ['google/protobuf/descriptor.proto'],
    options: GOOGLE_API_ANNOTATIONS,
  },
  'google/api/resource.proto': {
    json: resourceJson,
    imports: ['google/protobuf/descriptor.proto'],
    options: GOOGLE_API_ANNOTATIONS,
  },
  'google/api/client.proto': {
    json: clientJson,
    imports: [
      'google/api/launch_stage.proto',
      'google/protobuf/descriptor.proto',
      'google/protobuf/duration.proto',
    ],
    options: GOOGLE_API_ANNOTATIONS,
  },
  'google/api/launch_stage.proto': {
    json: launchStageJson,
    imports: [],
    options: { go_package: 'google.golang.org/genproto/googleapis/api;api' },
  },
};

const PREFIXES = ['google/protobuf/', 'google/api/'];

/**
 * The bundled path an import refers to, matched on its `google/…` suffix the way protoc
 * include roots usually place it (`third_party/google/api/http.proto` is `google/api/http.proto`).
 */
export function bundledPathOf(importPath: string): string | undefined {
  for (const prefix of PREFIXES) {
    const index = importPath.lastIndexOf(prefix);
    if (index === -1) continue;
    const path = importPath.slice(index);
    if (getBundledFile(path)) return path;
  }
  return undefined;
}

export function getBundledFile(path: string): BundledFile | undefined {
  const file = FILES[path];
  if (file) return file;
  // The well-known types (`timestamp`, `duration`, `struct`, …) ship with protobuf.js itself.
  const json = protobuf.common.get(path);
  return json ? { json, imports: [] } : undefined;
}
