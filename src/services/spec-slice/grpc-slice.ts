import type {
  ProtoDefinition,
  ProtoEnum,
  ProtoField,
  ProtoFile,
  ProtoHttpRule,
  ProtoMessage,
  ProtoMethod,
  ProtoOptions,
  ProtoRange,
  ProtoReserved,
  ProtoService,
} from '../../types/proto.js';
import type { SpecSliceScope } from './types.js';

import { isWellKnownType } from '../../adapters/grpc/toJsonSchema.js';
import { toJsonName } from '../proto/json-name.js';
import { isRecord } from '../../utils/is-record.js';

type Declaration = ProtoMessage | ProtoEnum;

type Syntax = ProtoDefinition['syntax'];

const HTTP_VERBS = new Set(['get', 'put', 'post', 'delete', 'patch']);

/** Built once per definition, so a page costs the size of its slice, not of the API. */
type ProtoIndex = {
  declarations: ReadonlyMap<string, Declaration>;
  enums: ReadonlySet<string>;
  /** Each declaration's position in the definition; files by their position in `files`. */
  order: ReadonlyMap<string, number>;
  children: ReadonlyMap<string, readonly Declaration[]>;
  /** Every declaration and package name, with each package's prefixes: what a name can resolve to. */
  symbols: ReadonlySet<string>;
  files: ReadonlyMap<string, ProtoFile>;
};

const indexes = new WeakMap<ProtoDefinition, ProtoIndex>();

/**
 * The `.proto` text of what a page shows: the method's rpc, the type, or on the overview every
 * service and type, with the messages and enums they use up to `maxRefDepth` references away (all
 * when absent). Well-known types are named, not declared. `undefined` when the scope names nothing
 * in `definition`.
 */
export function extractGrpcSlice(
  definition: ProtoDefinition,
  scope: SpecSliceScope,
  maxRefDepth?: number,
): string | undefined {
  const index = indexOf(definition);
  const isDeclared = (name: string): boolean =>
    index.declarations.has(name) && !isWellKnownType(name);

  let services: Array<{ service: ProtoService; methods: ProtoMethod[] }>;
  let roots: string[];
  if (scope.kind === 'grpc-method') {
    const service = definition.services.find((entry) => entry.fullName === scope.service);
    const method = service?.methods.find((entry) => entry.name === scope.method);
    if (service === undefined || method === undefined) return undefined;
    services = [{ service, methods: [method] }];
    roots = [method.requestType, method.responseType].filter(isDeclared);
  } else if (scope.kind === 'grpc-type' && isDeclared(scope.name)) {
    services = [];
    roots = [scope.name];
  } else if (scope.kind === 'document') {
    services = definition.services.map((service) => ({ service, methods: service.methods }));
    roots = [...index.declarations.keys()].filter(isDeclared);
  } else {
    return undefined;
  }

  const { included, leftOut } = collectTypes(roots, index, isDeclared, maxRefDepth);
  const shells = new Set<string>();
  for (const name of included) {
    let parent = index.declarations.get(name)?.parent;
    while (parent !== undefined && !included.has(parent) && !shells.has(parent)) {
      shells.add(parent);
      parent = index.declarations.get(parent)?.parent;
    }
  }

  const printer = createPrinter(definition, index, included, shells);
  const topLevel = new Map<string, Declaration[]>();
  for (const name of [...included, ...shells]) {
    const declaration = index.declarations.get(name);
    if (declaration === undefined || declaration.parent !== undefined) continue;
    topLevel.set(declaration.file, [...(topLevel.get(declaration.file) ?? []), declaration]);
  }
  const serviceFiles = new Set(services.map(({ service }) => service.file));
  const rank = (file: string): number =>
    serviceFiles.has(file) ? -1 : (index.order.get(file) ?? 0);
  const files = [...new Set([...serviceFiles, ...topLevel.keys()])].sort(
    (a, b) => rank(a) - rank(b),
  );

  const blocks: string[] = [];
  for (const file of files) {
    blocks.push(printer.fileHeader(file));
    for (const { service, methods } of services) {
      if (service.file === file) blocks.push(printer.service(service, methods));
    }
    const declarations = (topLevel.get(file) ?? []).sort(
      (a, b) => (index.order.get(a.fullName) ?? 0) - (index.order.get(b.fullName) ?? 0),
    );
    blocks.push(...declarations.map((declaration) => printer.declaration(declaration, '')));
  }
  if (leftOut.length > 0) {
    const references = maxRefDepth === 1 ? 'reference' : 'references';
    blocks.push(
      `// Types more than ${maxRefDepth} ${references} away are not included: ${leftOut.join(', ')}`,
    );
  }
  return blocks.join('\n\n');
}

