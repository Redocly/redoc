import type { ApiSpecType } from '../types/common.js';
import type { ApiItemContent, ContentNode } from '../types/content.js';
import type { ApiItem } from '../types/store.js';

import { itemVariant, nodeTypes, panelKind } from '../types/common.js';
import { normalizePath, toRelativePath } from '../utils/url.js';

// A fixed locale gives the server and the browser the same order.
const labelCollator = new Intl.Collator('en');

const GRAPHQL_OPERATIONS: ReadonlySet<string | undefined> = new Set([
  itemVariant.QUERY,
  itemVariant.MUTATION,
  itemVariant.SUBSCRIPTION,
]);

/**
 * Sorts the operations and AsyncAPI channels in `items` by label, in place and at each level, and
 * puts the rows of the group pages in the same order. Only neighbors of one kind change places, so
 * webhooks, deprecated OpenAPI operations and all other items stay where they are. No link changes.
 */
export function sortOperations(items: ApiItem[], specType: ApiSpecType, basePath: string): void {
  let start = 0;
  while (start < items.length) {
    const kind = operationKind(items[start], specType);
    let end = start + 1;
    while (kind && end < items.length && operationKind(items[end], specType) === kind) end++;
    if (end - start > 1) items.splice(start, end - start, ...sortRun(items.slice(start, end)));
    start = end;
  }

  for (const item of items) {
    const children = (item.items ?? []) as ApiItem[];
    if (children.length === 0) continue;
    sortOperations(children, specType, basePath);
    if (item.content) sortGroupRows(item.content, children, basePath);
  }
}

/** Items of one kind are sorted together; `undefined` for an item that keeps its place. */
function operationKind(item: ApiItem, specType: ApiSpecType): string | undefined {
  switch (specType) {
    case 'openapi':
      return item.type === 'link' && 'isWebhook' in item
        ? `${item.isWebhook}:${item.deprecated}`
        : undefined;
    case 'asyncapi':
      return item.type === 'group' && item.httpVerb ? 'channel' : item.httpVerb;
    case 'graphql': {
      const variant = item.content?.itemVariant ?? item.itemVariant;
      return GRAPHQL_OPERATIONS.has(variant) ? variant : undefined;
    }
    case 'grpc':
      return 'httpPath' in item ? 'method' : undefined;
    default:
      return undefined;
  }
}

function sortRun(run: ApiItem[]): ApiItem[] {
  const sorted = [...run].sort((a, b) => labelCollator.compare(a.label ?? '', b.label ?? ''));

  // The heading and the dividers of AsyncAPI operations belong to the place, not to the operation.
  moveRunHeading(run[0], sorted[0]);
  const dividers = run.map(({ content }) => content?.showDivider);
  sorted.forEach(({ content }, index) => {
    if (content && dividers[index] !== undefined) content.showDivider = dividers[index];
  });

  return sorted;
}

function moveRunHeading(from: ApiItem, to: ApiItem): void {
  if (from === to || from.content?.itemVariant !== itemVariant.CHANNEL_OPERATION) return;
  const source = containerChildren(from);
  const target = containerChildren(to);
  const [heading] = source ?? [];
  if (!source || !target || heading?.nodeType !== nodeTypes.HEADER || heading.level !== 4) return;
  source.shift();
  target.unshift(heading);
}

function containerChildren({ content }: ApiItem): ContentNode[] | undefined {
  const container = content?.children[0];
  return container?.nodeType === nodeTypes.CONTAINER ? container.children : undefined;
}

function sortGroupRows(content: ApiItemContent, children: ApiItem[], basePath: string): void {
  const places = new Map(
    children.map(({ link }, index) => [normalizePath(toRelativePath(link ?? '', basePath)), index]),
  );
  const placeOf = (link: string): number => places.get(link) ?? children.length;

  for (const node of content.children) {
    if (node.nodeType !== nodeTypes.CONTAINER) continue;
    for (const panel of node.panels ?? []) {
      for (const child of panel.children) {
        if (!('kind' in child) || child.kind !== panelKind.GROUP_ITEMS) continue;
        child.items.sort((a, b) => placeOf(a.link) - placeOf(b.link));
      }
    }
  }
}
