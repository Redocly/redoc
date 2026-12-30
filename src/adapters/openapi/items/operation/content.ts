import type { Node } from '@redocly/markdoc';
import type {
  ApiItemContent,
  ContentNode,
  ItemContentNode,
  MediaTypeContent,
  PanelNode,
  ParameterData,
  SecurityRefsNode,
} from '../../../../types/content.js';
import type {
  NormalizedCallback,
  NormalizedCallbackOperation,
  OpenAPIHeader,
  OpenAPIEncoding,
  OpenAPIMediaType,
  OpenAPIRequestBody,
  OpenAPIResponse,
  OpenAPISchema,
  OpenAPIServer,
  OpenApiStoreContext,
  OperationInfo,
} from '../../../../types/openapi.js';
import type { RawExampleType } from '../../../../types/schema.js';
import type { StoreContext } from '../../../../types/store.js';
import type { ApiDocsOptions } from '../../../../types/options.js';
import type { FormFieldEncoding } from '../../../../utils/form-urlencoded.js';
import {
  contentType,
  itemVariant,
  nodeTypes,
  panelKind,
  schemaKind,
} from '../../../../types/common.js';
import {
  type DescriptionSegment,
  extractDescriptionSegments,
  isMarkdocAst,
  resolveMarkdocHeadingIds,
} from '../../../utils/markdoc.js';
import { type ParseMarkdownOptions, parseMarkdown } from '../../../utils/parseMarkdown.js';
import type { CodeSampleSource } from '../../../../services/code-samples/index.js';

import {
  isRbacKey,
  nestedRbacScope,
  rbacFrom,
  readRbacScope,
  rbacProp,
  type RbacScope,
} from '../../../rbac.js';

import {
  pickRenderableDescription,
  registerSchema,
  resolveContent,
  resolveRef,
  resolveRefOrValue,
  withErrorHandling,
} from '../../../helpers.js';
import { sortedStatusCodes } from '../../../../utils/status-code.js';
import { mediaTypeEssence, usesItemSchema } from '../../../../utils/media-type.js';
import { normalizeBadges } from '../../../../utils/normalize-badges.js';
import { getExtensionsForDisplay } from '../../../../utils/extract-extensions.js';
import { MediaTypes } from '../../../../constants/openapi.js';
import {
  declaredPartType,
  ITEM_PART_KEY,
  prefixPartKey,
} from '../../../../utils/form-part-schema.js';
import { hasSerializationStyle } from '../../../../utils/form-urlencoded.js';
import { isRecord } from '../../../../utils/is-record.js';
import { reportError } from '../../../../telemetry/reportError.js';
import { openApiContext } from '../../buildContext.js';
import { buildCodeSampleSource } from '../../build-code-sample-source.js';
import { registerMediaTypeContent } from '../../register-media-type-content.js';
import { namedOpenApiExamples } from '../../named-examples.js';
import {
  NESTING_LIMIT,
  pickPositionalEncoding,
  pickStoredFormEncoding,
  schemaMembers,
} from '../../utils/form-encoding.js';
import { securityRefsNode } from '../../utils/security.js';
import { definitionCodeSamples, getOperationLabel, serversWithUrl } from '../../utils/operation.js';
import { resolveOperationServers, toPanelServer } from '../../utils/servers.js';
import { toRelativePath } from '../../../../utils/url.js';
import { encodeJsonPointerSegment } from '../../../../utils/refPointer.js';
import {
  hasOpenApiExampleValue,
  resolveOpenApiExampleValue,
} from '../../resolve-openapi-example-value.js';

const REQUEST_SECTION_DEEPLINK_SUFFIX = 'request';
const RESPONSES_SECTION_DEEPLINK_SUFFIX = 'responses';
const CALLBACKS_SECTION_DEEPLINK_SUFFIX = 'callbacks';

/**
 * Callback ids in the legacy `<name>/<verb>` shape, so previously shared links still resolve.
 * One entry is emitted per url expression, so that pair can repeat within an operation —
 * later duplicates take a `~<n>` suffix.
 *
 * The separator is deliberately not `/`: an id must never be a path-segment prefix of a
 * sibling's, or hash matching would treat `<name>/<verb>` as also naming `<name>/<verb>~1`.
 */
export function createCallbackIdFactory(): (name: string, httpVerb: string) => string {
  const seenCounts = new Map<string, number>();

  return (name, httpVerb) => {
    const base = `${name}/${httpVerb}`;
    const seen = seenCounts.get(base) ?? 0;
    seenCounts.set(base, seen + 1);
    return seen === 0 ? base : `${base}~${seen}`;
  };
}

type ParameterContext = {
  storeCtx: StoreContext & Partial<Pick<OpenApiStoreContext, 'componentExampleOf'>>;
  options: ApiDocsOptions;
};