function indexOf(definition: ProtoDefinition): ProtoIndex {
  const cached = indexes.get(definition);
  if (cached !== undefined) return cached;
  const declarations = new Map<string, Declaration>();
  const order = new Map<string, number>();
  const children = new Map<string, Declaration[]>();
  const symbols = new Set<string>();
  const files = new Map(definition.files.map((file) => [file.path, file]));
  definition.files.forEach((file, position) => {
    order.set(file.path, position);
    for (let pkg = file.package; pkg; pkg = parentName(pkg)) symbols.add(pkg);
  });
  for (const declaration of [...definition.messages, ...definition.enums]) {
    order.set(declaration.fullName, declarations.size);
    declarations.set(declaration.fullName, declaration);
    symbols.add(declaration.fullName);
    if (declaration.parent !== undefined) {
      children.set(declaration.parent, [...(children.get(declaration.parent) ?? []), declaration]);
    }
  }
  const index: ProtoIndex = {
    declarations,
    enums: new Set(definition.enums.map((protoEnum) => protoEnum.fullName)),
    order,
    children,
    symbols,
    files,
  };
  indexes.set(definition, index);
  return index;
}

/** The types `roots` use, breadth first, and the declared ones past `maxRefDepth`. */
function collectTypes(
  roots: string[],
  index: ProtoIndex,
  isDeclared: (name: string) => boolean,
  maxRefDepth = Infinity,
): { included: Set<string>; leftOut: string[] } {
  const included = new Set(roots);
  const leftOut = new Set<string>();
  const queue = roots.map((name) => ({ name, depth: 0 }));
  for (let position = 0; position < queue.length; position++) {
    const { name, depth } = queue[position];
    const declaration = index.declarations.get(name);
    if (declaration === undefined || index.enums.has(name)) continue;
    for (const field of (declaration as ProtoMessage).fields) {
      if (field.typeKind === 'scalar' || !isDeclared(field.type) || included.has(field.type)) {
        continue;
      }
      if (depth + 1 > maxRefDepth) {
        leftOut.add(field.type);
        continue;
      }
      included.add(field.type);
      queue.push({ name: field.type, depth: depth + 1 });
    }
  }
  return { included, leftOut: [...leftOut] };
}

