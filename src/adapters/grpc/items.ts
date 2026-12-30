import type { ApiItem, ApiStore, GroupItem } from '../../types/store.js';
import type { ApiItemContent, ContentNode, OverviewNode, PanelNode } from '../../types/content.js';
import type { ApiDocsOptions, GrpcProtocol } from '../../types/options.js';
import type {
  GrpcCallKind,
  ProtoDefinition,
  ProtoDescription,
  ProtoEnum,
  ProtoMethod,
  ProtoService,
} from '../../types/proto.js';

import { contentType, itemVariant, nodeTypes, panelKind } from '../../types/common.js';
import { joinWithSeparator, normalizePath, toRelativePath } from '../../utils/url.js';
import { safeSlugify, sanitizeItemId } from '../../utils/string.js';
import { GRPC_CALL_KIND_LABELS } from '../../utils/grpc-call-kind.js';
import { grpcReferencesPanel } from '../../utils/grpc-reference-map.js';
import { parseMarkdown } from '../utils/parseMarkdown.js';
import { extractSummaryText } from '../utils/markdoc.js';
import { buildSchemaDefinitionContent } from '../openapi/items/schema/content.js';
import { buildOverviewPanelContent } from '../graphql/panels/overview.js';
import { buildServersPanelContent } from '../openapi/panels/servers.js';
import { securityRefsNode } from '../openapi/utils/security.js';
import { emptyContent, withErrorHandling } from '../helpers.js';
import {
  CONNECT_ERRORS,
  connectNote,
  connectRequestPanel,
  connectResponsePanel,
  headerNodes,
  showsConnect,
} from './connect.js';
import { grpcSchemaId, isWellKnownType } from './toJsonSchema.js';
import { displayName } from './names.js';

type GrpcBuildInput = {
  definition: ProtoDefinition;
  options: ApiDocsOptions;
  basePath: string;
  processContent: boolean;
  store: ApiStore;
};

export type GrpcBuildContext = GrpcBuildInput & { referencedEnums: ReadonlySet<string> };

type TypeDeclaration = { fullName: string; description?: ProtoDescription; deprecated?: boolean };

type TypeContentBuilder<T> = (
  declaration: T,
  label: string,
  ctx: GrpcBuildContext,
) => ApiItemContent;

type GroupItemSource = {
  description?: ProtoDescription;
  deprecated?: boolean;
  prefix?: GroupItem['prefix'];
};

export function buildGrpcItems(input: GrpcBuildInput): ApiItem[] {
  const { definition } = input;
  const messages = definition.messages.filter((message) => !isWellKnownType(message.fullName));
  const enums = definition.enums.filter((protoEnum) => !isWellKnownType(protoEnum.fullName));
  const fields = messages.flatMap((message) => message.fields);
  const enumFields = fields.filter((field) => field.typeKind === 'enum');
  const ctx = { ...input, referencedEnums: new Set(enumFields.map((field) => field.type)) };
  return [
    overviewItem(ctx),
    ...ctx.definition.services.map((service) => serviceItem(service, ctx)),
    ...(messages.length > 0
      ? [typesGroup('Messages', 'messages', messages, buildMessageContent, ctx)]
      : []),
    ...(enums.length > 0 ? [typesGroup('Enums', 'enums', enums, buildEnumContent, ctx)] : []),
  ];
}

function overviewItem(ctx: GrpcBuildContext): ApiItem {
  const { info } = ctx.options;
  const title = info?.title || ctx.definition.package || 'Overview';
  return {
    type: 'link',
    label: title,
    link: ctx.basePath,
    routeSlug: ctx.basePath,
    content: ctx.processContent ? buildOverviewContent(title, ctx) : null,
  };
}

const buildOverviewContent = withErrorHandling(
  (title: string) => title,
  overviewContent,
  contentType.OVERVIEW,
);

