import type {
  OpenAPIMediaType,
  OpenAPISecurityRequirement,
  OperationInfo,
  OpenApiStoreContext,
} from '../../types/openapi.js';
import {
  type Referenced,
  type SecuritySchemeType,
  type securitySchemeType,
  panelKind,
  schemaKind,
} from '../../types/common.js';
import type {
  CodeSampleSource,
  MediaTypeEntry,
  ParameterEntry,
  SecurityRequirement,
  ServerEntry,
} from '../../services/code-samples/index.js';

import { isRecord, registerSchema, resolveContent, resolveRef } from '../helpers.js';
import {
  admitsEveryReaderOf,
  nestedRbacScope,
  operationRbacScope,
  rbacFrom,
  rbacProp,
  readRbacScope,
  type RbacScope,
} from '../rbac.js';
import { isFormUrlEncodedMediaType, usesItemSchema } from '../../utils/media-type.js';
import { fromSerializedParameter } from '../../utils/serialize-parameter.js';
import { schemaType } from '../../services/schema/propertyBuilder.js';
import { securityRequirements } from './utils/security.js';
import { encodeJsonPointerSegment } from '../../utils/refPointer.js';
import { pickFormFieldEncoding, pickPositionalEncoding } from './utils/form-encoding.js';
import { registerMediaTypeContent } from './register-media-type-content.js';
import { namedOpenApiExamples } from './named-examples.js';
import { parameterList } from './utils/operation.js';
import { resolveOperationServers, toServerEntry } from './utils/servers.js';
import {
  hasOpenApiExampleValue,
  resolveOpenApiExampleValue,
} from './resolve-openapi-example-value.js';

export function buildCodeSampleSource(
  operationInfo: OperationInfo,
  storeCtx: OpenApiStoreContext,
  isWebhook?: boolean,
  href?: string,
  inheritedRbac?: RbacScope,
  readerScopes: readonly RbacScope[] = [],
): CodeSampleSource {
  const doc = storeCtx?.document ?? {};
  const requirements = securityRequirements(operationInfo.security);
  const opServers = buildOperationServers(operationInfo, doc);
  const paramsByLocation = buildParametersByLocation(
    operationInfo,
    doc,
    storeCtx,
    inheritedRbac,
    readerScopes,
  );
  const security = buildSecurityRequirements(requirements, storeCtx?.securitySchemeStore ?? {});
  const requestBodyMap = buildRequestBodyMap(operationInfo, doc, storeCtx);

  return {
    kind: panelKind.CODE_SAMPLE,
    operationType: isWebhook ? 'webhook' : 'http',
    method: operationInfo.httpVerb?.toUpperCase() ?? 'GET',
    path: operationInfo.pathName ?? '/',
    servers: opServers,
    parameters: paramsByLocation,
    security,
    requestBody: requestBodyMap,
    pointer: operationInfo.pathName,
    ...(href && { href }),
    ...(operationInfo.operationId && { openApiOperationId: operationInfo.operationId }),
    ...(operationInfo.summary && { summary: operationInfo.summary }),
  };
}

function buildOperationServers(
  operationInfo: OperationInfo,
  doc: Record<string, unknown>,
): ServerEntry[] {
  const opServers = resolveOperationServers(operationInfo.servers, doc).map(toServerEntry);
  return opServers.length > 0 ? opServers : [{ url: '/' }];
}

/**
 * The parameter's documented example, or `undefined` when nothing is documented. Picks the first
 * non-null of `example`, the named example and the schema `example`, the last two only when every
 * reader of the copy may see them. In a query, a `null` with nothing else documented is empty; the
 * schema's `const`, `examples`, `enum` or `default` outranks it. Elsewhere `null` documents none.
 */
function pickParameterExample(
  loc: ParameterEntry['in'],
  paramExample: unknown,
  namedExample: unknown,
  schemaExample: unknown,
  schema: Record<string, unknown> | undefined,
): unknown {
  const candidates = [paramExample, namedExample, schemaExample];
  const value = candidates.find((candidate) => candidate != null);
  if (value !== undefined || loc !== 'query' || !candidates.includes(null)) return value;
  return schema && declaresSchemaValue(schema) ? undefined : null;
}

function declaresSchemaValue(schema: Record<string, unknown>): boolean {
  return (
    schema.const !== undefined ||
    (Array.isArray(schema.examples) && schema.examples.length > 0) ||
    (Array.isArray(schema.enum) && schema.enum.length > 0) ||
    schema.default !== undefined
  );
}

