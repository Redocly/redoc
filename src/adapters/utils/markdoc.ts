import type { Node, RenderableTreeNode, Tag } from '@redocly/markdoc';
import type { ContentNode, OverviewSectionWrapperNode } from '../../types/content.js';
import type { ApiItem } from '../../types/store.js';
import type { ApiDocsOptions } from '../../types/options.js';
import type { MarkdownHeading } from '../../types/openapi.js';

import { isForAgentsOnly } from '@redocly/theme/markdoc/tags/visibility';

import { contentType, itemVariant, nodeTypes } from '../../types/common.js';
import { safeSlugify, slugifyHeading } from '../../utils/string.js';
import type { ParseMarkdownOptions } from './parseMarkdown.js';
import { parseMarkdown } from './parseMarkdown.js';
import { hasStrippedSyntax, isPlainText } from './isPlainText.js';
import { joinWithSeparator, normalizePath } from '../../utils/url.js';
import { buildDeepLinkUrl } from '../../utils/deep-link.js';
import { getDOMPurify } from './dompurify.js';
import { type RbacScope, rbacProp } from '../rbac.js';

export type { MarkdownHeading };
export type MarkdownSanitizeOptions = {
  sanitize?: ApiDocsOptions['sanitize'];
};

export type DescriptionSegment =
  | { kind: 'markdoc'; node: ContentNode }
  | { kind: 'schemaDefinition'; node: ContentNode };

type ExtractDescriptionSegmentsOptions = {
  sliceAtFirstHeading?: boolean;
};

function isSchemaDefinitionTag(node: Node): boolean {
  return node.type === 'tag' && node.tag === 'schemaDefinition';
}

const ATX_HEADING_RE = /^[ \t]{0,3}#{1,6}[ \t]/m;

// The raw source before the first ATX heading line. Only a heuristic for the plain-text fast
// path below: misses (setext headings, `#` inside a fence) leave markdown syntax in the prefix,
// which fails isPlainText and falls back to real parsing — never a wrong result.
function contentUntilFirstAtxHeading(source: string): string {
  const headingIndex = source.search(ATX_HEADING_RE);
  return headingIndex === -1 ? source : source.slice(0, headingIndex);
}

export function extractContentUntilFirstHeading(
  ast: Node | Node[] | string | undefined,
  options?: ParseMarkdownOptions,
): Node[] | string | undefined {
  if (typeof ast === 'string') {
    const prefix = contentUntilFirstAtxHeading(ast).trim();
    if (isPlainText(prefix)) {
      return prefix;
    }
  }

  const normalizedAst = parseMarkdown(ast, options);

  if (!normalizedAst) {
    return;
  }

  if (typeof normalizedAst === 'string') {
    return normalizedAst;
  }

  if (Array.isArray(normalizedAst)) {
    const headingIndex = normalizedAst.findIndex((node) => node.type === 'heading');
    return headingIndex === -1 ? normalizedAst : normalizedAst.slice(0, headingIndex);
  }

  if (!normalizedAst.children || !Array.isArray(normalizedAst.children)) {
    return;
  }

  const headingIndex = normalizedAst.children.findIndex((node) => node.type === 'heading');
  if (headingIndex === -1) {
    return [normalizedAst];
  }

  // Never truncate in place: the AST may be shared and section extraction reads it next.
  return normalizedAst.children.slice(0, headingIndex);
}

