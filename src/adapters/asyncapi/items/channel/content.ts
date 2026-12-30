import type {
  ContentNode,
  PanelNode,
  ApiItemContent,
  ParameterData,
  MessageBindingData,
  MessageReferencesGroups,
  MessageChannelReference,
} from '../../../../types/content.js';
import type {
  AsyncApiChannel,
  AsyncApiCorrelationId,
  AsyncApiDefinition,
  AsyncApiMessage,
  AsyncApiParameter,
  AsyncApiServer,
  ProtocolVariant,
} from '../../../../types/asyncapi.js';
import type { ParseMarkdownOptions } from '../../../utils/parseMarkdown.js';

import { asString } from '../../../../utils/string.js';
import type { UniqueSlugger } from '../../../../utils/unique-slugger.js';
import { normalizeBadges } from '../../../../utils/normalize-badges.js';
import { encodeJsonPointerSegment, localRefPath } from '../../../../utils/refPointer.js';
import { channelLink, createRouteIds, relativeLink, type RouteIds } from '../../routes.js';
import { JsonPointer } from '../../../openapi/utils/JsonPointer.js';
import {
  contentType,
  itemVariant,
  nodeTypes,
  panelKind,
  schemaKind,
} from '../../../../types/common.js';
import {
  isOpenAPIRef,
  registerExample,
  registerSchema,
  schemaExampleValues,
  withErrorHandling,
} from '../../../helpers.js';
import { objectBindings } from '../../build/utils.js';
import {
  readRbacScope,
  rbacProp,
  rbacFrom,
  hasRbacScope,
  nestedRbacScope,
  refPathRbacScope,
  splitRbacSection,
  type RbacProp,
} from '../../../rbac.js';
import { parseMarkdown } from '../../../utils/parseMarkdown.js';
import {
  componentLabelsByProtocol,
  itemLabelsByProtocol,
} from '../../utils/get-protocol-labels.js';
import { resolveInDoc } from '../../utils/resolveInDoc.js';
import { resolveAsyncApiSchema } from '../../utils/resolve-schema.js';
import { registerMessageExamples } from '../../utils/register-message-examples.js';
import { getChannelLabel } from '../../utils/get-channel-label.js';
import { asyncApiContext } from '../../buildContext.js';
import { toBrokerData } from '../../panels/brokers.js';

export function buildMessageReferencesGroups(
  document: AsyncApiDefinition,
  messageKey: string,
  protocol: ProtocolVariant | null | undefined,
  tagSlugger: UniqueSlugger,
  channelRouteIds: RouteIds = createRouteIds(document.channels),
): MessageReferencesGroups {
  const groups: MessageReferencesGroups = { exchanges: [], queues: [] };
  if (!document.channels) return groups;

  for (const [channelKey, refChannel] of Object.entries(document.channels)) {
    if (!refChannel?.messages?.[messageKey]) continue;

    const refLabels = itemLabelsByProtocol(protocol ?? null, refChannel.bindings);
    const tagName = refChannel.tags?.map((tag) => asString(tag?.name)).find(Boolean);
    const routeId = channelRouteIds(channelKey);
    const link = channelLink({
      basePath: '',
      tagSlug: tagName ? tagSlugger(tagName) : undefined,
      protocolSlug: `${refLabels.channel}s`,
      channelId: routeId,
    });

    const reference: MessageChannelReference = {
      key: routeId,
      label: getChannelLabel(refChannel, channelKey),
      link: relativeLink(link, ''),
      ...rbacFrom(refChannel),
    };

    if (refChannel.bindings?.amqp?.is === 'routingKey') {
      groups.exchanges.push(reference);
    } else {
      groups.queues.push(reference);
    }
  }

  return groups;
}