function overviewContent(title: string, ctx: GrpcBuildContext): ApiItemContent {
  if (ctx.options.hideInfoSection) return emptyContent(contentType.OVERVIEW);

  const { info } = ctx.options;
  const panels = overviewPanels(ctx);
  return {
    contentType: contentType.OVERVIEW,
    children: [
      {
        nodeType: nodeTypes.CONTAINER,
        ...(panels.length > 0 ? { panels } : { fullWidth: true }),
        children: [
          {
            nodeType: nodeTypes.OVERVIEW_SECTION_WRAPPER,
            sectionId: '/',
            children: [
              {
                nodeType: nodeTypes.HEADER,
                level: 1,
                label: info?.version ? `${title} (${info.version})` : title,
                showPageActions: true,
              },
              ...descriptionNodes(info?.description, ctx.options),
              ...(showsConnect(ctx.options) ? descriptionNodes(CONNECT_ERRORS, ctx.options) : []),
            ],
          },
        ],
      },
    ],
  };
}

function overviewPanels({ options }: GrpcBuildContext): PanelNode[] {
  const { downloadUrls, hideDownloadButtons, info, protocols, servers } = options;
  const infoPanel = withProtocols(buildOverviewPanelContent(info), protocols);
  const serversPanel = buildServersPanelContent(servers ?? []);
  const trailing = [
    ...(infoPanel?.children.length ? [infoPanel] : []),
    ...(serversPanel ? [serversPanel] : []),
  ];
  if (hideDownloadButtons || !downloadUrls?.length) return trailing;
  const download: PanelNode = {
    title: 'Download Protobuf definition',
    titleTranslationKey: 'download.description.title',
    children: downloadUrls.map((downloadUrl) => ({
      kind: panelKind.DOWNLOAD,
      label: downloadUrl.title || downloadUrl.url,
      url: downloadUrl.url,
    })),
  };
  return [download, ...trailing];
}

const PROTOCOL_LABELS: Record<GrpcProtocol, string> = {
  connect: 'Connect',
  grpc: 'gRPC',
  'grpc-web': 'gRPC-Web',
};

function withProtocols(
  panel: OverviewNode | null,
  protocols: GrpcProtocol[] | undefined,
): OverviewNode | null {
  if (!protocols) return panel;
  const label = protocols.map((protocol) => PROTOCOL_LABELS[protocol]).join(', ');
  return {
    title: 'Overview',
    titleTranslationKey: 'info.title',
    children: [
      ...(panel?.children ?? []),
      { kind: panelKind.ATTRIBUTE, title: 'Protocols', label, value: label },
    ],
  };
}

function serviceItem(service: ProtoService, ctx: GrpcBuildContext): ApiItem {
  const label = displayName(service.fullName, ctx.definition.package);
  const slug = joinWithSeparator(ctx.basePath, slugOf(service.fullName));
  const items = service.methods.map((method) => methodItem(method, service, slug, ctx));
  const sources = service.methods.map((method) => {
    const callKind = callKindOf(method);
    return { ...method, prefix: { name: GRPC_CALL_KIND_LABELS[callKind], color: callKind } };
  });
  return {
    type: 'group',
    label,
    link: slug,
    routeSlug: slug,
    items,
    content: ctx.processContent
      ? buildGroupContent(label, service.description, items, sources, ctx)
      : null,
  };
}

function methodItem(
  method: ProtoMethod,
  service: ProtoService,
  serviceSlug: string,
  ctx: GrpcBuildContext,
): ApiItem {
  const slug = joinWithSeparator(serviceSlug, slugOf(method.name));
  const callKind = callKindOf(method);
  let content = ctx.processContent ? buildMethodContent(method, service, ctx) : null;
  const item: ApiItem = {
    type: 'link',
    label: method.name,
    link: slug,
    routeSlug: slug,
    httpVerb: callKind,
    httpVerbLabel: GRPC_CALL_KIND_LABELS[callKind],
    deprecated: method.deprecated,
    content,
  };
  return Object.assign(item, { httpPath: method.path });
}

