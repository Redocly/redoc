import type { GrpcCallSource } from '../../types/proto.js';
import type { GrpcFiles } from './names.js';
import type { GrpcSampleInput } from './types.js';
import type { TypedValue } from './typed-value.js';

import { packageOf, parentName, pythonModuleOf, relativeName } from './names.js';
import {
  bracket,
  decodeBase64,
  durationParts,
  fieldMaskPaths,
  integerLiteral,
  timestampSeconds,
} from './layout.js';
import { scalarValue } from './typed-value.js';

const UNIT = '    ';

const INTEGER_TYPES = new Set([
  'int32',
  'int64',
  'uint32',
  'uint64',
  'sint32',
  'sint64',
  'fixed32',
  'fixed64',
  'sfixed32',
  'sfixed64',
]);

const WELL_KNOWN_MODULES: Record<string, string> = {
  'google.protobuf.Any': 'any_pb2',
  'google.protobuf.Duration': 'duration_pb2',
  'google.protobuf.Empty': 'empty_pb2',
  'google.protobuf.FieldMask': 'field_mask_pb2',
  'google.protobuf.Struct': 'struct_pb2',
  'google.protobuf.Value': 'struct_pb2',
  'google.protobuf.ListValue': 'struct_pb2',
  'google.protobuf.NullValue': 'struct_pb2',
  'google.protobuf.Timestamp': 'timestamp_pb2',
};

type Imports = { thirdParty: Set<string>; generated: Set<string> };

/** grpcio with the modules grpcio-tools generates (`*_pb2`, `*_pb2_grpc`). */
export function generatePython({ call, request, files, address, tls }: GrpcSampleInput): string {
  const imports: Imports = { thirdParty: new Set(['import grpc']), generated: new Set() };
  const stubModule = pythonModuleOf(call.file, files, '_pb2_grpc');
  imports.generated.add(stubModule.importLine);
  const service = relativeName(call.service, packageOf(call.file, files));
  const requestCode = pyValue(request, UNIT, imports, files, call.file);

  return [
    ...sortImports(imports.thirdParty),
    '',
    ...sortImports(imports.generated),
    '',
    tls
      ? `with grpc.secure_channel(${pyString(address)}, grpc.ssl_channel_credentials()) as channel:`
      : `with grpc.insecure_channel(${pyString(address)}) as channel:`,
    `${UNIT}stub = ${stubModule.name}.${service}Stub(channel)`,
    `${UNIT}request = ${requestCode}`,
    ...callLines(call),
  ].join('\n');
}

function callLines({ method, kind }: GrpcCallSource): string[] {
  const requests =
    kind === 'client-stream' || kind === 'bidi-stream' ? 'iter([request])' : 'request';
  if (kind === 'server-stream' || kind === 'bidi-stream') {
    return [`${UNIT}for response in stub.${method}(${requests}):`, `${UNIT}${UNIT}print(response)`];
  }
  return [`${UNIT}response = stub.${method}(${requests})`, `${UNIT}print(response)`];
}

function pyValue(
  value: TypedValue,
  indent: string,
  imports: Imports,
  files: GrpcFiles,
  fallbackFile: string,
): string {
  const inner = indent + UNIT;
  switch (value.kind) {
    case 'message': {
      const file = value.type.file ?? fallbackFile;
      const module = pythonModuleOf(file, files, '_pb2');
      imports.generated.add(module.importLine);
      const name = relativeName(value.type.name, packageOf(file, files));
      const args = value.fields.map(
        (field) => `${field.name}=${pyValue(field.value, inner, imports, files, file)}`,
      );
      return bracket(`${module.name}.${name}(`, args, ')', indent, UNIT);
    }
    case 'enum': {
      const file = value.type.file ?? fallbackFile;
      const module = pythonModuleOf(file, files, '_pb2');
      imports.generated.add(module.importLine);
      const scope = parentName(relativeName(value.type.name, packageOf(file, files)));
      return `${module.name}.${scope ? `${scope}.` : ''}${value.value}`;
    }
    case 'scalar':
      return pyScalar(value.type, value.value);
    case 'list':
      return bracket(
        '[',
        value.values.map((item) => pyValue(item, inner, imports, files, fallbackFile)),
        ']',
        indent,
        UNIT,
      );
    case 'map':
      return bracket(
        '{',
        value.entries.map(
          ([key, item]) =>
            `${pyScalar(value.key, key)}: ${pyValue(item, inner, imports, files, fallbackFile)}`,
        ),
        '}',
        indent,
        UNIT,
      );
    case 'wkt':
      return pyWellKnown(value.name, value.value, imports);
  }
}

function pyWellKnown(name: string, json: unknown, imports: Imports): string {
  const module = WELL_KNOWN_MODULES[name] ?? 'wrappers_pb2';
  imports.thirdParty.add(`from google.protobuf import ${module}`);
  const type = `${module}.${name.slice('google.protobuf.'.length)}`;
  switch (name) {
    case 'google.protobuf.Timestamp':
      return `${type}(seconds=${timestampSeconds(json)})`;
    case 'google.protobuf.Duration': {
      const { seconds, nanos } = durationParts(json);
      return nanos ? `${type}(seconds=${seconds}, nanos=${nanos})` : `${type}(seconds=${seconds})`;
    }
    case 'google.protobuf.FieldMask':
      return `${type}(paths=[${fieldMaskPaths(json).map(pyString).join(', ')}])`;
    case 'google.protobuf.NullValue':
      return `${module}.NULL_VALUE`;
    case 'google.protobuf.Struct':
    case 'google.protobuf.Value':
    case 'google.protobuf.ListValue':
    case 'google.protobuf.Empty':
    case 'google.protobuf.Any':
      return `${type}()`;
    default:
      return `${type}(value=${pyScalar(wrappedScalar(name), scalarValue(json))})`;
  }
}

function pyScalar(type: string, value: string | number | boolean): string {
  if (type === 'bool') return value === true || value === 'true' ? 'True' : 'False';
  if (type === 'bytes') return pyBytes(decodeBase64(String(value)));
  if (INTEGER_TYPES.has(type)) return integerLiteral(value);
  if (type === 'double' || type === 'float') return String(Number(value) || 0);
  return pyString(String(value));
}

function pyString(value: string): string {
  return JSON.stringify(value);
}

function pyBytes(raw: string): string {
  let body = '';
  for (const char of raw) {
    const code = char.charCodeAt(0);
    if (char === '"' || char === '\\') body += `\\${char}`;
    else if (code >= 0x20 && code < 0x7f) body += char;
    else body += `\\x${code.toString(16).padStart(2, '0')}`;
  }
  return `b"${body}"`;
}

/** `google.protobuf.UInt64Value` wraps `uint64`. */
function wrappedScalar(name: string): string {
  return name.slice('google.protobuf.'.length, -'Value'.length).toLowerCase();
}

function sortImports(lines: Set<string>): string[] {
  const plain = [...lines].filter((line) => line.startsWith('import ')).sort();
  const from = [...lines].filter((line) => line.startsWith('from ')).sort();
  return [...plain, ...from];
}
