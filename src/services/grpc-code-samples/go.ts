import type { GrpcCallSource } from '../../types/proto.js';
import type { GoPackage, GrpcFiles } from './names.js';
import type { GrpcSampleInput } from './types.js';
import type { TypedField, TypedValue, TypeRef } from './typed-value.js';

import { goCamelCase, goPackageOf, packageOf, parentName, relativeName } from './names.js';
import {
  bracket,
  decodeBase64,
  durationParts,
  fieldMaskPaths,
  integerLiteral,
  MAX_INLINE,
} from './layout.js';
import { scalarValue } from './typed-value.js';

const UNIT = '  ';

const GO_SCALARS: Record<string, string> = {
  double: 'float64',
  float: 'float32',
  int32: 'int32',
  sint32: 'int32',
  sfixed32: 'int32',
  int64: 'int64',
  sint64: 'int64',
  sfixed64: 'int64',
  uint32: 'uint32',
  fixed32: 'uint32',
  uint64: 'uint64',
  fixed64: 'uint64',
  bool: 'bool',
  string: 'string',
  bytes: '[]byte',
};

const POINTER_HELPERS: Record<string, string> = {
  float64: 'Float64',
  float32: 'Float32',
  int32: 'Int32',
  int64: 'Int64',
  uint32: 'Uint32',
  uint64: 'Uint64',
  bool: 'Bool',
  string: 'String',
};

const KNOWN_PACKAGES = {
  anypb: 'google.golang.org/protobuf/types/known/anypb',
  durationpb: 'google.golang.org/protobuf/types/known/durationpb',
  emptypb: 'google.golang.org/protobuf/types/known/emptypb',
  fieldmaskpb: 'google.golang.org/protobuf/types/known/fieldmaskpb',
  structpb: 'google.golang.org/protobuf/types/known/structpb',
  timestamppb: 'google.golang.org/protobuf/types/known/timestamppb',
  wrapperspb: 'google.golang.org/protobuf/types/known/wrapperspb',
} as const;

type KnownPackage = keyof typeof KNOWN_PACKAGES;

const WELL_KNOWN_PACKAGES: Record<string, KnownPackage> = {
  'google.protobuf.Any': 'anypb',
  'google.protobuf.Duration': 'durationpb',
  'google.protobuf.Empty': 'emptypb',
  'google.protobuf.FieldMask': 'fieldmaskpb',
  'google.protobuf.Struct': 'structpb',
  'google.protobuf.Value': 'structpb',
  'google.protobuf.ListValue': 'structpb',
  'google.protobuf.NullValue': 'structpb',
  'google.protobuf.Timestamp': 'timestamppb',
};

/** Names the sample already uses, which an import alias must not shadow. */
const RESERVED_NAMES = new Set([
  'client',
  'conn',
  'context',
  'credentials',
  'err',
  'grpc',
  'insecure',
  'io',
  'log',
  'main',
  'proto',
  'request',
  'response',
  'stream',
  'time',
  'tls',
  ...Object.keys(KNOWN_PACKAGES),
]);

class GoImports {
  readonly std = new Set(['context', 'log']);
  readonly external = new Set(['google.golang.org/grpc']);
  private readonly generated = new Map<string, string>();

  alias(pkg: GoPackage): string {
    const existing = this.generated.get(pkg.importPath);
    if (existing) return existing;
    const taken = new Set([...RESERVED_NAMES, ...this.generated.values()]);
    let alias = pkg.alias;
    for (let suffix = 2; taken.has(alias); suffix++) alias = `${pkg.alias}${suffix}`;
    this.generated.set(pkg.importPath, alias);
    return alias;
  }

  known(name: KnownPackage): string {
    this.external.add(KNOWN_PACKAGES[name]);
    return name;
  }

  lines(): string[] {
    const groups = [
      [...this.std].sort().map((path) => `  "${path}"`),
      [...this.external].sort().map((path) => `  "${path}"`),
      [...this.generated]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([path, alias]) => `  ${alias} "${path}"`),
    ].filter((group) => group.length > 0);
    const lines = ['import ('];
    for (const [index, group] of groups.entries()) {
      if (index > 0) lines.push('');
      lines.push(...group);
    }
    lines.push(')');
    return lines;
  }
}

type Context = { imports: GoImports; files: GrpcFiles; fallbackFile: string };

