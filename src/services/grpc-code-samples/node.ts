import type { GrpcCallSource } from '../../types/proto.js';
import type { GrpcSampleInput } from './types.js';
import type { TypedValue } from './typed-value.js';

import { importNameOf, importRootsOf, packageOf, relativeName } from './names.js';
import { bracket, durationParts, fieldMaskPaths, timestampSeconds } from './layout.js';

const UNIT = '  ';

/** @grpc/grpc-js with @grpc/proto-loader: the `.proto` is loaded at runtime, so nothing is generated. */
export function generateNode({ call, request, files, address, tls }: GrpcSampleInput): string {
  const pkg = packageOf(call.file, files);
  const service = relativeName(call.service, pkg);
  const packagePath = pkg
    .split('.')
    .filter(Boolean)
    .map((segment) => (isIdentifier(segment) ? `.${segment}` : `[${jsString(segment)}]`))
    .join('');
  return [
    "import * as grpc from '@grpc/grpc-js';",
    "import * as protoLoader from '@grpc/proto-loader';",
    '',
    `const definition = protoLoader.loadSync(${jsString(importNameOf(call.file, files))}, {`,
    `  includeDirs: [${importRootsOf(files).map(jsString).join(', ')}],`,
    '  keepCase: true,',
    '  longs: String,',
    '  enums: String,',
    '  defaults: true,',
    '  oneofs: true,',
    '});',
    `const { ${service} } = grpc.loadPackageDefinition(definition)${packagePath};`,
    `const client = new ${service}(${jsString(address)}, grpc.credentials.${tls ? 'createSsl' : 'createInsecure'}());`,
    '',
    `const request = ${jsValue(request, '')};`,
    '',
    ...callLines(call),
  ].join('\n');
}

function callLines({ method, kind }: GrpcCallSource): string[] {
  const unaryCallback = [
    '(error, response) => {',
    '  if (error) throw error;',
    '  console.log(response);',
    '}',
  ];
  const listen = [
    "call.on('data', (response) => console.log(response));",
    "call.on('error', (error) => console.error(error));",
    "call.on('end', () => console.log('Stream ended'));",
  ];
  switch (kind) {
    case 'server-stream':
      return [`const call = client.${method}(request);`, ...listen];
    case 'client-stream':
      return [
        `const call = client.${method}(${unaryCallback[0]}`,
        ...unaryCallback.slice(1, -1),
        '});',
        'call.write(request);',
        'call.end();',
      ];
    case 'bidi-stream':
      return [`const call = client.${method}();`, ...listen, 'call.write(request);', 'call.end();'];
    default:
      return [
        `client.${method}(request, ${unaryCallback[0]}`,
        ...unaryCallback.slice(1, -1),
        '});',
      ];
  }
}

function jsValue(value: TypedValue, indent: string): string {
  const inner = indent + UNIT;
  switch (value.kind) {
    case 'message':
      return bracket(
        '{',
        value.fields.map((field) => `${jsKey(field.name)}: ${jsValue(field.value, inner)}`),
        '}',
        indent,
        UNIT,
        ' ',
      );
    case 'enum':
      return jsString(value.value);
    case 'scalar':
      return typeof value.value === 'string' ? jsString(value.value) : String(value.value);
    case 'list':
      return bracket(
        '[',
        value.values.map((item) => jsValue(item, inner)),
        ']',
        indent,
        UNIT,
      );
    case 'map':
      return bracket(
        '{',
        value.entries.map(([key, item]) => `${jsKey(key)}: ${jsValue(item, inner)}`),
        '}',
        indent,
        UNIT,
        ' ',
      );
    case 'wkt':
      return jsPlain(wellKnownValue(value.name, value.value), indent);
  }
}

/** proto-loader takes well-known types as their message shape, not their JSON form. */
function wellKnownValue(name: string, json: unknown): unknown {
  switch (name) {
    case 'google.protobuf.Timestamp':
      return { seconds: timestampSeconds(json), nanos: 0 };
    case 'google.protobuf.Duration':
      return durationParts(json);
    case 'google.protobuf.FieldMask':
      return { paths: fieldMaskPaths(json) };
    case 'google.protobuf.Struct':
      return { fields: structFields(json) };
    case 'google.protobuf.Value':
      return protoValue(json);
    case 'google.protobuf.ListValue':
      return { values: (Array.isArray(json) ? json : []).map(protoValue) };
    case 'google.protobuf.NullValue':
      return 'NULL_VALUE';
    case 'google.protobuf.Empty':
    case 'google.protobuf.Any':
      return {};
    default:
      return { value: json };
  }
}

function structFields(json: unknown): Record<string, unknown> {
  const entries =
    json && typeof json === 'object' && !Array.isArray(json) ? Object.entries(json) : [];
  return Object.fromEntries(entries.map(([key, item]) => [key, protoValue(item)]));
}

function protoValue(json: unknown): unknown {
  if (json === null || json === undefined) return { nullValue: 'NULL_VALUE' };
  if (typeof json === 'number') return { numberValue: json };
  if (typeof json === 'boolean') return { boolValue: json };
  if (typeof json === 'string') return { stringValue: json };
  if (Array.isArray(json)) return { listValue: { values: json.map(protoValue) } };
  return { structValue: { fields: structFields(json) } };
}

function jsPlain(value: unknown, indent: string): string {
  const inner = indent + UNIT;
  if (Array.isArray(value)) {
    return bracket(
      '[',
      value.map((item) => jsPlain(item, inner)),
      ']',
      indent,
      UNIT,
    );
  }
  if (value && typeof value === 'object') {
    return bracket(
      '{',
      Object.entries(value).map(([key, item]) => `${jsKey(key)}: ${jsPlain(item, inner)}`),
      '}',
      indent,
      UNIT,
      ' ',
    );
  }
  return typeof value === 'string' ? jsString(value) : String(value);
}

function jsKey(key: string): string {
  return isIdentifier(key) ? key : jsString(key);
}

function isIdentifier(value: string): boolean {
  return /^[A-Za-z_$][\w$]*$/.test(value);
}

function jsString(value: string): string {
  const escaped = JSON.stringify(value).slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'");
  return `'${escaped}'`;
}
