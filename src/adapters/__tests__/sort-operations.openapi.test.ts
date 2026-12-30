import { describe, it, expect } from 'vitest';

import type { ApiItem } from '../../types/store.js';

import { buildItems } from '../build.js';
import { markdocParser } from '../../components/markdoc/markdocParser.js';

const responses = { '200': { description: 'ok' } };

const document = {
  openapi: '3.1.0',
  info: { title: 'T', version: '1' },
  tags: [{ name: 'pet' }],
  paths: {
    '/pets': {
      get: { tags: ['pet'], summary: 'List all pets', operationId: 'getItems', responses },
      post: { tags: ['pet'], summary: 'add a new pet', operationId: 'GetItems', responses },
      delete: { tags: ['pet'], summary: 'Purge', deprecated: true, responses },
    },
    '/store': {
      get: { tags: ['pet'], summary: 'Get store inventory', responses },
      delete: { tags: ['pet'], summary: 'Archive', deprecated: true, responses },
    },
    '/zebra': { get: { summary: 'Zebra', responses } },
    '/ant': { get: { operationId: 'ant', responses } },
  },
  webhooks: {
    sold: { post: { tags: ['pet'], summary: 'Sold', responses } },
    adopted: { post: { tags: ['pet'], summary: 'Adopted', responses } },
    returned: { post: { tags: ['pet'], summary: 'Returned', deprecated: true, responses } },
    lost: { post: { tags: ['pet'], summary: 'Lost', deprecated: true, responses } },
  },
};

async function build(sortOperationsAlphabetically?: boolean): Promise<ApiItem[]> {
  const { items } = await buildItems({
    type: 'openapi',
    document,
    basePath: '/api',
    options: { specType: 'openapi', metadata: {}, sortOperationsAlphabetically },
    markdownParser: markdocParser,
  });
  return items;
}

const petGroup = (items: ApiItem[]) =>
  items.find((item) => item.type === 'group' && item.label === 'pet');

const petItems = (items: ApiItem[]) => (petGroup(items)?.items ?? []) as ApiItem[];

const labels = (items: ApiItem[]) => items.map((item) => item.label);

const linksByLabel = (items: ApiItem[]) =>
  Object.fromEntries(petItems(items).map((item) => [item.label, item.link]));

const tagPageLinksBySummary = (items: ApiItem[]) => {
  const links: Record<string, string> = {};
  JSON.stringify(petGroup(items)?.content, (_key, value) => {
    if (value?.summary && value.link) links[value.summary] = value.link;
    return value;
  });
  return links;
};

describe('sortOperationsAlphabetically', () => {
  it('keeps the order of the description by default', async () => {
    expect(labels(petItems(await build()))).toEqual([
      'List all pets',
      'add a new pet',
      'Get store inventory',
      'Purge',
      'Archive',
      'Webhooks',
      'Sold',
      'Adopted',
      'Returned',
      'Lost',
    ]);
  });

  it('sorts a tag by label, with deprecated operations and webhooks still last', async () => {
    expect(labels(petItems(await build(true)))).toEqual([
      'add a new pet',
      'Get store inventory',
      'List all pets',
      'Archive',
      'Purge',
      'Webhooks',
      'Adopted',
      'Sold',
      'Lost',
      'Returned',
    ]);
  });

  it('sorts untagged operations', async () => {
    const untagged = (await build(true)).filter(
      (item) => item.label === 'Zebra' || item.label === 'ant',
    );
    expect(labels(untagged)).toEqual(['ant', 'Zebra']);
  });

  it('lists the operations of the tag page in the order of the menu', async () => {
    const content = JSON.stringify(petGroup(await build(true))?.content);
    const positions = [
      'add a new pet',
      'Get store inventory',
      'List all pets',
      'Archive',
      'Purge',
      'Adopted',
      'Sold',
      'Lost',
      'Returned',
    ].map((summary) => content.indexOf(`"summary":"${summary}"`));

    expect(positions).not.toContain(-1);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it('changes no operation URL, also when two ids give the same slug', async () => {
    const sorted = await build(true);
    const unsorted = await build();

    expect(linksByLabel(sorted)).toEqual(linksByLabel(unsorted));
    expect(tagPageLinksBySummary(sorted)).toEqual(tagPageLinksBySummary(unsorted));
    expect(Object.keys(tagPageLinksBySummary(sorted))).toHaveLength(9);
  });
});