export function extractDescriptionSegments(
  ast: Node | Node[] | string | undefined,
  options?: ParseMarkdownOptions,
  { sliceAtFirstHeading = false }: ExtractDescriptionSegmentsOptions = {},
): DescriptionSegment[] {
  if (typeof ast === 'string' && sliceAtFirstHeading) {
    const prefix = contentUntilFirstAtxHeading(ast).trim();
    if (isPlainText(prefix)) {
      return [{ kind: 'markdoc', node: { nodeType: nodeTypes.MARKDOC, content: prefix } }];
    }
  }

  const normalizedAst = parseMarkdown(ast, options);
  if (!normalizedAst) return [];

  if (typeof normalizedAst === 'string') {
    return [{ kind: 'markdoc', node: { nodeType: nodeTypes.MARKDOC, content: normalizedAst } }];
  }

  let topLevel = Array.isArray(normalizedAst) ? normalizedAst : (normalizedAst.children ?? []);
  if (sliceAtFirstHeading) {
    const headingIndex = topLevel.findIndex((node) => node.type === 'heading');
    if (headingIndex !== -1) topLevel = topLevel.slice(0, headingIndex);
  }

  const segments: DescriptionSegment[] = [];
  let inlineBatch: Node[] = [];

  const flushInline = (): void => {
    if (inlineBatch.length > 0) {
      segments.push({
        kind: 'markdoc',
        node: { nodeType: nodeTypes.MARKDOC, content: inlineBatch },
      });
      inlineBatch = [];
    }
  };

  for (const node of topLevel) {
    if (isSchemaDefinitionTag(node)) {
      flushInline();
      segments.push({
        kind: 'schemaDefinition',
        node: { nodeType: nodeTypes.MARKDOC, content: [node] },
      });
    } else {
      inlineBatch.push(node);
    }
  }
  flushInline();
  return segments;
}

export function resolveMarkdocHeadingDeepSuffix(
  id: string,
  operationId: string,
  deepLinkSuffix?: string,
): string {
  const raw = id.toLowerCase();
  const resolvedSuffix = raw.startsWith('section/') ? raw.slice('section/'.length) : raw;

  const routeKey = operationId.toLowerCase();
  let deepSuffix = resolvedSuffix !== routeKey ? resolvedSuffix : '';
  if (deepLinkSuffix) {
    deepSuffix = joinWithSeparator(deepLinkSuffix, deepSuffix);
  }
  return deepSuffix;
}

// Ids may arrive already prefixed when items are built more than once for the same document.
function stripBasePrefixes(id: string, ...bases: Array<string | undefined>): string {
  let result = id.toLowerCase();
  for (const base of bases) {
    const prefix = base ? `${base.toLowerCase()}/` : '';
    if (prefix && `${result}/`.startsWith(prefix)) {
      result = result.slice(prefix.length);
    }
  }
  return result;
}

export const HEADING_SCOPE_VARIABLE = '$$apiDocsHeadingScope';

export type HeadingScope = { operationId: string; deepLinkSuffix?: string };

/** Scope of a partial outside any `#` section of the overview: the ids inline headings get. */
export const OVERVIEW_ROOT_SCOPE: HeadingScope = { operationId: '', deepLinkSuffix: 'section' };

export function scopedHeadingAttributes(
  relativeId: string,
  { operationId, deepLinkSuffix }: HeadingScope,
): { id: string; deepLinkHash: string } {
  const deepSuffix = resolveMarkdocHeadingDeepSuffix(relativeId, operationId, deepLinkSuffix);
  return {
    id: joinWithSeparator(operationId, deepSuffix).toLowerCase(),
    deepLinkHash: buildDeepLinkUrl('', operationId, deepSuffix),
  };
}

function stampPartialScope(node: Node, scope: HeadingScope): void {
  if (node.type === 'tag' && node.tag === 'partial') {
    node.attributes.variables = { ...node.attributes.variables, [HEADING_SCOPE_VARIABLE]: scope };
  }
}

function scopePartialHeadings(node: Node, scope: HeadingScope): void {
  stampPartialScope(node, scope);
  for (const child of node.children ?? []) {
    scopePartialHeadings(child, scope);
  }
}

/**
 * Hands out anchors in document order: a generated one that an earlier heading already has gets
 * a `-1`, `-2`… suffix that no heading claims by itself. Authored anchors are kept as written.
 */
function createAnchorClaimer(plainAnchors: Iterable<string>) {
  const reserved = new Set(plainAnchors);
  const taken = new Set<string>();

  return (anchor: string, isAuthored: boolean): string => {
    let unique = anchor;
    if (!isAuthored && taken.has(anchor)) {
      let duplicate = 1;
      do {
        unique = `${anchor}-${duplicate++}`;
      } while (taken.has(unique) || reserved.has(unique));
    }
    taken.add(unique);
    return unique;
  };
}