/** The extensions shown for `node`; the `description` of an object extension, or each item of an all-string list, is parsed as Markdown. */
function displayExtensions(
  node: Record<string, unknown>,
  options: ParseMarkdownOptions & Pick<ApiDocsOptions, 'showExtensions'>,
): Record<string, unknown> {
  const extensions = getExtensionsForDisplay(node, options.showExtensions);
  for (const [key, value] of Object.entries(extensions)) {
    if (!isRecord(value) || value.description === undefined) continue;
    const parse = (source: unknown) =>
      typeof source === 'string' ? parseMarkdown(source, options) : source;
    const { description } = value;
    if (Array.isArray(description) && !description.every((item) => typeof item === 'string')) {
      continue;
    }
    extensions[key] = {
      ...value,
      description: Array.isArray(description) ? description.map(parse) : parse(description),
    };
  }
  return extensions;
}

function _buildItemContent(
  operationInfo: OperationInfo,
  pageSlug: string,
  parentRbac?: RbacScope,
): ApiItemContent {
  const { options, storeCtx, basePath } = openApiContext.get();
  const operationName = getOperationLabel(operationInfo);
  const children: ContentNode[] = [];
  const isWebhook = operationInfo.isWebhook || false;

  const headerChildren: ContentNode[] = [
    {
      nodeType: nodeTypes.HEADER,
      level: 3,
      label: operationName,
      badges: operationInfo['x-badges'],
      isWebhook,
      deprecated: operationInfo.deprecated,
      showPageActions: true,
    },
  ];

  const operationExtensions = displayExtensions(operationInfo, options);
  if (Object.keys(operationExtensions).length > 0) {
    headerChildren.push({
      nodeType: nodeTypes.EXTENSIONS,
      extensions: operationExtensions,
    });
  }

  children.push({
    nodeType: nodeTypes.CONTAINER,
    children: headerChildren,
    panels: [],
  });

  const definitionSamples = definitionCodeSamples(
    operationInfo['x-codeSamples'],
    getOperationLabel(operationInfo),
  );

  const ownServerList =
    !isWebhook && serversWithUrl(operationInfo.servers).length > 0
      ? resolveOperationServers(operationInfo.servers, storeCtx.document)
      : undefined;
  const ownServers = ownServerList?.map(toPanelServer);

  const requestChildren = buildRequestChildren(operationInfo, isWebhook, ownServerList);
  const operationId = toRelativePath(pageSlug, basePath);

  let descriptionSegments: DescriptionSegment[] = [];
  if (operationInfo.description) {
    resolveMarkdocHeadingIds(
      operationInfo.description,
      operationId,
      REQUEST_SECTION_DEEPLINK_SUFFIX,
    );
    descriptionSegments = extractDescriptionSegments(operationInfo.description, options);
  }
  const hasSchemaDefinition = descriptionSegments.some((s) => s.kind === 'schemaDefinition');

  const bodyNode = requestChildren.find(
    (child) => child.nodeType === nodeTypes.ITEM && child.variant === 'body',
  ) as ItemContentNode | undefined;

  const codeSampleSource = buildCodeSampleSourceFromContext(
    operationInfo,
    isWebhook,
    operationId || undefined,
    parentRbac,
  );
  const bodyMediaTypeSchemas = bodyNode?.mediaTypeSchemas;

  const bodyRbac = readRbacScope(bodyNode);

  const requestPanels: PanelNode[] = [
    {
      children: [
        {
          kind: panelKind.CODE_SAMPLE,
          source: codeSampleSource,
          definitionSamples: definitionSamples?.length ? definitionSamples : undefined,
          isWebhook,
          servers: ownServers,
          mediaTypeSchemas: withoutPartHeaders(bodyMediaTypeSchemas),
          examples: [],
        },
      ],
      ...rbacProp(bodyRbac),
    },
  ];

  const hasRequestSection = requestChildren.length > 0 || descriptionSegments.length > 0;

  if (hasRequestSection) {
    if (hasSchemaDefinition) {
      children.push({
        nodeType: nodeTypes.CONTAINER,
        children: [
          {
            nodeType: nodeTypes.HEADER,
            level: 4,
            label: 'Request',
            labelTranslationKey: 'request',
            deepLinkSuffix: REQUEST_SECTION_DEEPLINK_SUFFIX,
          },
        ],
        panels: [],
      });

      for (const segment of descriptionSegments) {
        if (segment.kind === 'schemaDefinition') {
          children.push(segment.node);
        } else {
          children.push({
            nodeType: nodeTypes.CONTAINER,
            children: [segment.node],
            panels: [],
          });
        }
      }

      children.push({
        nodeType: nodeTypes.CONTAINER,
        children: [...requestChildren],
        panels: requestPanels,
      });
    } else {
      children.push({
        nodeType: nodeTypes.CONTAINER,
        children: [
          {
            nodeType: nodeTypes.HEADER,
            level: 4,
            label: 'Request',
            labelTranslationKey: 'request',
            deepLinkSuffix: REQUEST_SECTION_DEEPLINK_SUFFIX,
          },
          ...descriptionSegments.map((s) => s.node),
          ...requestChildren,
        ],
        panels: requestPanels,
      });
    }
  } else {
    children.push({
      nodeType: nodeTypes.CONTAINER,
      children: [
        {
          nodeType: nodeTypes.HEADER,
          level: 4,
          label: 'Request',
          labelTranslationKey: 'request',
          deepLinkSuffix: REQUEST_SECTION_DEEPLINK_SUFFIX,
        },
        {
          nodeType: nodeTypes.EMPTY_MESSAGE,
          label: 'No request data',
          labelTranslationKey: 'noRequestData',
        },
      ],
      panels: requestPanels,
    });
  }

  if (operationInfo.responses) {
    const responsesNode = buildResponsesSection(operationInfo, options, operationId, isWebhook);
    if (responsesNode) {
      const hasAnyResponseSample = responsesNode.responses?.some((response) =>
        firstMediaTypeHasSample(response.mediaTypeContent),
      );
      const responseCodes = responsesNode?.responses?.map((response) => {
        const rbac = readRbacScope(response);
        return {
          code: response.code,
          mediaTypeContent: withoutPartHeaders(response.mediaTypeContent),
          ...rbacProp(rbac),
        };
      });

      const responsesPanels: PanelNode[] = [];
      if (hasAnyResponseSample) {
        responsesPanels.push({
          children: [
            {
              kind: panelKind.RESPONSE,
              // Node-level schemaId/exampleIds are reserved for codeless RESPONSE
              // panels; per-code sample data lives in responseCodes entries.
              responseCodes,
              path: codeSampleSource.path,
              httpVerb: codeSampleSource.method,
              summary: codeSampleSource.summary,
              ...(isWebhook && { isEvent: true }),
              examples: [],
            },
          ],
        });
      }

      const responsesRbac = readRbacScope(operationInfo.responses);

      children.push({
        nodeType: nodeTypes.CONTAINER,
        children: [
          {
            nodeType: nodeTypes.HEADER,
            level: 4,
            label: 'Responses',
            labelTranslationKey: 'responses',
            deepLinkSuffix: 'responses',
          },
          responsesNode,
        ],
        panels: responsesPanels.length > 0 ? responsesPanels : [],
        ...rbacProp(responsesRbac),
      });
    }
  }

  if (Array.isArray(operationInfo.callbacks) && operationInfo.callbacks.length > 0) {
    children.push(...buildCallbackSections(operationInfo, operationId));
  }

  const hasBodyExamples = requestChildren.some((child) => {
    const item = child as ItemContentNode;
    return item.variant === 'body' && firstMediaTypeHasSample(item.mediaTypeSchemas);
  });
  const hasSamples = hasBodyExamples || (definitionSamples?.length ?? 0) > 0;

  return {
    contentType: contentType.ITEM,
    itemVariant: itemVariant.HTTP_ITEM,
    meta: {
      name: operationName,
      deprecated: operationInfo.deprecated,
      isWebhook: operationInfo.isWebhook || false,
      pointer: operationInfo.pointer,
      hasSamples,
    },
    children,
  };
}