/** grpc-go with the stubs protoc-gen-go and protoc-gen-go-grpc generate. */
export function generateGo({ call, request, files, address, tls }: GrpcSampleInput): string {
  const imports = new GoImports();
  const ctx: Context = { imports, files, fallbackFile: call.file };
  const alias = imports.alias(goPackageOf(call.file, files));
  const service = goCamelCase(relativeName(call.service, packageOf(call.file, files)));
  const requestCode = goValue(request, UNIT, ctx);
  if (call.kind === 'server-stream' || call.kind === 'bidi-stream') imports.std.add('io');
  if (tls) imports.std.add('crypto/tls');
  imports.external.add(`google.golang.org/grpc/credentials${tls ? '' : '/insecure'}`);
  const transport = tls ? 'credentials.NewTLS(&tls.Config{})' : 'insecure.NewCredentials()';

  return [
    'package main',
    '',
    ...imports.lines(),
    '',
    'func main() {',
    `  conn, err := grpc.NewClient(${goString(address)}, grpc.WithTransportCredentials(${transport}))`,
    ...fatalOnError('  '),
    '  defer conn.Close()',
    '',
    `  client := ${alias}.New${service}Client(conn)`,
    `  request := ${requestCode}`,
    '',
    ...callLines(call),
    '}',
  ].join('\n');
}

function callLines({ method, kind }: GrpcCallSource): string[] {
  const name = goCamelCase(method);
  const receiveLoop = [
    '  for {',
    '    response, err := stream.Recv()',
    '    if err == io.EOF {',
    '      break',
    '    }',
    ...fatalOnError('    '),
    '    log.Println(response)',
    '  }',
  ];
  const send = ['  if err := stream.Send(request); err != nil {', '    log.Fatal(err)', '  }'];
  switch (kind) {
    case 'server-stream':
      return [
        `  stream, err := client.${name}(context.Background(), request)`,
        ...fatalOnError('  '),
        ...receiveLoop,
      ];
    case 'client-stream':
      return [
        `  stream, err := client.${name}(context.Background())`,
        ...fatalOnError('  '),
        ...send,
        '  response, err := stream.CloseAndRecv()',
        ...fatalOnError('  '),
        '  log.Println(response)',
      ];
    case 'bidi-stream':
      return [
        `  stream, err := client.${name}(context.Background())`,
        ...fatalOnError('  '),
        ...send,
        '  if err := stream.CloseSend(); err != nil {',
        '    log.Fatal(err)',
        '  }',
        ...receiveLoop,
      ];
    default:
      return [
        `  response, err := client.${name}(context.Background(), request)`,
        ...fatalOnError('  '),
        '  log.Println(response)',
      ];
  }
}

function fatalOnError(indent: string): string[] {
  return [`${indent}if err != nil {`, `${indent}  log.Fatal(err)`, `${indent}}`];
}

/** `elided`: inside a slice or map of messages, where Go allows `{...}` for `&T{...}`. */
function goValue(value: TypedValue, indent: string, ctx: Context, elided = false): string {
  const inner = indent + UNIT;
  switch (value.kind) {
    case 'message': {
      const type = typeName(value.type, ctx);
      const entries = value.fields.map((field) => goField(field, type, inner, ctx));
      return keyed(elided ? '{' : `&${type}{`, entries, indent);
    }
    case 'enum':
      return enumValue(value.type, value.value, ctx);
    case 'scalar':
      return goScalar(value.type, value.value);
    case 'list':
      return bracket(
        `[]${goType(value.item, ctx)}{`,
        value.values.map((item) => goValue(item, inner, ctx, value.item.kind === 'message')),
        '}',
        indent,
        UNIT,
      );
    case 'map':
      return keyed(
        `map[${GO_SCALARS[value.key] ?? 'string'}]${goType(value.value, ctx)}{`,
        value.entries.map(([key, item]) => [
          goScalar(value.key, key),
          goValue(item, inner, ctx, value.value.kind === 'message'),
        ]),
        indent,
      );
    case 'wkt':
      return goWellKnown(value.name, value.value, ctx);
  }
}

function goField(
  field: TypedField,
  parentType: string,
  indent: string,
  ctx: Context,
): [string, string] {
  const name = goCamelCase(field.name);
  if (field.oneof) {
    return [
      goCamelCase(field.oneof),
      `&${parentType}_${name}{${name}: ${goValue(field.value, indent, ctx)}}`,
    ];
  }
  if (field.optional && field.value.kind === 'scalar' && field.value.type !== 'bytes') {
    const helper = POINTER_HELPERS[GO_SCALARS[field.value.type] ?? 'string'];
    ctx.imports.external.add('google.golang.org/protobuf/proto');
    return [name, `proto.${helper}(${goScalar(field.value.type, field.value.value)})`];
  }
  if (field.optional && field.value.kind === 'enum') {
    return [name, `${goValue(field.value, indent, ctx)}.Enum()`];
  }
  return [name, goValue(field.value, indent, ctx)];
}