// Whole inline subtree, matching the render-time fallback in `getMarkdownHeaderId`;
// taking only the first text node truncates `## Mixed \`code\` and **bold**` to `mixed`.
function slugifyHeadingNode(node: Node): string {
  return slugifyHeading(collectTextContent(node)).toLowerCase();
}

export function resolveMarkdocHeadingIds(
  ast: Node | Node[] | string,
  operationId: string,
  deepLinkSuffix?: string,
): void {
  if (typeof ast === 'string') {
    return;
  }

  const headings: Array<{ node: Node; relativeId: string; isAuthored: boolean }> = [];

  const walk = (node: Node): void => {
    if (node.type === 'heading' && node.attributes?.level) {
      const isAuthored = Boolean(node.attributes.id);
      const relativeId = isAuthored
        ? stripBasePrefixes(node.attributes.id, operationId, deepLinkSuffix)
        : slugifyHeadingNode(node);
      // Nothing to slug (a heading holding only an image): an empty relative id would
      // resolve to the section suffix itself and collide with that section's own anchor.
      if (relativeId) headings.push({ node, relativeId, isAuthored });
    }
    stampPartialScope(node, { operationId, deepLinkSuffix });
    for (const child of node.children ?? []) {
      walk(child);
    }
  };

  if (Array.isArray(ast)) {
    for (const node of ast) {
      walk(node);
    }
  } else {
    walk(ast);
  }

  const claimAnchor = createAnchorClaimer(headings.map(({ relativeId }) => relativeId));
  for (const { node, relativeId, isAuthored } of headings) {
    Object.assign(
      node.attributes,
      scopedHeadingAttributes(claimAnchor(relativeId, isAuthored), { operationId, deepLinkSuffix }),
    );
  }
}

// `saveHeading` overwrites `attributes.id`, and items can be built again over the same nodes;
// the authored id kept here lets every run derive the same `id` and `previousId`.
const authoredHeadingIds = new WeakMap<Node, string | undefined>();

