import { describe, expect, it } from 'vitest';

import { getOperationSlug, getUniqueOperationSlugs } from '../operation-slug.js';

type Operation = Parameters<typeof getOperationSlug>[0];

type SampleOperation = Pick<Operation, 'operationId' | 'pathName' | 'httpVerb'>;

function makeOperation(overrides: Partial<Operation>): Operation {
  return {
    pointer: '/paths/~1pets/get',
    pathName: '/pets',
    httpVerb: 'get',
    tags: ['Pets'],
    ...overrides,
  };
}

function toPointer(pathName: string, httpVerb: string): string {
  return `/paths/${pathName.replaceAll('~', '~0').replaceAll('/', '~1')}/${httpVerb}`;
}

describe('getOperationSlug', () => {
  it.each<[string, Partial<Operation>, string, string]>([
    [
      'an operationId outside ASCII',
      { operationId: 'listCafés', pathName: '/cafés', pointer: '/paths/~1cafés/get' },
      '/cafes',
      '/cafes/listcafés',
    ],
    [
      'an untagged operation without an operationId',
      { tags: [''], pathName: '/ping', httpVerb: 'head', pointer: '/paths/~1ping/head' },
      '/',
      '/paths/~1ping/head',
    ],
    [
      'a path with `~`, a dot and a character outside ASCII',
      { pathName: '/files/~user/naïve.json', pointer: '/paths/~1files~1~0user~1naïve.json/get' },
      '/files',
      '/files/paths/~1files~1~0user~1naïve.json/get',
    ],
    [
      'a `QUERY` method',
      { pathName: '/search', httpVerb: 'QUERY', pointer: '/paths/~1search/QUERY' },
      '/search',
      '/search/paths/~1search/query',
    ],
    [
      'an `x-query` method',
      { pathName: '/search', httpVerb: 'x-query', pointer: '/paths/~1search/x-query' },
      '/search',
      '/search/paths/~1search/x-query',
    ],
    [
      'a webhook without an operationId',
      { tags: ['webhooks'], pathName: 'newPet', httpVerb: 'post', pointer: '/paths/newPet/post' },
      '/webhooks',
      '/webhooks/paths/newpet/post',
    ],
    [
      'a webhook with an operationId',
      {
        operationId: 'onNewPet',
        tags: ['webhooks'],
        pathName: 'newPet',
        httpVerb: 'post',
        pointer: '/paths/newPet/post',
      },
      '/webhooks',
      '/webhooks/onnewpet',
    ],
    [
      'an operation below a child tag',
      { operationId: 'getOrder', pathName: '/orders/{id}', pointer: '/paths/~1orders~1{id}/get' },
      '/store/orders',
      '/store/orders/getorder',
    ],
  ])('slugs %s', (_name, overrides, basePath, slug) => {
    expect(getOperationSlug(makeOperation(overrides), basePath)).toBe(slug);
  });
});

describe('getUniqueOperationSlugs', () => {
  it.each<[string, SampleOperation[], string[]]>([
    [
      'ids that differ only in case',
      [
        { operationId: 'getItems', pathName: '/items', httpVerb: 'get' },
        { operationId: 'GetItems', pathName: '/items/all', httpVerb: 'get' },
      ],
      ['/items/getitems', '/items/getitems-1'],
    ],
    [
      'an id whose slug is the suffix another operation would get',
      [
        { operationId: 'getItems', pathName: '/items', httpVerb: 'get' },
        { operationId: 'GetItems', pathName: '/items/all', httpVerb: 'get' },
        { operationId: 'getItems-1', pathName: '/items/one', httpVerb: 'get' },
      ],
      ['/items/getitems', '/items/getitems-2', '/items/getitems-1'],
    ],
    [
      'an id two operations repeat',
      [
        { operationId: 'getItems', pathName: '/items', httpVerb: 'get' },
        { operationId: 'getItems', pathName: '/items', httpVerb: 'post' },
        { operationId: 'GETITEMS', pathName: '/items/all', httpVerb: 'get' },
      ],
      ['/items/getitems', '/items/getitems', '/items/getitems-1'],
    ],
    [
      'operations without ids, whose pointers differ only in case',
      [
        { pathName: '/Items', httpVerb: 'get' },
        { pathName: '/items', httpVerb: 'get' },
        { pathName: '/items', httpVerb: 'post' },
      ],
      ['/items/paths/~1items/get', '/items/paths/~1items/get-1', '/items/paths/~1items/post'],
    ],
    [
      'ids outside ASCII and ids with `#`',
      [
        { operationId: 'listCafés', pathName: '/cafés', httpVerb: 'get' },
        { operationId: 'ListCafés', pathName: '/cafés/all', httpVerb: 'get' },
        { operationId: 'a#b', pathName: '/a', httpVerb: 'get' },
        { operationId: 'A_b', pathName: '/b', httpVerb: 'get' },
      ],
      ['/items/listcafés', '/items/listcafés-1', '/items/a_b', '/items/a_b-1'],
    ],
  ])('slugs %s', (_name, samples, expected) => {
    const operations = samples.map((sample) =>
      makeOperation({
        ...sample,
        tags: ['Items'],
        pointer: toPointer(sample.pathName, sample.httpVerb),
      }),
    );
    const slugs = getUniqueOperationSlugs(operations, '/items');

    expect(operations.map((operation) => slugs.get(operation))).toEqual(expected);
  });
});