function createPrinter(
  definition: ProtoDefinition,
  index: ProtoIndex,
  included: ReadonlySet<string>,
  shells: ReadonlySet<string>,
) {
  /** What `name` refers to when a declaration inside `scope` writes it, as protoc resolves it. */
  const resolve = (name: string, scope: string): string | undefined => {
    const first = name.split('.')[0];
    for (let outer: string | undefined = scope; outer !== undefined; outer = parentName(outer)) {
      if (index.symbols.has(`${outer}.${first}`)) return `${outer}.${name}`;
    }
    return index.symbols.has(first) ? name : undefined;
  };
  /** The shortest name that resolves to `target` inside `scope`, else `.<full name>`. */
  const typeName = (target: string, scope: string): string => {
    const segments = target.split('.');
    for (let start = segments.length - 1; start >= 0; start--) {
      const name = segments.slice(start).join('.');
      if (resolve(name, scope) === target) return name;
    }
    return `.${target}`;
  };

  /** The syntax of `file`, or the entry file's when the definition does not list it. */
  const syntaxOf = (file: string): Syntax => index.files.get(file)?.syntax ?? definition.syntax;

  /** `option deprecated` and the edition features an entry sets apart from its file. */
  const declarationOptions = (
    entry: { file: string; deprecated?: boolean; options?: ProtoOptions },
    indent: string,
  ): string[] => [
    ...(entry.deprecated ? [`${indent}option deprecated = true;`] : []),
    ...featureAssignments(entry.options, index.files.get(entry.file)?.options).map(
      (assignment) => `${indent}option ${assignment};`,
    ),
  ];

  const fieldLines = (field: ProtoField, owner: ProtoMessage, indent: string): string[] => {
    const syntax = syntaxOf(owner.file);
    const label =
      field.cardinality === 'map' || (syntax === 'editions' && field.cardinality !== 'repeated')
        ? ''
        : field.cardinality === 'singular'
          ? syntax === 'proto2' && field.oneof === undefined
            ? 'optional '
            : ''
          : `${field.cardinality} `;
    const options = [
      ...(field.defaultValue === undefined
        ? []
        : [`default = ${defaultLiteral(field.defaultValue, field.typeKind)}`]),
      ...(field.deprecated ? ['deprecated = true'] : []),
      ...(field.jsonName === toJsonName(field.name)
        ? []
        : [`json_name = ${JSON.stringify(field.jsonName)}`]),
      ...featureAssignments(field.options),
    ];
    const optionList = options.length > 0 ? ` [${options.join(', ')}]` : '';
    const group = field.group ? index.declarations.get(field.type) : undefined;
    if (group !== undefined) {
      return [
        `${indent}${label}group ${group.name} = ${field.number}${optionList} {`,
        ...messageBody(group as ProtoMessage, `${indent}  `),
        `${indent}}`,
      ];
    }
    const type = field.typeKind === 'scalar' ? field.type : typeName(field.type, owner.fullName);
    const declared =
      field.cardinality === 'map' ? `map<${field.keyType}, ${type}>` : `${label}${type}`;
    return [`${indent}${declared} ${field.name} = ${field.number}${optionList};`];
  };

  const messageBody = (protoMessage: ProtoMessage, inner: string): string[] => {
    const body: string[] = [];
    const groups = new Set<string>();
    if (shells.has(protoMessage.fullName)) {
      body.push(`${inner}// Other fields are not shown.`);
    } else {
      body.push(...declarationOptions(protoMessage, inner));
      const printedOneofs = new Set<string>();
      for (const field of protoMessage.fields) {
        if (field.group) groups.add(field.type);
        const oneof = protoMessage.oneofs.find((entry) => entry.name === field.oneof);
        if (oneof === undefined) {
          body.push(
            ...comment(field.description, inner),
            ...fieldLines(field, protoMessage, inner),
          );
        } else if (!printedOneofs.has(oneof.name)) {
          printedOneofs.add(oneof.name);
          body.push(...comment(oneof.description, inner), `${inner}oneof ${oneof.name} {`);
          for (const member of protoMessage.fields.filter((entry) => entry.oneof === oneof.name)) {
            body.push(
              ...comment(member.description, `${inner}  `),
              ...fieldLines(member, protoMessage, `${inner}  `),
            );
          }
          body.push(`${inner}}`);
        }
      }
      body.push(...reservedLines(protoMessage.reserved, syntaxOf(protoMessage.file), inner));
      if (protoMessage.extensionRanges?.length) {
        body.push(`${inner}extensions ${protoMessage.extensionRanges.map(rangeText).join(', ')};`);
      }
    }
    for (const nested of index.children.get(protoMessage.fullName) ?? []) {
      if (groups.has(nested.fullName)) continue;
      if (!included.has(nested.fullName) && !shells.has(nested.fullName)) continue;
      if (body.length > 0) body.push('');
      body.push(declaration(nested, inner));
    }
    return body;
  };

  const message = (protoMessage: ProtoMessage, indent: string): string => {
    const body = messageBody(protoMessage, `${indent}  `);
    const head = [
      ...comment(protoMessage.description, indent),
      `${indent}${visibilityPrefix(protoMessage)}message ${protoMessage.name} {`,
    ];
    return body.length === 0
      ? [...head.slice(0, -1), `${head[head.length - 1]}}`].join('\n')
      : [...head, ...body, `${indent}}`].join('\n');
  };

  const protoEnum = (declaration: ProtoEnum, indent: string): string => {
    const inner = `${indent}  `;
    return [
      ...comment(declaration.description, indent),
      `${indent}${visibilityPrefix(declaration)}enum ${declaration.name} {`,
      ...(declaration.values.some((value) => value.aliasOf !== undefined)
        ? [`${inner}option allow_alias = true;`]
        : []),
      ...declarationOptions(declaration, inner),
      ...declaration.values.flatMap((value) => [
        ...comment(value.description, inner),
        `${inner}${value.name} = ${value.number}${value.deprecated ? ' [deprecated = true]' : ''};`,
      ]),
      ...reservedLines(declaration.reserved, syntaxOf(declaration.file), inner),
      `${indent}}`,
    ].join('\n');
  };

  const declaration = (entry: Declaration, indent: string): string =>
    index.enums.has(entry.fullName)
      ? protoEnum(entry as ProtoEnum, indent)
      : message(entry as ProtoMessage, indent);

  const rpcLines = (method: ProtoMethod, scope: string): string[] => {
    const request = `${method.requestStream ? 'stream ' : ''}${typeName(method.requestType, scope)}`;
    const response = `${method.responseStream ? 'stream ' : ''}${typeName(method.responseType, scope)}`;
    const rpc = `  rpc ${method.name}(${request}) returns (${response})`;
    const options = [
      ...(method.deprecated ? ['    option deprecated = true;'] : []),
      ...(method.idempotencyLevel
        ? [`    option idempotency_level = ${method.idempotencyLevel};`]
        : []),
      ...httpOptionLines(method.http, '    '),
    ];
    return [
      ...comment(method.description, '  '),
      ...(options.length === 0 ? [`${rpc};`] : [`${rpc} {`, ...options, '  }']),
    ];
  };

  const service = (protoService: ProtoService, methods: ProtoMethod[]): string =>
    [
      ...comment(protoService.description, ''),
      `service ${protoService.name} {`,
      ...declarationOptions(protoService, '  '),
      ...methods.flatMap((method, position) => [
        ...(position > 0 ? [''] : []),
        ...rpcLines(method, protoService.fullName),
      ]),
      '}',
    ].join('\n');

  const fileHeader = (path: string): string => {
    const file = index.files.get(path);
    const syntax = syntaxOf(path);
    return [
      [
        `// ${path}`,
        syntax === 'editions' ? `edition = "${file?.edition ?? ''}";` : `syntax = "${syntax}";`,
      ],
      file?.package ? [`package ${file.package};`] : [],
      [
        ...(file?.imports ?? []).map((name) => `import ${JSON.stringify(name)};`),
        ...(file?.weakImports ?? []).map((name) => `import weak ${JSON.stringify(name)};`),
      ],
      featureAssignments(file?.options).map((assignment) => `option ${assignment};`),
    ]
      .filter((lines) => lines.length > 0)
      .map((lines) => lines.join('\n'))
      .join('\n\n');
  };

  return { declaration, fileHeader, service };
}

