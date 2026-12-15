import { describe, expect, it } from 'vitest';

import { namedOpenApiExamples } from '../named-examples.js';

const doc = {
  components: {
    examples: { 'a/b': { value: 'nested name' }, plain: { value: 'plain' } },
    parameters: { p: { value: 'not an example' } },
  },
};

describe('namedOpenApiExamples', () => {
  it('lists the named examples of a map in order, resolved, and skips values that are not objects', () => {
    const named = namedOpenApiExamples(
      { first: { value: 1 }, skipped: 'text', second: { $ref: '#/components/examples/plain' } },
      doc,
    );

    expect(named.map(({ name, example }) => [name, example])).toEqual([
      ['first', { value: 1 }],
      ['second', { value: 'plain' }],
    ]);
    expect(namedOpenApiExamples(undefined, doc)).toEqual([]);
  });

  it('lists the entries of an examples map written as an array by index', () => {
    const named = namedOpenApiExamples(
      [{ value: 'first' }, { $ref: '#/components/examples/plain' }],
      doc,
    );

    expect(named.map(({ name, example }) => [name, example])).toEqual([
      ['0', { value: 'first' }],
      ['1', { value: 'plain' }],
    ]);
  });

  it('gives a reference to a component example the store id of that component', () => {
    const [named] = namedOpenApiExamples({ e: { $ref: '#/components/examples/a~1b' } }, doc);

    expect(named.componentId).toBe('components/examples/a/b');
    expect(named.example).toEqual({ value: 'nested name' });
  });

  it.each([
    ['an inline example', { value: 1 }],
    ['a reference to another section', { $ref: '#/components/parameters/p' }],
    ['a reference into a component example', { $ref: '#/components/examples/plain/value' }],
    ['a reference to another document', { $ref: 'other.yaml#/components/examples/plain' }],
  ])('gives no component id to %s', (_, raw) => {
    expect(namedOpenApiExamples({ e: raw }, doc)[0].componentId).toBeUndefined();
  });
});