export function extractMarkdownSections(
  description: Node | Node[] | string | undefined,
  options?: ParseMarkdownOptions,
  operationId?: string,
  isTagContext?: boolean,
): MarkdownHeading[] {
  const ast = parseMarkdown(description, options);

  if (!ast) return [];

  if (typeof ast === 'string') return [];

  const items: MarkdownHeading[] = [];
  let currentTopHeading: MarkdownHeading | undefined;

  const headingId = (
    name: string,
    authoredId: string | undefined,
    parentId: string | undefined,
    slugifyName: (value: string) => string,
  ): string => {
    const hasParent = parentId !== undefined;

    const base = hasParent ? parentId : operationId;

    let relativeFragment: string;
    if (authoredId) {
      relativeFragment = stripBasePrefixes(authoredId, base);
    } else if (hasParent || isTagContext) {
      relativeFragment = slugifyName(name);
    } else {
      relativeFragment = `section/${slugifyName(name)}`;
    }

    return joinWithSeparator(base, relativeFragment).toLowerCase();
  };

  const headingName = (node: Node): string => unescapeHTMLChars(collectTextContent(node).trim());

  const getAuthoredId = (node: Node): string | undefined => {
    if (!authoredHeadingIds.has(node)) authoredHeadingIds.set(node, node.attributes.id);
    return authoredHeadingIds.get(node);
  };

  const topLevel = Array.isArray(ast) ? ast : (ast.children ?? []);

  // The ids the headings would get on their own, so a suffixed duplicate never takes one.
  // A child's id is built on its section's final id, so the sections are settled first.
  const headingNodes = topLevel.filter((node) => node.attributes?.level);
  const isTopHeading = (node: Node) => node.type === 'heading' && node.attributes.level === 1;
  const plainTopIds = headingNodes
    .filter(isTopHeading)
    .map((node) => headingId(headingName(node), getAuthoredId(node), undefined, slugifyHeading));
  const claimTopAnchor = createAnchorClaimer(plainTopIds);
  const plainIds: string[] = [];
  let finalTopId: string | undefined;
  for (const node of headingNodes) {
    const authoredId = getAuthoredId(node);
    const plainId = headingId(
      headingName(node),
      authoredId,
      isTopHeading(node) ? undefined : finalTopId,
      slugifyHeading,
    );
    plainIds.push(plainId);
    if (isTopHeading(node)) finalTopId = claimTopAnchor(plainId, Boolean(authoredId));
  }
  const claimAnchor = createAnchorClaimer(plainIds);

  const saveHeading = (node: Node, parent?: MarkdownHeading): MarkdownHeading => {
    const authoredId = getAuthoredId(node);
    const name = headingName(node);
    const slug = authoredId || slugifyHeading(name);
    const plainId = headingId(name, authoredId, parent?.id, slugifyHeading);
    // A heading with nothing to slug resolves to its section's own id: there is nothing to suffix.
    const id = slug ? claimAnchor(plainId, Boolean(authoredId)) : plainId;
    const previousId = headingId(
      unescapeHTMLChars(getMarkdownContent(node) || ''),
      authoredId,
      parent?.previousId,
      safeSlugify,
    );

    node.attributes.id = id;

    const item: MarkdownHeading = {
      id,
      previousId,
      name,
      level: node.attributes.level,
      items: [],
      ast: [node],
    };
    (parent?.items ?? items).push(item);
    return item;
  };

  const getMarkdownContent = (node: Node | undefined): string | undefined => {
    if (typeof node?.attributes?.content === 'string') {
      return node.attributes.content;
    }
    if (node?.children) {
      return getMarkdownContent(node.children[0]);
    }
    return undefined;
  };

  const processAst = (node: Node): void => {
    if (!node.attributes?.level) {
      const scopeId = currentTopHeading?.id ?? operationId;
      scopePartialHeadings(node, scopeId ? { operationId: scopeId } : OVERVIEW_ROOT_SCOPE);
    }
    if (node.type === 'heading' && node.attributes?.level === 1) {
      currentTopHeading = saveHeading(node);
    } else if (node.attributes?.level) {
      saveHeading(node, currentTopHeading);
    } else if (currentTopHeading?.items?.length) {
      currentTopHeading.items[currentTopHeading.items.length - 1]?.ast?.push(node);
    } else if (items.length) {
      items[items.length - 1]?.ast?.push(node);
    }
  };

  for (const node of topLevel) {
    processAst(node);
  }

  const headings = items.flatMap((item) => [item, ...item.items]);
  const ids = new Set(headings.map(({ id }) => id));
  for (const heading of headings) {
    if (heading.previousId === undefined) continue;
    if (ids.has(heading.previousId)) delete heading.previousId;
    else ids.add(heading.previousId);
  }
  return items;
}

export function buildMarkdownSectionItem({
  heading,
  basePath,
  withContent = true,
  rbac,
}: {
  heading: MarkdownHeading;
  basePath: string;
  /** `false` builds the navigation entry only: `content` is null. */
  withContent?: boolean;
  /** The access scope of the section and of each section under it. */
  rbac?: RbacScope;
}): ApiItem {
  const hasChildren = heading.items.length > 0;
  const slug = joinWithSeparator(basePath, heading.id).toLowerCase();

  const childItems: ApiItem[] = hasChildren
    ? heading.items.map((child) =>
        buildMarkdownSectionItem({
          heading: child,
          basePath,
          withContent,
          rbac,
        }),
      )
    : [];

  return {
    type: hasChildren ? 'group' : 'link',
    label: heading.name,
    link: slug,
    routeSlug: slug,
    previousRouteSlug: toPreviousRouteSlug(heading, basePath),
    items: hasChildren ? childItems : undefined,
    content: withContent ? buildSectionContent(heading) : null,
    ...rbacProp(rbac),
  };
}

function toPreviousRouteSlug(heading: MarkdownHeading, basePath: string): string | undefined {
  return heading.previousId && joinWithSeparator(basePath, heading.previousId).toLowerCase();
}