export const buildItemContent = withErrorHandling(getOperationLabel, _buildItemContent);

function firstMediaTypeHasSample(content: Record<string, MediaTypeContent> | undefined): boolean {
  const first = content ? Object.values(content)[0] : undefined;
  return !!first?.schemaId || (first?.exampleIds?.length ?? 0) > 0;
}

function buildCallbackSections(operationInfo: OperationInfo, operationId: string): ContentNode[] {
  const sections: ContentNode[] = [
    {
      nodeType: nodeTypes.CONTAINER,
      children: [
        {
          nodeType: nodeTypes.HEADER,
          level: 4,
          label: 'Callbacks',
          labelTranslationKey: 'callbacks',
          deepLinkSuffix: CALLBACKS_SECTION_DEEPLINK_SUFFIX,
        },
      ],
      panels: [],
    },
  ];

  const nextCallbackId = createCallbackIdFactory();
  for (const cb of operationInfo.callbacks ?? []) {
    if (!cb.operations) continue;

    for (const callback of cb.operations) {
      const httpVerb = callback.httpVerb ?? 'post';
      const callbackId = nextCallbackId(cb.name, httpVerb);
      sections.push(
        buildCallbackOperationSection(operationInfo, cb, callback, callbackId, operationId),
      );
    }
  }

  return sections;
}

