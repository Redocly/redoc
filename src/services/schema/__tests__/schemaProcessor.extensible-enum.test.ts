import { describe, expect, it } from 'vitest';

import type { Document, SchemaNode, SwitcherType } from '../../../types/schema.js';

import { schemaProcessor } from '../schemaProcessor.js';

const emptyDoc = { openapi: '3.1.0' } as unknown as Document;

const build = (schema: SchemaNode) => schemaProcessor(schema, emptyDoc);

describe('schemaProcessor x-extensible-enum', () => {
  it('lists the values as an extensible enum', () => {
    const result = build({ type: 'string', 'x-extensible-enum': ['parcel', 'letter'] });

    expect(result.enum).toEqual(['parcel', 'letter']);
    expect(result.isExtensibleEnum).toBe(true);
  });

  it('lets `enum` win', () => {
    const result = build({ type: 'string', enum: ['a'], 'x-extensible-enum': ['b'] });

    expect(result.enum).toEqual(['a']);
    expect(result.isExtensibleEnum).toBeUndefined();
  });

  it.each([
    ['not a list', 'parcel'],
    ['empty', []],
    ['a list of objects', [{ value: 'parcel' }]],
  ])('leaves a value that is %s as a plain extension', (_case, value) => {
    const result = build({ type: 'string', 'x-extensible-enum': value });

    expect(result.enum).toBeUndefined();
    expect(result.extensions).toHaveProperty(['x-extensible-enum']);
  });

  it('promotes the values of primitive array items onto the array', () => {
    const result = build({ type: 'array', items: { type: 'string', 'x-extensible-enum': ['a'] } });

    expect(result.enum).toEqual(['a']);
    expect(result.isExtensibleEnum).toBe(true);
  });

  it('marks the values of a oneOf option', () => {
    const result = build({
      oneOf: [{ type: 'string', 'x-extensible-enum': ['a'] }, { type: 'number' }],
    });
    const [first, second] = Object.values((result.switcher as SwitcherType).options);

    expect(first).toMatchObject({ enum: ['a'], isExtensibleEnum: true });
    expect(second.isExtensibleEnum).toBeUndefined();
  });
});
