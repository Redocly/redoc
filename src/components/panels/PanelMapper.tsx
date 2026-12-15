import { memo } from 'react';

import type { ComponentType, ReactElement } from 'react';
import type { PanelNode, PanelItem } from '../../types/content.js';
import type { PanelNodeProps } from './PanelNodeProps.js';

import { panelKind } from '../../types/common.js';
import { ErrorBoundary } from '../ErrorBoundary.js';
import { DownloadPanelItem } from './DownloadPanelItem.js';
import { OverviewPanelItem } from './OverviewPanelItem.js';
import { ServerPanelItem } from './ServerItem/ServerPanelItem.js';
import { BrokerPanelItem } from './asyncapi/BrokerItem/BrokerPanelItem.js';
import { ChannelBindingPanelItem } from './asyncapi/ChannelBindingItem/ChannelBindingItem.js';
import { OperationBindingPanelItem } from './asyncapi/OperationBindingItem/OperationBindingItem.js';
import { MessageBindingPanelItem } from './asyncapi/MessageBindingItem/MessageBindingItem.js';
import { MessageReferencesPanelItem } from './asyncapi/MessageReferencesItem/MessageReferencesItem.js';
import { GroupPanelItem } from './GroupPanelItem.js';
import { ExamplesPanelItem } from './ExampleItem/ExamplesPanelItem.js';
import { McpPanelItem } from './McpPanelItem.js';
import { McpExamplePanelItem } from './McpExamplePanelItem.js';
import { ReferencesPanelItem } from './ReferencesPanelItem.js';
import { LocationsPanelItem } from './LocationsPanelItem.js';

type DirectPanelKind =
  | typeof panelKind.DOWNLOAD
  | typeof panelKind.SERVERS
  | typeof panelKind.BROKERS
  | typeof panelKind.CHANNEL_BINDING
  | typeof panelKind.OPERATION_BINDING
  | typeof panelKind.MESSAGE_BINDING
  | typeof panelKind.MESSAGE_REFERENCES
  | typeof panelKind.REFERENCES
  | typeof panelKind.LOCATIONS
  | typeof panelKind.GROUP_ITEMS
  | typeof panelKind.MCP_EXAMPLE;

type PanelNodeByKind<TKind extends DirectPanelKind> = Extract<
  PanelNode,
  { children: [Extract<PanelItem, { kind: TKind }>, ...PanelItem[]] }
>;

type DirectPanelComponentByKind = {
  [K in DirectPanelKind]: (props: { node: PanelNodeByKind<K> }) => ReactElement | null;
};

const OVERVIEW_ITEM_KINDS: PanelItem['kind'][] = [
  panelKind.EXTERNAL_LINK,
  panelKind.EMAIL,
  panelKind.ATTRIBUTE,
];
const MCP_SPECIAL_ITEM_KINDS: PanelItem['kind'][] = [panelKind.TAGS, panelKind.CONNECT_MCP_BUTTON];

const EXAMPLE_ITEM_KINDS: PanelItem['kind'][] = [
  panelKind.PAYLOAD,
  panelKind.CODE_SAMPLE,
  panelKind.CALLBACK_PAYLOAD,
  panelKind.RESPONSE,
  panelKind.GRAPHQL_QUERY,
  panelKind.GRAPHQL_RESPONSE,
  panelKind.GRAPHQL_TYPE_SAMPLE,
  panelKind.GRPC_REQUEST,
];

const PANEL_COMPONENT_BY_KIND: DirectPanelComponentByKind = {
  [panelKind.DOWNLOAD]: DownloadPanelItem,
  [panelKind.SERVERS]: ServerPanelItem,
  [panelKind.BROKERS]: BrokerPanelItem,
  [panelKind.CHANNEL_BINDING]: ChannelBindingPanelItem,
  [panelKind.OPERATION_BINDING]: OperationBindingPanelItem,
  [panelKind.MESSAGE_BINDING]: MessageBindingPanelItem,
  [panelKind.MESSAGE_REFERENCES]: MessageReferencesPanelItem,
  [panelKind.REFERENCES]: ReferencesPanelItem,
  [panelKind.LOCATIONS]: LocationsPanelItem,
  [panelKind.GROUP_ITEMS]: GroupPanelItem,
  [panelKind.MCP_EXAMPLE]: McpExamplePanelItem,
};

function hasOnlyKind<K extends DirectPanelKind>(
  node: PanelNode,
  kind: K,
): node is PanelNodeByKind<K> {
  return node.children.length > 0 && node.children.every((item) => item.kind === kind);
}

function isDirectPanelKind(kind: PanelItem['kind']): kind is DirectPanelKind {
  return kind in PANEL_COMPONENT_BY_KIND;
}

function renderKind<K extends DirectPanelKind>(node: PanelNode, kind: K): ReactElement | null {
  if (!hasOnlyKind(node, kind)) {
    return null;
  }

  const Component: ComponentType<{ node: PanelNodeByKind<K> }> = PANEL_COMPONENT_BY_KIND[kind];
  return <Component node={node} />;
}

function resolvePanelComponent(node: PanelNode): ReactElement | null {
  if (!node?.children?.length) {
    return null;
  }

  const itemKinds = node.children.map((entry) => entry.kind);
  const uniqueKinds = new Set(itemKinds);

  if (itemKinds.some((kind) => MCP_SPECIAL_ITEM_KINDS.includes(kind))) {
    return <McpPanelItem node={node} />;
  }

  if (itemKinds.every((kind) => OVERVIEW_ITEM_KINDS.includes(kind))) {
    return <OverviewPanelItem node={node} />;
  }

  if (itemKinds.length > 0 && itemKinds.every((kind) => EXAMPLE_ITEM_KINDS.includes(kind))) {
    return <ExamplesPanelItem node={node} />;
  }

  const [kind] = uniqueKinds;
  return uniqueKinds.size === 1 && isDirectPanelKind(kind) ? renderKind(node, kind) : null;
}

function ResolvedPanel({ node }: PanelNodeProps): ReactElement | null {
  return resolvePanelComponent(node);
}

function PanelMapperComponent({ node }: PanelNodeProps): ReactElement {
  return (
    <ErrorBoundary scope="node">
      <ResolvedPanel node={node} />
    </ErrorBoundary>
  );
}

export const PanelMapper = memo(PanelMapperComponent);