export function collectMarkdownSections(
  description: Node | Node[] | string | undefined,
  basePath: string,
  options: ParseMarkdownOptions,
): { sectionItems: ApiItem[]; sectionChildren: ContentNode[] } {
  const sectionItems: ApiItem[] = [];
  const sectionChildren: ContentNode[] = [];

  for (const heading of extractMarkdownSections(description, options, '')) {
    const { item, children } = buildSectionItemWithChildren(heading, basePath);
    sectionItems.push(item);
    sectionChildren.push(...children);
  }

  return { sectionItems, sectionChildren };
}

function buildSectionItemWithChildren(
  heading: MarkdownHeading,
  basePath: string,
): { item: ApiItem; children: ContentNode[] } {
  const slug = joinWithSeparator(basePath, heading.id);
  const hasNestedItems = heading.items.length > 0;

  const collectedChildren: ContentNode[] = heading.ast?.length
    ? [toMarkdocNode(heading.ast, normalizePath(heading.id))]
    : [];

  const nestedItems: ApiItem[] = [];
  for (const child of heading.items) {
    const { item: childItem, children: childMarkdoc } = buildSectionItemWithChildren(
      child,
      basePath,
    );
    nestedItems.push(childItem);
    collectedChildren.push({
      nodeType: nodeTypes.OVERVIEW_SECTION_WRAPPER,
      children: childMarkdoc,
      sectionId: normalizePath(child.id),
    });
  }

  const item: ApiItem = {
    type: hasNestedItems ? 'group' : 'link',
    label: heading.name,
    link: slug,
    routeSlug: slug,
    previousRouteSlug: toPreviousRouteSlug(heading, basePath),
    items: hasNestedItems ? nestedItems : undefined,
    content: null as unknown as ApiItem['content'],
  };

  return { item, children: collectedChildren };
}

const LINE_BREAKING_TAG_NAMES = new Set([
  'br',
  'hr',
  'p',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'pre',
  'blockquote',
  'tr',
  'th',
  'td',
  'div',
]);

const HTML_TAG =
  /<\/?(a|b|i|em|strong|code|pre|br|hr|p|span|div|small|sup|sub|img|ul|ol|li|dl|dt|dd|table|thead|tbody|tr|td|th|blockquote|h[1-6])(?:\s[^>]*)?\/?>/gi;

