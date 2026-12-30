import { describe, it, expect } from 'vitest';

import type { Document, PropertyType } from '../../../types/schema.js';

import { schemaProcessor } from '../schemaProcessor.js';

const doc = { openapi: '3.1.0', info: { title: '', version: '1.0' }, paths: {} } as Document;
const first = { type: 'string', description: 'first', pattern: '_session_id=' };
const second = { type: 'string', description: 'second', pattern: '_tracking_id=' };
const firstRow = { pattern: '_session_id=', description: 'first' };
const secondRow = { pattern: '_tracking_id=', description: 'second' };

function requireProps(property: PropertyType): Record<string, PropertyType> {
  if (!property.properties) throw new Error('expected properties');
  return property.properties;
}

describe('schemaProcessor allOf with several patterns', () => {
  it('keeps every pattern with its own description', () => {
    const cookie = { allOf: [first, second] };
    const result = schemaProcessor({ type: 'object', properties: { cookie } }, doc);

    expect(requireProps(result).cookie.patterns).toEqual([firstRow, secondRow]);
    expect(requireProps(result).cookie.pattern).toBeUndefined();
  });

  it.each([
    ['schema', (allOf: object[]) => ({ allOf })],
    [
      'parameter, whose row wraps the schema in one more allOf',
      (allOf: object[]) => ({ allOf: [{}, { allOf }, {}] }),
    ],
  ])('keeps a general description from a part without a pattern in a %s', (_, wrap) => {
    const general = { type: 'string', description: 'General' };
    const result = schemaProcessor(wrap([general, first, second]), doc);

    expect(result.description).toBe('General');
    expect(result.patterns).toEqual([firstRow, secondRow]);
  });

  it.each([
    ['between', [first, { description: 'General' }, second]],
    ['after', [first, second, { description: 'General' }]],
  ])('keeps a general description that comes %s the patterns', (_, allOf) => {
    const result = schemaProcessor({ allOf }, doc);

    expect(result.description).toBe('General');
    expect(result.patterns).toEqual([firstRow, secondRow]);
  });

  it('keeps the general description when the merged patterns are combined again', () => {
    const third = { type: 'string', description: 'third', pattern: '_third=' };
    const described = { allOf: [first, { description: 'General' }, second] };
    const allOf = [described, third].map((c) => ({ type: 'object', properties: { c } }));
    const { c } = requireProps(schemaProcessor({ allOf }, doc));

    expect(c.description).toBe('General');
    expect(c.patterns).toHaveLength(3);
  });

  it('keeps the description next to allOf', () => {
    const general = { description: 'General' };
    const result = schemaProcessor({ description: 'own', allOf: [general, first, second] }, doc);

    expect(result.description).toBe('own');
    expect(result.patterns).toEqual([firstRow, secondRow]);
  });

  it.each(['3.0.3', '3.1.0'])('covers a property that two object parts define in %s', (openapi) => {
    const allOf = [first, second].map((c) => ({ type: 'object', properties: { c } }));
    const result = schemaProcessor({ allOf }, { ...doc, openapi });

    expect(requireProps(result).c.patterns).toEqual([firstRow, secondRow]);
  });

  it('covers a nested allOf', () => {
    const third = { type: 'string', description: 'third', pattern: '_third=' };
    const result = schemaProcessor({ allOf: [{ allOf: [first, second] }, third] }, doc);

    expect(result.patterns).toEqual([
      firstRow,
      secondRow,
      { pattern: '_third=', description: 'third' },
    ]);
  });

  it('lists a pattern that several parts inherit once', () => {
    const schemas = { Base: first };
    const base = { $ref: '#/components/schemas/Base' };
    const allOf = [{ allOf: [base] }, { allOf: [base, second] }];
    const result = schemaProcessor({ allOf }, { ...doc, components: { schemas } } as Document);

    expect(result.patterns).toEqual([firstRow, secondRow]);
  });

  it('lists a pattern that parts repeat once, with its first description', () => {
    const repeated = [{ pattern: first.pattern }, { ...first, description: 'other' }];
    const result = schemaProcessor({ allOf: [{ pattern: '_third=' }, ...repeated, first] }, doc);

    expect(result.patterns).toEqual([
      { pattern: '_third=', description: undefined },
      { pattern: '_session_id=', description: 'other' },
    ]);
  });

  it('does not touch an example that contains an allOf key', () => {
    const example = { allOf: [first, second] };
    const result = schemaProcessor({ type: 'object', example }, doc);

    expect(result.example).toEqual(example);
  });

  it('combines patterns when none has a description', () => {
    const allOf = [{ pattern: 'a' }, { pattern: 'b' }];
    const result = schemaProcessor({ description: 'own', allOf }, doc);

    expect(result.pattern).toBe('(?=a)(?=b)');
    expect(result.patterns).toBeUndefined();
  });

  it('keeps the first description when only one part has a pattern', () => {
    const result = schemaProcessor({ allOf: [first, { description: 'second' }] }, doc);

    expect(result).toMatchObject({ description: 'first', pattern: '_session_id=' });
    expect(result.patterns).toBeUndefined();
  });
});