function buildCallbackOperationSection(
  operationInfo: OperationInfo,
  cb: NormalizedCallback,
  callback: NormalizedCallbackOperation,
  callbackId: string,
  operationId: string,
): ContentNode {
  const { options } = openApiContext.get();
  const httpVerb = callback.httpVerb ?? 'post';

  const cbOpInfo: OperationInfo = {
    pointer: operationInfo.pointer + '/callbacks/' + cb.name + '/' + httpVerb,
    pathName: callback.pathName ?? cb.url ?? '',
    httpVerb,
    summary: callback.summary,
    deprecated: callback.deprecated,
    isWebhook: false,
    isAdditionalOperation: false,
    tags: [],
    parameters: callback.parameters,
    requestBody: callback.requestBody,
    responses: callback.responses,
    servers: callback.servers,
    security: callback.security,
  };

  const cbRequestChildren = buildRequestChildren(cbOpInfo, true);
  const cbResponsesSection = buildResponsesSection(
    cbOpInfo,
    options,
    `${operationId}/callbacks/${callbackId}`,
    true,
  );
  const contentChildren: ContentNode[] = [...cbRequestChildren];
  if (cbResponsesSection) {
    contentChildren.push(cbResponsesSection);
  }

  const cbExternalDocs = callback.externalDocs as { url: string; description?: string } | undefined;
  const cbExtensions = displayExtensions(callback, options);

  let cbDescription;
  if (callback.description) {
    cbDescription = parseMarkdown(callback.description, options);
    resolveMarkdocHeadingIds(
      cbDescription ?? [],
      operationId,
      `${CALLBACKS_SECTION_DEEPLINK_SUFFIX}/${callbackId}`,
    );
  }

  const callbackItem = {
    httpVerb,
    pathName: cbOpInfo.pathName,
    summary: cbOpInfo.summary,
    operationId: typeof callback.operationId === 'string' ? callback.operationId : undefined,
    description: cbDescription,
    deprecated: cbOpInfo.deprecated,
    callbackName: cb.name,
    callbackId,
    externalDocs: cbExternalDocs
      ? {
          url: cbExternalDocs.url,
          description: cbExternalDocs.description,
        }
      : undefined,
    extensions: Object.keys(cbExtensions).length > 0 ? cbExtensions : undefined,
    contentChildren: contentChildren.length > 0 ? contentChildren : undefined,
  };

  const cbBodyNode = cbRequestChildren.find(
    (child) => child.nodeType === nodeTypes.ITEM && child.variant === 'body',
  ) as ItemContentNode | undefined;
  const opPanels = buildCallbackPayloadPanels(callback, cbOpInfo, callbackId, cbBodyNode);

  const cbRbac = nestedRbacScope(readRbacScope(cb), readRbacScope(callback));
  return {
    nodeType: nodeTypes.CONTAINER,
    children: [
      {
        nodeType: nodeTypes.ITEM,
        variant: 'callback',
        callback: callbackItem,
        pointer: operationInfo.pointer + '/callbacks',
      },
    ],
    panels: opPanels,
    ...rbacProp(cbRbac),
  };
}

function buildCallbackPayloadPanels(
  callback: NormalizedCallbackOperation,
  cbOpInfo: OperationInfo,
  callbackId: string,
  cbBodyNode: ItemContentNode | undefined,
): PanelNode[] {
  const opPanels: PanelNode[] = [];
  if (!callback.requestBody || !('content' in callback.requestBody)) return opPanels;

  const cbMediaTypeSchemas = cbBodyNode?.mediaTypeSchemas ?? {};
  if (Object.keys(cbMediaTypeSchemas).length === 0) return opPanels;

  const cbHasExamples = Object.values(cbMediaTypeSchemas).some(
    (entry) => entry.schemaId || entry.exampleIds,
  );
  const cbDefSamples = definitionCodeSamples(callback['x-codeSamples'], callbackId);
  const cbHasSamples = cbHasExamples || (cbDefSamples?.length ?? 0) > 0;

  if (!cbHasSamples) return opPanels;

  const cbServers = serversWithUrl(
    callback.servers as
      | {
          url?: string;
          name?: string;
          description?: string;
          variables?: Record<string, { default?: string }>;
        }[]
      | undefined,
  ).map((s) =>
    Object.assign(
      { url: s.url, name: s.name, description: s.description, variables: s.variables },
      rbacFrom(s),
    ),
  );

  opPanels.push({
    children: [
      {
        kind: panelKind.CALLBACK_PAYLOAD,
        callbackName: callbackId,
        path: cbOpInfo.pathName,
        httpVerb: cbOpInfo.httpVerb,
        servers: cbServers.length ? cbServers : undefined,
        definitionSamples: cbDefSamples,
        mediaTypeSchemas: withoutPartHeaders(cbMediaTypeSchemas),
        examples: [],
      },
    ],
  });

  return opPanels;
}