function _buildChannelContent(
  channelId: string,
  channel: AsyncApiChannel,
  document: AsyncApiDefinition,
  markdownOptions: ParseMarkdownOptions,
  protocol?: ProtocolVariant | null,
): ApiItemContent {
  const { storeCtx } = asyncApiContext.get();
  const children: ContentNode[] = [];
  const channelTitle = getChannelLabel(channel, channelId);
  const labels = componentLabelsByProtocol({
    protocol: protocol ?? null,
    channelBindings: channel.bindings,
  });

  const channelChildren: ContentNode[] = [
    {
      nodeType: nodeTypes.HEADER,
      level: 3,
      label: channelTitle,
      badges: normalizeBadges(channel['x-badges']),
      showPageActions: true,
      protocolTag: {
        label: labels.channel,
        color: labels.channel.toLowerCase(),
      },
    },
  ];

  const address = asString(channel.address);
  if (address) {
    channelChildren.push({
      nodeType: nodeTypes.CHANNEL_ADDRESS,
      address,
    });
  }

  const summaryAst = parseMarkdown(channel.summary, markdownOptions);
  if (summaryAst) {
    channelChildren.push({ nodeType: nodeTypes.MARKDOC, content: summaryAst });
  }

  const description = parseMarkdown(channel.description, markdownOptions);
  if (description) {
    channelChildren.push({ nodeType: nodeTypes.MARKDOC, content: description });
  }

  const extDocs = channel.externalDocs;
  if (extDocs?.url) {
    channelChildren.push({
      nodeType: nodeTypes.EXTERNAL_DOCS,
      url: extDocs.url,
      description: parseMarkdown(extDocs.description, markdownOptions) ?? [],
    });
  }

  if (channel.parameters && Object.keys(channel.parameters).length > 0) {
    const { sectionRbac, entries: paramEntries } = splitRbacSection(channel.parameters);

    const params: ParameterData[] = paramEntries.map(([name, param]) => {
      const resolved = resolveInDoc<AsyncApiParameter>(document, param) ?? param;

      const paramSchema: Record<string, unknown> = { type: resolved.location || 'string' };
      if (resolved.enum) paramSchema.enum = resolved.enum;
      if (resolved.default !== undefined) paramSchema.default = resolved.default;
      if (resolved.description) paramSchema.description = resolved.description;
      if (resolved.examples?.length) paramSchema.examples = resolved.examples;

      const schemaId = registerSchema(storeCtx.schemaStore, storeCtx.hashIndex, {
        kind: schemaKind.JSON_SCHEMA,
        data: paramSchema,
      });

      return Object.assign(
        { name, in: 'path' as const, schemaId, description: resolved.description },
        rbacProp(readRbacScope(resolved)),
      );
    });

    channelChildren.push(
      {
        nodeType: nodeTypes.HEADER,
        level: 4,
        label: 'Parameters',
        labelTranslationKey: 'parameters',
        deepLinkSuffix: 'parameters',
        ...rbacProp(sectionRbac),
      },
      {
        nodeType: nodeTypes.ITEM,
        variant: 'parameters',
        parameters: params,
        pointer: `channels/${channelId}/parameters`,
        ...rbacProp(sectionRbac),
      },
    );
  }

  const channelPanels: PanelNode[] = [];

  const { sectionRbac: serversSectionRbac, entries: serverEntries } = splitRbacSection(
    document.servers,
  );
  const listedServers = channel.servers?.length
    ? new Set(channel.servers.map((server) => resolveInDoc<AsyncApiServer>(document, server)))
    : undefined;
  const channelServers = serverEntries.flatMap(([key, entry]) => {
    const server = resolveInDoc<AsyncApiServer>(document, entry);
    return server && (!listedServers || listedServers.has(server)) ? [{ key, entry, server }] : [];
  });

  if (listedServers && channelServers.length > 0) {
    channelPanels.push({
      children: [
        {
          kind: panelKind.BROKERS,
          panelLabel: labels.servers,
          brokers: channelServers.map(({ key, entry }) =>
            toBrokerData(key, entry, document, markdownOptions, serversSectionRbac),
          ),
        },
      ],
    });
  }

  const [channelBinding] = objectBindings(channel.bindings, channelTitle, document);
  if (channelBinding) {
    const [bindingKey, bindingValue] = channelBinding;
    channelPanels.push({
      title: labels.channelBinding,
      children: [
        {
          kind: panelKind.CHANNEL_BINDING,
          panelLabel: labels.channelBinding,
          bindingKey,
          bindingValue,
        },
      ],
    });
  }

  children.push({
    nodeType: nodeTypes.CONTAINER,
    children: channelChildren,
    panels: channelPanels.length > 0 ? channelPanels : undefined,
  });

  if (channel.messages && Object.keys(channel.messages).length > 0) {
    const { sectionRbac, entries: messageEntries } = splitRbacSection(channel.messages);

    const messageChildren: ContentNode[] = [
      {
        nodeType: nodeTypes.HEADER,
        level: 4,
        label: 'Messages',
        labelTranslationKey: 'messages',
        deepLinkSuffix: 'messages',
      },
    ];

    const bindingsByMessageKey: Record<string, MessageBindingData> = {};

    const messages = messageEntries.map(([name, rawMessage]) => {
      const message = resolveInDoc<AsyncApiMessage>(document, rawMessage) ?? rawMessage;
      let schemaId: string | undefined;
      let headerSchemaId: string | undefined;
      const refRbac = readRbacScope(rawMessage);
      const rbac = refRbac ?? readRbacScope(message);

      const resolvedPayload =
        message.payload && typeof message.payload === 'object'
          ? resolveAsyncApiSchema(message.payload)
          : undefined;
      if (storeCtx) {
        if (resolvedPayload) {
          schemaId = registerSchema(storeCtx.schemaStore, storeCtx.hashIndex, {
            kind: schemaKind.JSON_SCHEMA,
            data: resolvedPayload,
          });
        }
      }

      if (storeCtx && message.headers && typeof message.headers === 'object') {
        const resolvedHeaders = resolveAsyncApiSchema(message.headers);
        if (resolvedHeaders) {
          headerSchemaId = registerSchema(storeCtx.schemaStore, storeCtx.hashIndex, {
            kind: schemaKind.JSON_SCHEMA,
            data: resolvedHeaders,
          });
        }
      }

      const messageRefPath =
        isOpenAPIRef(rawMessage) && !refRbac ? localRefPath(rawMessage.$ref) : undefined;
      const messagePointer = messageRefPath ?? ['channels', channelId, 'messages', name];
      const exampleIds = storeCtx
        ? registerMessageExamples(storeCtx.exampleStore, message, messagePointer)
        : [];
      if (storeCtx && exampleIds.length === 0) {
        const schema = resolveInDoc(document, resolvedPayload);
        const scope = nestedRbacScope(
          readRbacScope(schemaId === undefined ? undefined : storeCtx.schemaStore[schemaId]),
          nestedRbacScope(refPathRbacScope(document, resolvedPayload), readRbacScope(schema)),
        );
        const listId = [...messagePointer, 'payload', 'examples']
          .map(encodeJsonPointerSegment)
          .join('/');
        schemaExampleValues(schema).forEach((value, index) => {
          exampleIds.push(
            registerExample(storeCtx.exampleStore, {
              value,
              id: `${listId}/${index}`,
              ...rbacProp(scope),
            }),
          );
        });
      }

      if (storeCtx) {
        for (const [bindingKey, bindingValue] of objectBindings(message.bindings, name, document)) {
          let keySchemaId: string | undefined;
          if (bindingKey === 'kafka') {
            const kafkaKey = (bindingValue as { key?: unknown }).key;
            if (kafkaKey && typeof kafkaKey === 'object') {
              const key = resolveAsyncApiSchema(kafkaKey);
              keySchemaId = registerSchema(storeCtx.schemaStore, storeCtx.hashIndex, {
                kind: schemaKind.JSON_SCHEMA,
                data: {
                  type: 'object',
                  properties: { key },
                },
              });
            }
          }

          bindingsByMessageKey[name] = {
            bindingKey,
            bindingValue,
            keySchemaId,
            ...rbacProp(rbac),
          };
          break;
        }
      }

      const ext = message.externalDocs;
      const externalDocs = ext?.url
        ? {
            url: ext.url,
            description: parseMarkdown(ext.description, markdownOptions) ?? [],
          }
        : undefined;

      const correlationId = resolveInDoc<AsyncApiCorrelationId>(document, message.correlationId);

      return Object.assign(
        {
          name,
          label: asString(message.title) ?? asString(message.name) ?? name,
          summary: typeof message.summary === 'string' ? message.summary : undefined,
          description: parseMarkdown(message.description, markdownOptions),
          contentType: message.contentType,
          schemaId,
          headerSchemaId,
          exampleIds: exampleIds.length > 0 ? exampleIds : undefined,
          payloadLabel: labels.payload,
          externalDocs,
          correlationId: correlationId?.location
            ? { location: correlationId.location, description: correlationId.description }
            : undefined,
        },
        rbacProp(rbac),
      );
    });

    messageChildren.push({
      nodeType: nodeTypes.ITEM,
      variant: 'messages',
      messages,
      pointer: `channels/${channelId}/messages`,
    });

    const visibleMessages = messages.filter((message) => !hasRbacScope(message));
    const allExampleIds = visibleMessages.flatMap((message) => message.exampleIds ?? []);
    const firstSchemaId = visibleMessages.find((message) => message.schemaId)?.schemaId;
    const hasAnyMessageSample = messages.some(
      (message) => message.schemaId || (message.exampleIds?.length ?? 0) > 0,
    );
    const messagesByKey: Record<string, { schemaId?: string; exampleIds?: string[] } & RbacProp> =
      {};
    for (const message of messages) {
      const rbac = readRbacScope(message);
      messagesByKey[message.name] = {
        schemaId: message.schemaId,
        exampleIds: message.exampleIds,
        ...rbacProp(rbac),
      };
    }
    const messagePanels: PanelNode[] = [];
    if (hasAnyMessageSample) {
      messagePanels.push({
        children: [
          {
            kind: panelKind.PAYLOAD,
            panelLabel: labels.payload,
            exampleIds: allExampleIds.length > 0 ? allExampleIds : undefined,
            schemaId: firstSchemaId,
            examples: allExampleIds.map(() => ({})),
            messagesByKey,
          },
        ],
      });
    }

    if (Object.keys(bindingsByMessageKey).length > 0) {
      messagePanels.push({
        title: 'Message configuration',
        children: [
          {
            kind: panelKind.MESSAGE_BINDING,
            bindingsByMessageKey,
          },
        ],
      });
    }

    if (protocol === 'amqp') {
      const referencesByMessageKey: Record<string, MessageReferencesGroups> = {};
      let hasAnyReference = false;
      for (const message of messages) {
        const groups = buildMessageReferencesGroups(
          document,
          message.name,
          protocol,
          asyncApiContext.get().tagSlugger,
          asyncApiContext.get().channelRouteIds,
        );
        if (groups.exchanges.length > 0 || groups.queues.length > 0) {
          referencesByMessageKey[message.name] = groups;
          hasAnyReference = true;
        }
      }
      if (hasAnyReference) {
        messagePanels.push({
          children: [
            {
              kind: panelKind.MESSAGE_REFERENCES,
              referencesByMessageKey,
            },
          ],
        });
      }
    }

    children.push({
      nodeType: nodeTypes.CONTAINER,
      children: messageChildren,
      panels: messagePanels.length > 0 ? messagePanels : undefined,
      ...rbacProp(sectionRbac),
    });
  }

  return {
    contentType: contentType.ITEM,
    itemVariant: itemVariant.CHANNEL,
    meta: {
      name: channelTitle,
      pointer: JsonPointer.compile(['channels', channelId]), // Source JSON pointer for WYSIWYG cursor sync.
      protocolTag: {
        label: labels.channel,
        color: labels.channel.toLowerCase(),
      },
    },
    children,
  };
}

export const buildChannelContent = withErrorHandling(
  (channelId, channel) => getChannelLabel(channel, channelId),
  _buildChannelContent,
);