function buildParametersByLocation(
  operationInfo: OperationInfo,
  doc: Record<string, unknown>,
  storeCtx: OpenApiStoreContext,
  inheritedRbac: RbacScope | undefined,
  readerScopes: readonly RbacScope[],
): CodeSampleSource['parameters'] {
  const rawParams = parameterList(operationInfo.parameters) ?? [];
  const allParams = rawParams.map((p) => storeCtx.resolver.parameter(p)) as {
    name?: string;
    in?: string;
    schema?: Record<string, unknown>;
    content?: Record<string, Referenced<OpenAPIMediaType>>;
    example?: unknown;
    examples?: Record<string, unknown>;
    required?: boolean;
    allowEmptyValue?: boolean;
    style?: string;
    explode?: boolean;
    allowReserved?: boolean;
  }[];

  const paramsByLocation: CodeSampleSource['parameters'] = {
    path: [],
    query: [],
    querystring: [],
    header: [],
    cookie: [],
  };

  const operationScopes = [operationRbacScope(operationInfo, inheritedRbac), ...readerScopes];

  for (const param of allParams) {
    const loc = param.in as ParameterEntry['in'] | undefined;
    if (!loc || !paramsByLocation[loc]) continue;

    const paramContent = resolveContent(doc, param);
    const serializationMime = paramContent ? Object.keys(paramContent)[0] : undefined;
    const rawEffectiveSchema =
      serializationMime && paramContent
        ? (paramContent[serializationMime]?.schema as Record<string, unknown> | undefined)
        : param.schema;

    const effectiveSchema = storeCtx.resolver.schema(rawEffectiveSchema);

    let schemaId: string | undefined;
    if (effectiveSchema && storeCtx) {
      schemaId = registerSchema(storeCtx.schemaStore, storeCtx.hashIndex, {
        kind: schemaKind.JSON_SCHEMA,
        data: effectiveSchema,
      });
    }

    const mediaType = serializationMime ? paramContent?.[serializationMime] : undefined;
    const recordScope = nestedRbacScope(
      nestedRbacScope(readRbacScope(param), readRbacScope(mediaType)),
      readRbacScope(rawEffectiveSchema),
    );
    const seenByEveryReader = (marker: RbacScope | undefined) =>
      [recordScope, ...operationScopes].some((scope) => admitsEveryReaderOf(marker, scope));
    const firstVisible = (examples: unknown) =>
      namedOpenApiExamples(examples, doc).find(
        ({ example, rbac }) => hasOpenApiExampleValue(example) && seenByEveryReader(rbac),
      );
    const schema = isRecord(effectiveSchema) ? effectiveSchema : undefined;
    const ownNamed = firstVisible(param.examples);
    const named =
      ownNamed ??
      (mediaType?.example === undefined ? firstVisible(mediaType?.examples) : undefined);
    const isQuerystring = loc === 'querystring';
    const isWrittenForRequest = !isQuerystring || isFormUrlEncodedMediaType(serializationMime);
    const serialized: unknown = isWrittenForRequest ? named?.example.serializedValue : undefined;
    const fromSerialized =
      ownNamed && !isQuerystring && typeof serialized === 'string'
        ? fromSerializedParameter(
            { ...param, name: param.name ?? '', in: loc, serializationMime },
            serialized,
            ownNamed.example.dataValue,
            schema ? schemaType(schema) : [],
          )
        : serialized;
    const namedExample = named
      ? (fromSerialized ?? resolveOpenApiExampleValue(named.example))
      : mediaType?.example;
    const schemaScope = nestedRbacScope(
      schemaId ? readRbacScope(storeCtx.schemaStore[schemaId]) : undefined,
      readRbacScope(schema),
    );
    const example = pickParameterExample(
      loc,
      param.example,
      namedExample,
      schema && seenByEveryReader(schemaScope) ? schema.example : undefined,
      schema,
    );

    const entry = {
      name: param.name ?? '',
      in: loc,
      required: param.required,
      example,
      // `allowEmptyValue` applies to query parameters only.
      ...(loc === 'query' && param.allowEmptyValue && { allowEmptyValue: true }),
      schemaId,
      serializationMime,
      style: param.style,
      explode: param.explode,
      allowReserved: param.allowReserved,
      ...rbacProp(recordScope),
    };
    if (named?.componentId && example === namedExample) {
      storeCtx.componentExampleOf.set(entry, named.componentId);
    }
    paramsByLocation[loc].push(entry);
  }

  return paramsByLocation;
}

export function buildSecurityRequirements(
  requirements: OpenAPISecurityRequirement[] = [],
  securitySchemeStore: OpenApiStoreContext['securitySchemeStore'],
): SecurityRequirement[] {
  const security: SecurityRequirement[] = [];

  for (const req of requirements) {
    const schemes = Object.entries(req).flatMap(([name, scopes]) => {
      const scheme = securitySchemeStore[name];
      if (!scheme) return [];
      return [
        Object.assign(
          {
            id: scheme.id,
            type: scheme.type as Exclude<SecuritySchemeType, typeof securitySchemeType.MUTUAL_TLS>,
            name: scheme.paramName,
            in: scheme.in as Exclude<typeof scheme.in, 'user' | 'password'>,
            scheme: scheme.scheme,
            bearerFormat: scheme.bearerFormat,
            openIdConnectUrl: scheme.openIdConnectUrl,
            flows: scheme.flows,
            scopes: scopes ?? [],
          },
          rbacFrom(scheme),
        ),
      ];
    });
    if (schemes.length > 0) security.push({ schemes });
  }

  return security;
}

function buildRequestBodyMap(
  operationInfo: OperationInfo,
  doc: Record<string, unknown>,
  storeCtx: OpenApiStoreContext,
): Record<string, MediaTypeEntry> | undefined {
  const rawRequestBody = operationInfo.requestBody as Record<string, unknown> | undefined;
  const requestBody = rawRequestBody
    ? (resolveRef(doc, rawRequestBody) ?? rawRequestBody)
    : undefined;
  const rbContent = resolveContent(doc, requestBody);

  if (!rbContent || !storeCtx) return undefined;

  const bodyScope = nestedRbacScope(readRbacScope(rawRequestBody), readRbacScope(requestBody));
  const requestBodyMap: Record<string, MediaTypeEntry> = {};
  for (const [mediaType, content] of Object.entries(rbContent)) {
    const encoding = pickFormFieldEncoding(mediaType, content.encoding, doc, content.schema);
    const registered = registerMediaTypeContent(
      storeCtx,
      content,
      operationInfo.pointer &&
        `${operationInfo.pointer}/requestBody/content/${encodeJsonPointerSegment(mediaType)}`,
    );
    requestBodyMap[mediaType] = {
      ...registered,
      ...rbacProp(nestedRbacScope(bodyScope, readRbacScope(registered))),
      ...(encoding && { encoding }),
      ...pickPositionalEncoding(mediaType, content, doc),
      ...(usesItemSchema(content) && { isItemSchema: true }),
    };
  }

  return requestBodyMap;
}