function stripMarkdown(text: string): string {
  if (!hasStrippedSyntax(text)) return text.replace(/\s+/g, ' ').trim();
  return text
    .replace(/```[^\n]*(?:\n([\s\S]*?))?```/g, '$1')
    .replace(HTML_TAG, (_tag, name: string) =>
      LINE_BREAKING_TAG_NAMES.has(name.toLowerCase()) ? ' ' : '',
    )
    .replace(/!?\[(?<!\[[^\]()]*?\[)([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/gm, '')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*>[ \t]?/gm, '')
    .replace(/^[ \t]*(?:[-*][ \t]*){3,}$/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(?=\S)(.*?\S)\*/g, '$1')
    .replace(/`+([^`]*)`+/g, '$1')
    .replace(/\\([\\`*_{}[\]()#+\-.!>])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export { collectMarkdownPlainText as extractFullText };

export function extractFirstParagraphText(
  ast: Node | Node[] | string,
  maxLength = 50,
): string | undefined {
  if (typeof ast === 'string') {
    const text = ast
      .split(/\n[ \t]*\n/)[0]
      .replace(/\s+/g, ' ')
      .trim();
    return text ? text.substring(0, maxLength) : undefined;
  }

  const topLevelNodes = Array.isArray(ast) ? ast : (ast.children ?? [ast]);
  const firstNode = topLevelNodes.find((node) => !isForAgentsOnly(node));

  if (!firstNode) return undefined;

  const text = collectTextContent(firstNode, { spaced: true });
  return text ? text.substring(0, maxLength) : undefined;
}

export function extractSummaryText(
  description: string | Node | Node[] | undefined | null,
  options?: ParseMarkdownOptions,
): string | undefined {
  if (!description) {
    return;
  }

  const ast = parseMarkdown(description, options);
  if (!ast) {
    return;
  }

  const text = extractFirstParagraphText(ast);
  return text ? (text.length === 50 ? text + '…' : text) : undefined;
}

function isMarkdocNode(value: unknown): value is Node {
  return !!value && typeof value === 'object' && '$$mdtype' in value;
}

function isMarkdocTag(value: unknown): value is Tag {
  return (value as { $$mdtype?: unknown } | null)?.$$mdtype === 'Tag';
}

/** One Markdoc node, or a non-empty list of them. */
export function isMarkdocAst(value: unknown): value is Node | Node[] {
  return Array.isArray(value)
    ? value.length > 0 && value.every(isMarkdocNode)
    : isMarkdocNode(value);
}

/** A tree transformed for rendering: a list of tags and text with at least one tag. */
export function isRenderableTree(value: unknown): value is RenderableTreeNode[] {
  return (
    Array.isArray(value) &&
    value.some(isMarkdocTag) &&
    value.every((item) => typeof item === 'string' || isMarkdocTag(item))
  );
}

function isRawHtmlCode(node: Node): boolean {
  return (
    node.type === 'tag' &&
    node.tag === 'html' &&
    (node.attributes.name === 'script' || node.attributes.name === 'style')
  );
}

function isLineBreakingHtml(node: Node): boolean {
  return (
    node.type === 'tag' && node.tag === 'html' && LINE_BREAKING_TAG_NAMES.has(node.attributes.name)
  );
}

export function collectTextContent(node: Node, { spaced = false } = {}): string {
  const parts: string[] = [];

  function walk(current: Node): void {
    if (isForAgentsOnly(current)) return;
    if (isRawHtmlCode(current)) return;
    const breaksLine = spaced && isLineBreakingHtml(current);
    if (spaced && (current.type === 'softbreak' || current.type === 'hardbreak' || breaksLine)) {
      parts.push(' ');
    }
    if (typeof current.attributes?.content === 'string') {
      parts.push(current.attributes.content);
    }

    for (const child of current.children ?? []) {
      walk(child);
    }
    if (spaced && ((current.inline === false && current.type !== 'text') || breaksLine)) {
      parts.push(' ');
    }
  }

  walk(node);
  return spaced ? parts.join('').replace(/\s+/g, ' ').trim() : parts.join('');
}

export function collectInnerText(nodes: RenderableTreeNode[], { spaced = false } = {}): string {
  const text = nodes
    .map((child) => {
      if (typeof child === 'string') return child;
      if (!isMarkdocTag(child)) return '';
      const inner = collectInnerText(child.children, { spaced });
      return spaced && LINE_BREAKING_TAG_NAMES.has(child.name) ? ` ${inner} ` : inner;
    })
    .join('');
  return spaced ? text.replace(/\s+/g, ' ').trim() : text;
}

export function collectMarkdownPlainText(ast: Node | Node[] | string): string {
  if (typeof ast === 'string') {
    return stripMarkdown(ast);
  }
  const roots = Array.isArray(ast) ? ast : [ast];
  return roots
    .map((node) => collectTextContent(node, { spaced: true }))
    .filter(Boolean)
    .join(' ');
}

function unescapeHTMLChars(str: string): string {
  return str
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(parseInt(code, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

export function sanitizeMarkdownSource(source: string, options?: MarkdownSanitizeOptions): string {
  const { sanitize } = options ?? {};

  if (sanitize) {
    return getDOMPurify().sanitize(source);
  }
  return source;
}

function buildSectionContent(heading: MarkdownHeading) {
  const children: ContentNode[] = [];

  if (heading.ast && heading.ast.length > 0) {
    children.push({
      nodeType: nodeTypes.MARKDOC,
      content: heading.ast,
    });
  }

  return {
    contentType: contentType.ITEM,
    itemVariant: itemVariant.MARKDOWN,
    meta: {
      name: heading.name,
    },
    children: [{ nodeType: nodeTypes.CONTAINER, children, panels: [] }],
  };
}

function toMarkdocNode(ast: Node[], sectionId: string): OverviewSectionWrapperNode {
  return {
    nodeType: nodeTypes.OVERVIEW_SECTION_WRAPPER,
    children: [{ nodeType: nodeTypes.MARKDOC, content: ast }],
    sectionId,
  };
}