const buildMethodContent = withErrorHandling((method: ProtoMethod) => method.path, methodContent);

function methodContent(
  method: ProtoMethod,
  service: ProtoService,
  ctx: GrpcBuildContext,
): ApiItemContent {
  const callKind = callKindOf(method);
  const requestSchemaId = grpcSchemaId(method.requestType);
  const responseSchemaId = grpcSchemaId(method.responseType);
  const showConnect = showsConnect(ctx.options);
  const isConnectPost = showConnect && callKind === 'unary';
  const securityNode = securityRefsNode(ctx.options.security);
  const grpcCall = {
    service: service.fullName,
    method: method.name,
    kind: callKind,
  };
  return {
    contentType: contentType.ITEM,
    meta: {
      name: method.name,
      ...(method.deprecated ? { deprecated: true } : {}),
      grpcCall,
    },
    children: [
      {
        nodeType: nodeTypes.CONTAINER,
        panels: [],
        children: [
          {
            nodeType: nodeTypes.HEADER,
            level: 3,
            label: method.name,
            deprecated: method.deprecated,
            showPageActions: true,
            protocolTag: { label: GRPC_CALL_KIND_LABELS[callKind], color: callKind },
            grpcSignature: {
              kind: callKind,
              request: method.requestType,
              response: method.responseType,
            },
          },
          ...descriptionNodes(method.description, ctx.options),
          ...(showConnect ? descriptionNodes(connectNote(method, callKind), ctx.options) : []),
        ],
      },
      {
        nodeType: nodeTypes.CONTAINER,
        panels: [
          isConnectPost
            ? connectRequestPanel(method, ctx.options, ctx.store)
            : {
                children: [
                  {
                    kind: panelKind.GRPC_REQUEST,
                    grpcCall,
                    schemaId: requestSchemaId,
                    examples: [],
                  },
                ],
              },
        ],
        children: [
          ...(securityNode ? [securityNode] : []),
          ...headerNodes(ctx.options, isConnectPost),
          messageHeader('Request message', method.requestType, 'request', ctx),
          { nodeType: nodeTypes.ITEM, variant: 'grpc-request', schemaId: requestSchemaId },
        ],
      },
      {
        nodeType: nodeTypes.CONTAINER,
        panels: [
          isConnectPost
            ? connectResponsePanel(method)
            : {
                children: [
                  {
                    kind: panelKind.RESPONSE,
                    schemaId: responseSchemaId,
                    examples: [],
                    panelLabel: 'Response message',
                  },
                ],
              },
        ],
        children: [
          messageHeader('Response message', method.responseType, 'response', ctx),
          { nodeType: nodeTypes.ITEM, variant: 'grpc-response', schemaId: responseSchemaId },
        ],
      },
    ],
  };
}

function messageHeader(
  role: string,
  fullName: string,
  deepLinkSuffix: string,
  ctx: GrpcBuildContext,
): ContentNode {
  return {
    nodeType: nodeTypes.HEADER,
    level: 4,
    label: displayName(fullName, ctx.definition.package),
    deepLinkSuffix,
    grpcMessageRole: role,
  };
}

function typesGroup<T extends TypeDeclaration>(
  label: string,
  segment: string,
  declarations: T[],
  buildContent: TypeContentBuilder<T>,
  ctx: GrpcBuildContext,
): ApiItem {
  const slug = joinWithSeparator(ctx.basePath, segment);
  const items = declarations.map((declaration) => typeItem(declaration, slug, buildContent, ctx));
  return {
    type: 'group',
    label,
    link: slug,
    routeSlug: slug,
    items,
    content: ctx.processContent
      ? buildGroupContent(label, undefined, items, declarations, ctx)
      : null,
  };
}