function registerPartHeaders(
  mediaType: string,
  entry: OpenAPIMediaType,
): MediaTypeContent['encodingHeaders'] {
  const entries = partHeaderEntries(mediaType, entry, entry.schema, entry.itemSchema, '', 0);
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

/** `bodies` without the part header schemas, which only the schema views read. */
function withoutPartHeaders(
  bodies: Record<string, MediaTypeContent> | undefined,
): Record<string, MediaTypeContent> | undefined {
  return (
    bodies &&
    Object.fromEntries(
      Object.entries(bodies).map(([type, { encodingHeaders: _, ...body }]) => [type, body]),
    )
  );
}

type PartHeadersEntry = NonNullable<MediaTypeContent['encodingHeaders']>[string];

/** The header schema entries of the parts of a multipart body, keyed by part path; the parts nested in parts as deep as the samples nest them. */
function partHeaderEntries(
  mediaType: string,
  {
    encoding,
    prefixEncoding,
    itemEncoding,
  }: Pick<OpenAPIEncoding, 'encoding' | 'prefixEncoding' | 'itemEncoding'>,
  schema: unknown,
  itemSchema: unknown,
  partPath: string,
  depth: number,
  parentRbac?: ReturnType<typeof readRbacScope>,
): (readonly [string, PartHeadersEntry])[] {
  if (!mediaTypeEssence(mediaType).startsWith('multipart/')) return [];
  const { storeCtx } = openApiContext.get();
  const doc = storeCtx.document;
  const members = schemaMembers(schema, doc);
  const memberPart = (pick: (member: Record<string, unknown>) => unknown) =>
    members.map(pick).find(isRecord);
  const parts: (readonly [key: string, part: OpenAPIEncoding | undefined, partSchema: unknown])[] =
    [
      ...(mediaTypeEssence(mediaType) === MediaTypes.MULTIPART && isRecord(encoding)
        ? Object.entries(encoding).map(
            ([field, part]) =>
              [
                field,
                part,
                memberPart((member) => isRecord(member.properties) && member.properties[field]),
              ] as const,
          )
        : []),
      ...(Array.isArray(prefixEncoding)
        ? prefixEncoding.map(
            (part, index) =>
              [
                prefixPartKey(index),
                part,
                memberPart(
                  (member) => Array.isArray(member.prefixItems) && member.prefixItems[index],
                ),
              ] as const,
          )
        : []),
      ...(isRecord(itemEncoding)
        ? [
            [
              ITEM_PART_KEY,
              itemEncoding,
              itemSchema ?? memberPart((member) => member.items),
            ] as const,
          ]
        : []),
    ];
  const entries: (readonly [string, PartHeadersEntry])[] = [];
  for (const [key, part, partSchema] of parts) {
    if (!isRecord(part)) continue;
    const partRbac =
      readRbacScope(partSchema) ?? readRbacScope(resolveRef(doc, partSchema)) ?? parentRbac;
    const nestedType =
      depth < NESTING_LIMIT &&
      !hasSerializationStyle({
        style: part.style,
        explode: part.explode,
        allowReserved: part.allowReserved,
      }) &&
      declaredPartType(typeof part.contentType === 'string' ? part.contentType : undefined);
    const nested = nestedType
      ? partHeaderEntries(
          nestedType,
          part,
          partSchema,
          undefined,
          `${partPath}${key}/`,
          depth + 1,
          partRbac,
        )
      : [];
    const headers = isRecord(part.headers)
      ? Object.fromEntries(
          Object.entries(part.headers).filter(([name]) => name.toLowerCase() !== 'content-type'),
        )
      : undefined;
    const built = headers && buildHeadersSchema(headers, doc);
    if (built) {
      const headerSchemaId = registerSchema(storeCtx.schemaStore, storeCtx.hashIndex, {
        kind: schemaKind.JSON_SCHEMA,
        data: built.schema,
      });
      const { headerEncoding } = built;
      entries.push([
        partPath + key,
        {
          headerSchemaId,
          ...(headerEncoding && { headerEncoding }),
          ...rbacProp(partRbac),
        },
      ]);
    }
    entries.push(...nested);
  }
  return entries;
}

/**
 * The object schema of `headers`, and the media type of each header that declares `content`,
 * by header name.
 */
function buildHeadersSchema(
  headers: OpenAPIResponse['headers'],
  doc: Record<string, unknown>,
): { schema: OpenAPISchema; headerEncoding?: Record<string, FormFieldEncoding> } | undefined {
  if (!headers || typeof headers !== 'object') return undefined;
  const { resolver } = openApiContext.get().storeCtx;

  const sectionRbac = readRbacScope(headers);
  const properties: Record<string, OpenAPISchema> = {};
  const required: string[] = [];
  const headerEncoding: Record<string, FormFieldEncoding> = {};

  for (const [name, rawHeader] of Object.entries(headers)) {
    if (isRbacKey(name)) continue;
    const resolvedHeader: OpenAPIHeader = resolveRef<OpenAPIHeader>(doc, rawHeader) ?? {};

    const headerContent = resolveContent(doc, resolvedHeader);
    const contentType = headerContent ? Object.keys(headerContent)[0] : undefined;
    const firstContentEntry = contentType ? headerContent?.[contentType] : undefined;
    const headerSchemaSource =
      resolvedHeader.schema ?? firstContentEntry?.schema ?? firstContentEntry?.itemSchema;

    const resolvedSchema = resolver.schema(headerSchemaSource) as OpenAPISchema | undefined;
    if (!resolvedSchema) continue;

    const headerExamples = resolveOpenApiExamplesMap(resolvedHeader.examples, doc);

    const headerRbac = readRbacScope(rawHeader) ?? readRbacScope(resolvedHeader) ?? sectionRbac;

    properties[name] = {
      ...resolvedSchema,
      ...(resolvedHeader.description !== undefined && {
        description: resolvedHeader.description,
      }),
      ...(resolvedHeader.example !== undefined && { example: resolvedHeader.example }),
      ...(headerExamples && { examples: headerExamples }),
      ...rbacProp(headerRbac),
    };

    if (resolvedHeader.required) {
      required.push(name);
    }
    if (contentType && !resolvedHeader.schema) {
      headerEncoding[name] = { contentType, ...rbacFrom(properties[name]) };
    }
  }

  if (Object.keys(properties).length === 0) return undefined;

  return {
    schema: {
      type: 'object',
      properties,
      ...(required.length > 0 ? { required } : {}),
    },
    ...(Object.keys(headerEncoding).length > 0 && { headerEncoding }),
  };
}

function normalizeOpenApiDescription(value: unknown): string | Node | Node[] | undefined {
  if (typeof value === 'string') {
    return value;
  }
  return isMarkdocAst(value) ? value : undefined;
}

/** The data of the parameter rows. The schemas go to the store of `context`. */
export function toParameterData(
  params: Array<Record<string, unknown>>,
  context: ParameterContext = openApiContext.get(),
): ParameterData[] {
  const { storeCtx, options } = context;
  const doc = storeCtx.document;
  return params.map((param) => {
    const rawSchema = param.schema;
    let data: Record<string, unknown> = {};
    let firstMime: string | undefined;
    let mediaScope: RbacScope | undefined;
    if (rawSchema && typeof rawSchema === 'object') {
      data = rawSchema as Record<string, unknown>;
    } else if (param.content && typeof param.content === 'object') {
      const contentMap = resolveContent(doc, param) ?? {};
      firstMime = Object.keys(contentMap)[0];
      mediaScope = firstMime ? readRbacScope(contentMap[firstMime]) : undefined;
      const inner = firstMime ? contentMap[firstMime]?.schema : undefined;
      if (inner && typeof inner === 'object') {
        data = inner;
      }
    }
    const schemaId = registerSchema(storeCtx.schemaStore, storeCtx.hashIndex, {
      kind: schemaKind.JSON_SCHEMA,
      data,
    });
    const badges =
      normalizeBadges(param['x-badges']) ??
      normalizeBadges((data as { 'x-badges'?: unknown })['x-badges']);
    const extensions = displayExtensions(param, options);
    return {
      name: String(param.name ?? ''),
      in: typeof param.in === 'string' ? param.in : undefined,
      ...(typeof param.style === 'string' && { style: param.style }),
      ...(typeof param.explode === 'boolean' && { explode: param.explode }),
      ...(firstMime && { serializationMime: firstMime }),
      schemaId,
      description: normalizeOpenApiDescription(param.description),
      required: param.required === true ? true : undefined,
      deprecated: param.deprecated === true ? true : undefined,
      example: param.example,
      examples: resolveOpenApiExamplesMap(param.examples, doc, storeCtx.componentExampleOf),
      ...(badges?.length ? { badges } : {}),
      ...(Object.keys(extensions).length ? { extensions } : {}),
      ...rbacProp(nestedRbacScope(readRbacScope(param), mediaScope)),
    };
  });
}

export function resolveOpenApiExamplesMap(
  rawExamples: unknown,
  doc: Record<string, unknown>,
  componentExampleOf?: WeakMap<object, string>,
): Record<string, RawExampleType> | undefined {
  const result: Record<string, RawExampleType> = {};
  for (const { name, example, rbac, componentId } of namedOpenApiExamples(rawExamples, doc)) {
    if (!hasOpenApiExampleValue(example)) continue;
    const value = resolveOpenApiExampleValue(example);
    const entry: RawExampleType = {
      ...(typeof example.summary === 'string' && { summary: example.summary }),
      ...(example.description !== undefined && {
        description: pickRenderableDescription(example.description),
      }),
      ...(value !== undefined && {
        value: isBlankWhenSerialized(value) ? JSON.stringify(value) : value,
      }),
      ...rbacProp(rbac),
    };
    if (componentExampleOf && componentId) componentExampleOf.set(entry, componentId);
    result[name] = entry;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function isBlankWhenSerialized(value: unknown): boolean {
  return value === null || (typeof value === 'object' && Object.keys(value).length === 0);
}

function buildRequestChildren(
  operationInfo: OperationInfo,
  isEvent?: boolean,
  ownServers?: OpenAPIServer[],
): ContentNode[] {
  const { storeCtx, options } = openApiContext.get();
  const children: ContentNode[] = [];
  const doc = storeCtx.document;

  const securitySection = buildOperationSecuritySection(operationInfo);
  if (securitySection) {
    children.push(securitySection);
  }

  if (ownServers) {
    children.push({
      nodeType: nodeTypes.ITEM,
      variant: 'servers',
      label: 'Servers',
      labelTranslationKey: 'servers.title',
      servers: ownServers.map((server) =>
        Object.assign(toPanelServer(server), server.variables && { variables: server.variables }),
      ),
    });
  }

  if (operationInfo.parameters && Array.isArray(operationInfo.parameters)) {
    const rawParams = operationInfo.parameters as Array<Record<string, unknown>>;
    const params = rawParams.map((param) => storeCtx.resolver.parameter(param));
    const headerParams = params.filter((param) => param.in === 'header');
    const queryParams = params.filter((param) => param.in === 'query');
    const pathParams = params.filter((param) => param.in === 'path');
    const cookieParams = params.filter((param) => param.in === 'cookie');
    const querystringParams = params.filter((param) => param.in === 'querystring');
    const querystringRegular = querystringParams.filter(
      (param) => !param.content || typeof param.content !== 'object',
    );
    const querystringWithContent = querystringParams.filter(
      (param) => param.content && typeof param.content === 'object',
    );
    const hasQuerystringParams = querystringParams.length > 0;

    if (pathParams.length > 0) {
      children.push({
        nodeType: nodeTypes.ITEM,
        variant: 'path',
        label: 'Path',
        labelTranslationKey: 'path',
        parameters: toParameterData(pathParams),
        pointer: operationInfo.pointer + '/parameters',
      });
    }

    if (queryParams.length > 0 && !hasQuerystringParams) {
      children.push({
        nodeType: nodeTypes.ITEM,
        variant: 'query',
        label: 'Query',
        labelTranslationKey: 'query',
        parameters: toParameterData(queryParams),
        pointer: operationInfo.pointer + '/parameters',
      });
    }

    if (querystringRegular.length > 0) {
      children.push({
        nodeType: nodeTypes.ITEM,
        variant: 'querystring',
        label: 'Query String',
        labelTranslationKey: 'querystring',
        parameters: toParameterData(querystringRegular),
        pointer: operationInfo.pointer + '/parameters',
      });
    }

    for (const param of querystringWithContent) {
      const contentMap = resolveContent(doc, param) ?? {};
      const mediaTypes = Object.keys(contentMap);
      const mediaTypeSchemas: Record<string, MediaTypeContent> = {};

      for (const mediaType of mediaTypes) {
        const entry = contentMap[mediaType];
        if (!entry) continue;
        mediaTypeSchemas[mediaType] = registerMediaTypeContent(storeCtx, entry, undefined);
      }

      const firstMediaType = mediaTypes[0];
      const description = parseMarkdown(
        param.description as string | Node | Node[] | undefined,
        options,
      );

      children.push({
        nodeType: nodeTypes.ITEM,
        variant: 'querystring-body',
        label: String(param.name ?? ''),
        required: param.required === true ? true : undefined,
        mediaTypeSchemas: Object.keys(mediaTypeSchemas).length > 0 ? mediaTypeSchemas : undefined,
        pointer: operationInfo.pointer + '/parameters',
        ...(description !== undefined ? { description } : {}),
        ...rbacProp(
          nestedRbacScope(
            readRbacScope(param),
            firstMediaType ? readRbacScope(contentMap[firstMediaType]) : undefined,
          ),
        ),
      });
    }

    if (cookieParams.length > 0) {
      children.push({
        nodeType: nodeTypes.ITEM,
        variant: 'cookies',
        label: 'Cookies',
        labelTranslationKey: 'cookie',
        parameters: toParameterData(cookieParams),
        pointer: operationInfo.pointer + '/parameters',
      });
    }

    if (headerParams.length > 0) {
      children.push({
        nodeType: nodeTypes.ITEM,
        variant: 'headers',
        label: 'Headers',
        labelTranslationKey: 'header',
        parameters: toParameterData(headerParams),
        pointer: operationInfo.pointer + '/parameters',
      });
    }
  }

  if (operationInfo.requestBody) {
    const requestBody: OpenAPIRequestBody =
      resolveRef<OpenAPIRequestBody>(doc, operationInfo.requestBody) ?? {};
    const bodyContent = resolveContent(doc, requestBody);

    let mediaTypeSchemas: Record<string, MediaTypeContent> | undefined;

    if (bodyContent) {
      mediaTypeSchemas = {};
      for (const mediaType of Object.keys(bodyContent)) {
        const entry = bodyContent[mediaType];
        if (!entry) continue;
        const encoding = pickStoredFormEncoding(mediaType, entry, doc);
        const encodingHeaders = registerPartHeaders(mediaType, entry);
        mediaTypeSchemas[mediaType] = {
          ...registerMediaTypeContent(
            storeCtx,
            entry,
            `${operationInfo.pointer}/requestBody/content/${encodeJsonPointerSegment(mediaType)}`,
          ),
          ...(encoding && { encoding }),
          ...(encodingHeaders && { encodingHeaders }),
          ...pickPositionalEncoding(mediaType, entry, doc),
          ...(usesItemSchema(entry) && { isItemSchema: true }),
        };
      }
    }

    const bodyDescription = parseMarkdown(requestBody.description, options);

    const bodyRbac = nestedRbacScope(
      readRbacScope(operationInfo.requestBody),
      readRbacScope(requestBody),
    );

    children.push({
      nodeType: nodeTypes.ITEM,
      variant: 'body',
      label: 'Request Body',
      labelTranslationKey: 'body',
      required: requestBody.required,
      ...(isEvent && { isEvent: true }),
      mediaTypeSchemas,
      pointer: operationInfo.pointer + '/requestBody',
      ...(bodyDescription !== undefined ? { description: bodyDescription } : {}),
      ...rbacProp(bodyRbac),
    });
  }

  return children;
}

function buildResponsesSection(
  operationInfo: OperationInfo,
  markdownOptions: ParseMarkdownOptions,
  operationId: string,
  isEvent?: boolean,
): ItemContentNode | undefined {
  if (!operationInfo.responses) return undefined;

  const { storeCtx } = openApiContext.get();
  const doc = storeCtx?.document ?? {};
  const encodesResponses = allowsResponseEncoding(doc.openapi);
  const responses = operationInfo.responses as Record<string, unknown>;
  const responsesList = sortedStatusCodes(responses).flatMap((code) => {
    const rawResponse = responses[code];
    if (!isRecord(rawResponse)) {
      reportError(
        'invalidValue',
        new TypeError('Each response must be an object'),
        `Skipped the invalid response "${code}" in "${getOperationLabel(operationInfo)}"`,
      );
      return [];
    }
    const response = resolveRefOrValue<OpenAPIResponse>(doc, rawResponse);
    const responseRbac = readRbacScope(rawResponse) ?? readRbacScope(response);
    const responseContent = resolveContent(doc, response);
    const allMediaTypes = responseContent ? Object.keys(responseContent) : [];

    let headerSchemaId: string | undefined;
    let headerEncoding: Record<string, FormFieldEncoding> | undefined;
    let mediaTypeContent: Record<string, MediaTypeContent> | undefined;

    if (responseContent && allMediaTypes.length > 0) {
      mediaTypeContent = {};
      for (const mediaType of allMediaTypes) {
        const entry = responseContent[mediaType];
        if (!entry) continue;
        const encoding = encodesResponses
          ? pickStoredFormEncoding(mediaType, entry, doc)
          : undefined;
        const encodingHeaders = encodesResponses
          ? registerPartHeaders(mediaType, entry)
          : undefined;
        mediaTypeContent[mediaType] = {
          ...registerMediaTypeContent(
            storeCtx,
            entry,
            `${operationInfo.pointer}/responses/${encodeJsonPointerSegment(code)}/content/${encodeJsonPointerSegment(mediaType)}`,
          ),
          ...(encoding && { encoding }),
          ...(encodingHeaders && { encodingHeaders }),
          ...(encodesResponses && pickPositionalEncoding(mediaType, entry, doc)),
          ...(usesItemSchema(entry) && { isItemSchema: true }),
        };
      }
    }

    const responseHeaders = buildHeadersSchema(response.headers, doc);
    if (responseHeaders) {
      headerSchemaId = registerSchema(storeCtx.schemaStore, storeCtx.hashIndex, {
        kind: schemaKind.JSON_SCHEMA,
        data: responseHeaders.schema,
      });
      headerEncoding = responseHeaders.headerEncoding;
    }

    let description;
    if (response.description) {
      description = parseMarkdown(response.description, markdownOptions);
      resolveMarkdocHeadingIds(
        description ?? [],
        operationId,
        `${RESPONSES_SECTION_DEEPLINK_SUFFIX}/${code}`,
      );
    }
    // Response `x-summary` renders above the description. Emit `undefined` when absent to keep
    // the node lean.
    const summary = response['x-summary']
      ? parseMarkdown(response['x-summary'], markdownOptions)
      : undefined;
    if (summary) {
      resolveMarkdocHeadingIds(
        summary,
        operationId,
        `${RESPONSES_SECTION_DEEPLINK_SUFFIX}/${code}/summary`,
      );
    }
    return Object.assign(
      {
        code,
        summary,
        description,
        mediaTypeContent,
        headers: response.headers,
        headerSchemaId,
        ...(headerEncoding && { headerEncoding }),
      },
      rbacProp(responseRbac),
    );
  });

  return {
    nodeType: nodeTypes.ITEM,
    variant: 'responses',
    responses: responsesList,
    pointer: operationInfo.pointer + '/responses',
    ...(isEvent && { isEvent: true }),
  };
}

function allowsResponseEncoding(openapi: unknown): boolean {
  const [major = 0, minor = 0] = String(openapi ?? '')
    .split('.')
    .map(Number);
  return major > 3 || (major === 3 && minor >= 2);
}

function buildOperationSecuritySection(operationInfo: OperationInfo): SecurityRefsNode | undefined {
  const { storeCtx } = openApiContext.get();
  const rawSchemes = (storeCtx.document.components as Record<string, unknown> | undefined)
    ?.securitySchemes as Record<string, unknown> | undefined;

  return securityRefsNode(
    operationInfo.security,
    (name) =>
      readRbacScope(rawSchemes?.[name]) ?? readRbacScope(storeCtx.securitySchemeStore[name]),
  );
}

function buildCodeSampleSourceFromContext(
  operationInfo: OperationInfo,
  isWebhook?: boolean,
  href?: string,
  parentRbac?: RbacScope,
): CodeSampleSource {
  const { storeCtx } = openApiContext.get();
  if (!storeCtx) {
    throw new Error('OpenAPI store context is not initialized');
  }
  return buildCodeSampleSource(operationInfo, storeCtx, isWebhook, href, parentRbac);
}