/** gofmt layout: one line when short, else one entry per line with runs of one-line values aligned. */
function keyed(open: string, entries: Array<[string, string]>, indent: string): string {
  if (entries.length === 0) return `${open}}`;
  const inline = `${open}${entries.map(([key, value]) => `${key}: ${value}`).join(', ')}}`;
  if (inline.length <= MAX_INLINE && !inline.includes('\n')) return inline;

  const lines: string[] = [];
  let run: Array<[string, string]> = [];
  const flush = () => {
    const width = Math.max(0, ...run.map(([key]) => key.length + 1));
    for (const [key, value] of run)
      lines.push(`${indent}${UNIT}${`${key}:`.padEnd(width)} ${value},`);
    run = [];
  };
  for (const entry of entries) {
    if (entry[1].includes('\n')) {
      flush();
      lines.push(`${indent}${UNIT}${entry[0]}: ${entry[1]},`);
    } else {
      run.push(entry);
    }
  }
  flush();
  return `${open}\n${lines.join('\n')}\n${indent}}`;
}

function typeName(type: Extract<TypeRef, { kind: 'message' | 'enum' }>, ctx: Context): string {
  const file = type.file ?? ctx.fallbackFile;
  const alias = ctx.imports.alias(goPackageOf(file, ctx.files));
  return `${alias}.${goCamelCase(relativeName(type.name, packageOf(file, ctx.files)))}`;
}

/** protoc-gen-go prefixes a value with its enum's name, or with the enclosing message's for a nested enum. */
function enumValue(type: Extract<TypeRef, { kind: 'enum' }>, value: string, ctx: Context): string {
  const file = type.file ?? ctx.fallbackFile;
  const alias = ctx.imports.alias(goPackageOf(file, ctx.files));
  const relative = relativeName(type.name, packageOf(file, ctx.files));
  return `${alias}.${goCamelCase(parentName(relative) || relative)}_${value}`;
}

function goType(type: TypeRef, ctx: Context): string {
  switch (type.kind) {
    case 'message':
      return `*${typeName(type, ctx)}`;
    case 'enum':
      return typeName(type, ctx);
    case 'scalar':
      return GO_SCALARS[type.type] ?? 'string';
    case 'wkt': {
      const pkg = ctx.imports.known(WELL_KNOWN_PACKAGES[type.name] ?? 'wrapperspb');
      const name = `${pkg}.${type.name.slice('google.protobuf.'.length)}`;
      return type.name === 'google.protobuf.NullValue' ? name : `*${name}`;
    }
  }
}

function goWellKnown(name: string, json: unknown, ctx: Context): string {
  const pkg = ctx.imports.known(WELL_KNOWN_PACKAGES[name] ?? 'wrapperspb');
  switch (name) {
    case 'google.protobuf.Timestamp':
      return `${pkg}.Now()`;
    case 'google.protobuf.Duration': {
      const { seconds, nanos } = durationParts(json);
      ctx.imports.std.add('time');
      return `${pkg}.New(${seconds * 1000 + Math.round(nanos / 1e6)} * time.Millisecond)`;
    }
    case 'google.protobuf.FieldMask':
      return `&${pkg}.FieldMask{Paths: []string{${fieldMaskPaths(json).map(goString).join(', ')}}}`;
    case 'google.protobuf.Value':
      return `${pkg}.NewNullValue()`;
    case 'google.protobuf.NullValue':
      return `${pkg}.NullValue_NULL_VALUE`;
    case 'google.protobuf.Struct':
    case 'google.protobuf.ListValue':
    case 'google.protobuf.Empty':
    case 'google.protobuf.Any':
      return `&${pkg}.${name.slice('google.protobuf.'.length)}{}`;
    default: {
      const wrapper = name.slice('google.protobuf.'.length, -'Value'.length);
      const literal = goScalar(wrapper.toLowerCase(), scalarValue(json));
      return `${pkg}.${wrapper}(${literal})`;
    }
  }
}

function goScalar(type: string, value: string | number | boolean): string {
  if (type === 'bool') return value === true || value === 'true' ? 'true' : 'false';
  if (type === 'bytes') return `[]byte(${goString(decodeBase64(String(value)))})`;
  if (type === 'string') return goString(String(value));
  if (type === 'double' || type === 'float') return String(Number(value) || 0);
  return integerLiteral(value);
}

function goString(value: string): string {
  return JSON.stringify(value);
}