function visibilityPrefix({ visibility }: Declaration): string {
  return visibility ? `${visibility} ` : '';
}

/** `features.<name> = <value>` for each edition feature `options` sets that `inherited` does not set the same. */
function featureAssignments(options?: ProtoOptions, inherited?: ProtoOptions): string[] {
  const features = options?.features;
  if (!isRecord(features)) return [];
  const outer = isRecord(inherited?.features) ? inherited.features : {};
  return Object.entries(features).flatMap(([name, value]) =>
    (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') &&
    outer[name] !== value
      ? [`features.${name} = ${value}`]
      : [],
  );
}

/** Field names print as strings before editions and as identifiers in editions files. */
function reservedLines(
  reserved: ProtoReserved | undefined,
  syntax: Syntax,
  indent: string,
): string[] {
  if (reserved === undefined) return [];
  const names = reserved.names.map((name) => (syntax === 'editions' ? name : JSON.stringify(name)));
  return [reserved.ranges.map(rangeText), names]
    .filter((entries) => entries.length > 0)
    .map((entries) => `${indent}reserved ${entries.join(', ')};`);
}

function rangeText({ start, end }: ProtoRange): string {
  return start === end ? String(start) : `${start} to ${end}`;
}

/** `google.api.http` as the rule it was written as: the first binding, then `additional_bindings`. */
function httpOptionLines(rules: ProtoHttpRule[] | undefined, indent: string): string[] {
  const [first, ...additional] = rules ?? [];
  if (first === undefined) return [];
  const inner = `${indent}  `;
  const lines = [`${indent}option (google.api.http) = {`, ...httpRuleLines(first, inner)];
  for (const rule of additional) {
    lines.push(`${inner}additional_bindings {`, ...httpRuleLines(rule, `${inner}  `), `${inner}}`);
  }
  lines.push(`${indent}};`);
  return lines;
}

function httpRuleLines(rule: ProtoHttpRule, indent: string): string[] {
  const verb = rule.method.toLowerCase();
  const pattern = HTTP_VERBS.has(verb)
    ? [`${indent}${verb}: ${JSON.stringify(rule.path)}`]
    : [
        `${indent}custom {`,
        `${indent}  kind: ${JSON.stringify(rule.method)}`,
        `${indent}  path: ${JSON.stringify(rule.path)}`,
        `${indent}}`,
      ];
  return [
    ...pattern,
    ...(rule.body === undefined ? [] : [`${indent}body: ${JSON.stringify(rule.body)}`]),
    ...(rule.responseBody === undefined
      ? []
      : [`${indent}response_body: ${JSON.stringify(rule.responseBody)}`]),
  ];
}

function defaultLiteral(
  value: string | number | boolean,
  typeKind: ProtoField['typeKind'],
): string {
  if (typeKind === 'enum') return String(value);
  if (typeof value !== 'number' || Number.isFinite(value)) return JSON.stringify(value);
  if (Number.isNaN(value)) return 'nan';
  return value > 0 ? 'inf' : '-inf';
}

function parentName(name: string): string | undefined {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? undefined : name.slice(0, dot);
}

/** A host may replace a description with its parsed Markdoc; only text prints as a comment. */
function comment(text: unknown, indent: string): string[] {
  if (typeof text !== 'string' || text === '') return [];
  return text.split('\n').map((line) => `${indent}//${line === '' ? '' : ` ${line}`}`);
}
