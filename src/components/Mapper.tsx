import { memo, type ComponentType, type ReactElement } from 'react';
import { useAtomValue } from 'jotai';

import type { ContentType, NodeTypes } from '../types/common.js';
import type {
  ApiItemContent,
  ContentNode,
  ContainerNode,
  HeaderNode,
  OverviewSectionWrapperNode,
} from '../types/content.js';

import { SECTION_ATTR } from '../constants/openapi.js';
import { routingBasePathAtom } from '../jotai/store.js';
import { joinWithSeparator, normalizePath } from '../utils/url.js';
import { contentType, nodeTypes } from '../types/common.js';
import { OverviewPage } from '../pages/OverviewPage.js';
import { ItemPage } from '../pages/ItemPage.js';
import { GroupPage } from '../pages/GroupPage.js';
import { HeaderItem } from './Header/HeaderItem.js';
import { ErrorBoundary } from './ErrorBoundary.js';
import { EmptyMessageItem } from './EmptyMessageItem.js';
import { MarkdownItem } from './MarkdownItem.js';
import { AdmonitionItem } from './AdmonitionItem.js';
import { InfoMetadataItem } from './InfoMetadataItem.js';
import { ContainerItem } from './ContainerItem.js';
import { ItemContentRenderer } from './ItemContent/ItemContentRenderer.js';
import { SecuritySection } from './Security/SecuritySection.js';
import { ExtensionsItem } from './ExtensionsItem.js';
import { ExternalDocsItem } from './ExternalDocsItem.js';
import { ChannelAddressItem } from './ChannelAddressItem.js';
import { MessageLinksItem } from './MessageLinksItem.js';

export type ContentPageProps = {
  content: ApiItemContent;
  itemPath: string;
  sectionId?: string;
};
export type ContentNodeProps = {
  node: ContentNode;
  parentNode?: ContentNode;
  itemPath?: string;
  sectionId?: string;
};

type BoundaryNodeType = Exclude<
  NodeTypes,
  typeof nodeTypes.HEADER | typeof nodeTypes.CONTAINER | typeof nodeTypes.OVERVIEW_SECTION_WRAPPER
>;

type NodeComponentByType = {
  [K in BoundaryNodeType]: ComponentType<
    Omit<ContentNodeProps, 'node'> & { node: Extract<ContentNode, { nodeType: K }> }
  >;
};

const PAGE_COMPONENT_BY_TYPE: Record<ContentType, ComponentType<ContentPageProps>> = {
  [contentType.OVERVIEW]: OverviewPage,
  [contentType.GROUP]: GroupPage,
  [contentType.ITEM]: ItemPage,
};

const NODE_COMPONENT_BY_TYPE: NodeComponentByType = {
  [nodeTypes.EMPTY_MESSAGE]: EmptyMessageItem,
  [nodeTypes.ITEM]: ItemContentRenderer,
  [nodeTypes.SECURITY]: SecuritySection,
  [nodeTypes.SECURITY_REFS]: SecuritySection,
  [nodeTypes.MARKDOC]: MarkdownItem,
  [nodeTypes.ADMONITION]: AdmonitionItem,
  [nodeTypes.EXTERNAL_DOCS]: ExternalDocsItem,
  [nodeTypes.CHANNEL_ADDRESS]: ChannelAddressItem,
  [nodeTypes.MESSAGE_LINKS]: MessageLinksItem,
  [nodeTypes.INFO_METADATA]: InfoMetadataItem,
  [nodeTypes.EXTENSIONS]: ExtensionsItem,
};

/** Renders overview sections; lives in this module to avoid Mapper ↔ OverviewSectionWrapper circular imports. */
const OverviewSectionWrapperView = memo(function OverviewSectionWrapperView({
  node,
  itemPath,
}: {
  node: OverviewSectionWrapperNode;
  itemPath?: string;
}): ReactElement {
  const { children, sectionId } = node;
  const routingBasePath = useAtomValue(routingBasePathAtom);
  const mapped = children?.map((child, index) => (
    <ComponentMapper
      type={child.nodeType}
      node={child}
      key={`${node.nodeType}_${child.nodeType}_${index}`}
      parentNode={node}
      itemPath={itemPath}
    />
  ));
  const sectionAttrProps = sectionId
    ? { [SECTION_ATTR]: normalizePath(joinWithSeparator(routingBasePath, sectionId)) }
    : {};
  return (
    <div id={itemPath} {...sectionAttrProps}>
      {mapped}
    </div>
  );
});

export function ComponentMapper(
  props: { type: ContentType; sectionId?: string } & ContentPageProps,
): ReactElement;
export function ComponentMapper(props: { type: NodeTypes } & ContentNodeProps): ReactElement;

export function ComponentMapper(
  props:
    | ({ type: ContentType; sectionId?: string } & ContentPageProps)
    | ({ type: NodeTypes } & ContentNodeProps),
): ReactElement {
  if ('content' in props) {
    const { type, content, itemPath, sectionId } = props;
    const PageComponent = PAGE_COMPONENT_BY_TYPE[type];
    return <PageComponent content={content} itemPath={itemPath} sectionId={sectionId} />;
  }

  const { type, node, parentNode, itemPath, sectionId } = props;

  if (type === nodeTypes.HEADER) {
    return <HeaderItem node={node as HeaderNode} path={itemPath ?? ''} parentNode={parentNode} />;
  }

  if (type === nodeTypes.OVERVIEW_SECTION_WRAPPER) {
    return (
      <OverviewSectionWrapperView node={node as OverviewSectionWrapperNode} itemPath={itemPath} />
    );
  }

  if (type === nodeTypes.CONTAINER) {
    return <ContainerItem node={node as ContainerNode} itemPath={itemPath} sectionId={sectionId} />;
  }

  const Component = NODE_COMPONENT_BY_TYPE[type] as ComponentType<ContentNodeProps>;
  return (
    <ErrorBoundary scope="node" subject={type}>
      <Component node={node} parentNode={parentNode} itemPath={itemPath} />
    </ErrorBoundary>
  );
}