function typeItem<T extends TypeDeclaration>(
  declaration: T,
  groupSlug: string,
  buildContent: TypeContentBuilder<T>,
  ctx: GrpcBuildContext,
): ApiItem {
  const label = displayName(declaration.fullName, ctx.definition.package);
  const slug = joinWithSeparator(groupSlug, slugOf(declaration.fullName));
  let content = ctx.processContent ? buildContent(declaration, label, ctx) : null;
  return {
    type: 'link',
    label,
    link: slug,
    routeSlug: slug,
    httpVerb: 'schema',
    deprecated: declaration.deprecated,
    content,
  };
}

function buildMessageContent(
  message: TypeDeclaration,
  label: string,
  ctx: GrpcBuildContext,
): ApiItemContent {
  return buildSchemaDefinitionContent(message.fullName, label, ctx.options);
}

const buildEnumContent = withErrorHandling(
  (_protoEnum: ProtoEnum, label: string) => label,
  enumContent,
);

function enumContent(protoEnum: ProtoEnum, label: string, ctx: GrpcBuildContext): ApiItemContent {
  return {
    contentType: contentType.ITEM,
    itemVariant: itemVariant.SCHEMA,
    meta: { name: protoEnum.fullName },
    children: [
      {
        nodeType: nodeTypes.CONTAINER,
        ...(ctx.referencedEnums.has(protoEnum.fullName)
          ? { panels: [grpcReferencesPanel(protoEnum.fullName)] }
          : { fullWidth: true }),
        children: [
          {
            nodeType: nodeTypes.HEADER,
            level: 3,
            label,
            deprecated: protoEnum.deprecated,
            showPageActions: true,
          },
          ...descriptionNodes(protoEnum.description, ctx.options),
          {
            nodeType: nodeTypes.ITEM,
            variant: 'values',
            label: 'Values',
            labelTranslationKey: 'values',
            schemaId: grpcSchemaId(protoEnum.fullName),
            values: protoEnum.values.map((value) => ({
              name: value.name,
              number: value.number,
              description: parseMarkdown(value.description, ctx.options),
              deprecated: value.deprecated,
            })),
          },
        ],
      },
    ],
  };
}

const buildGroupContent = withErrorHandling(
  (label: string) => label,
  groupContent,
  contentType.GROUP,
);

function groupContent(
  label: string,
  description: ProtoDescription | undefined,
  items: ApiItem[],
  sources: GroupItemSource[],
  ctx: GrpcBuildContext,
): ApiItemContent {
  return {
    contentType: contentType.GROUP,
    children: [
      {
        nodeType: nodeTypes.CONTAINER,
        children: [
          { nodeType: nodeTypes.HEADER, level: 2, label, showPageActions: true },
          ...descriptionNodes(description, ctx.options),
        ],
        panels: [
          {
            children: [
              {
                kind: panelKind.GROUP_ITEMS,
                title: 'Overview',
                titleTranslationKey: 'info.title',
                items: groupItemsOf(items, sources, ctx),
              },
            ],
          },
        ],
      },
    ],
  };
}

function groupItemsOf(
  items: ApiItem[],
  sources: GroupItemSource[],
  ctx: GrpcBuildContext,
): GroupItem[] {
  return items.map((item, index) => ({
    title: item.label ?? '',
    summary: extractSummaryText(sources[index].description, ctx.options),
    prefix: sources[index].prefix,
    link: normalizePath(toRelativePath(item.link ?? '', ctx.basePath)),
    deprecated: sources[index].deprecated || undefined,
  }));
}

function descriptionNodes(
  markdown: ProtoDescription | undefined,
  options: ApiDocsOptions,
): ContentNode[] {
  const content = parseMarkdown(markdown, options);
  return content ? [{ nodeType: nodeTypes.MARKDOC, content }] : [];
}

function callKindOf(method: ProtoMethod): GrpcCallKind {
  if (method.requestStream && method.responseStream) return 'bidi-stream';
  if (method.requestStream) return 'client-stream';
  if (method.responseStream) return 'server-stream';
  return 'unary';
}

function slugOf(name: string): string {
  return sanitizeItemId(safeSlugify(name));
}
