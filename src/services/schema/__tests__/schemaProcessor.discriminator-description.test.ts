import { describe, it, expect } from 'vitest';

import type { Document, SchemaNode } from '../../../types/schema.js';

import { schemaProcessor } from '../schemaProcessor.js';

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });

const typeField = (description?: string) => ({
  type: 'object',
  properties: { type: { type: 'string', ...(description && { description }) } },
});

const base = (discriminator: Record<string, unknown> = {}) => ({
  ...typeField('Type of the caveat'),
  discriminator: { propertyName: 'type', ...discriminator },
});

const mapped = (...names: string[]) =>
  base({ mapping: Object.fromEntries(names.map((name) => [name, ref(name).$ref])) });

function makeDocument(schemas: Record<string, unknown>): Document {
  return {
    openapi: '3.1.0',
    info: { title: '', version: '1.0' },
    paths: {},
    components: { schemas },
  } as Document;
}

function typeDescriptions(
  schemas: Record<string, unknown>,
  root: SchemaNode = ref('Caveat'),
  rootJsonPointer?: string,
): Record<string, unknown> {
  const { switcher } = schemaProcessor(root, makeDocument(schemas), { rootJsonPointer });
  return Object.fromEntries(
    Object.entries(switcher?.options ?? {}).map(([name, option]) => [
      name,
      option.properties?.type.description,
    ]),
  );
}

const Time = { allOf: [ref('Caveat'), typeField('Time caveat')] };
const Ip = { allOf: [ref('Caveat'), typeField('IP caveat')] };

describe('discriminator property description of an option', () => {
  it('comes from the subtype with an explicit mapping', () => {
    expect(typeDescriptions({ Caveat: mapped('Time', 'Ip'), Time, Ip })).toEqual({
      Time: 'Time caveat',
      Ip: 'IP caveat',
    });
  });

  it('comes from the subtype for allOf children without a mapping', () => {
    const schemas = { Caveat: base(), Time, Ip };
    expect(typeDescriptions(schemas, ref('Caveat'), ref('Caveat').$ref)).toEqual({
      Time: 'Time caveat',
      Ip: 'IP caveat',
    });
  });

  it('comes from the subtype on the page of a sibling subtype', () => {
    const schemas = { Caveat: mapped('Time', 'Ip'), Time, Ip };
    expect(typeDescriptions(schemas, Time, ref('Time').$ref)).toEqual({
      Time: 'Time caveat',
      Ip: 'IP caveat',
    });
  });

  it.each(['oneOf', 'anyOf'])('comes from the subtype in a %s with a discriminator', (keyword) => {
    const root = { [keyword]: [ref('Time'), ref('Ip')], discriminator: { propertyName: 'type' } };
    expect(typeDescriptions({ Caveat: typeField('Type of the caveat'), Time, Ip }, root)).toEqual({
      Time: 'Time caveat',
      Ip: 'IP caveat',
    });
  });

  it('comes from the default mapping schema', () => {
    const Caveat = base({ defaultMapping: ref('Time').$ref });
    expect(typeDescriptions({ Caveat, Time })).toEqual({ 'Default mapping': 'Time caveat' });
  });

  it('stays the one of the base when the subtype has none', () => {
    const Plain = { allOf: [ref('Caveat'), typeField()] };
    const Bare = { allOf: [ref('Caveat')] };
    expect(typeDescriptions({ Caveat: mapped('Plain', 'Bare'), Plain, Bare })).toEqual({
      Plain: 'Type of the caveat',
      Bare: 'Type of the caveat',
    });
  });

  it('comes from the nearest schema of a multi-level allOf', () => {
    const schemas = {
      Caveat: mapped('Inherits', 'Redefines'),
      Time,
      Inherits: { allOf: [ref('Time'), typeField()] },
      Redefines: { allOf: [ref('Time'), typeField('Nearest caveat')] },
    };
    expect(typeDescriptions(schemas)).toEqual({
      Inherits: 'Time caveat',
      Redefines: 'Nearest caveat',
    });
  });

  it('comes from properties declared beside allOf', () => {
    const Beside = { allOf: [ref('Caveat')], ...typeField('Beside caveat') };
    expect(typeDescriptions({ Caveat: mapped('Beside'), Beside })).toEqual({
      Beside: 'Beside caveat',
    });
  });

  it('comes from a referenced part or a referenced property of the subtype', () => {
    const schemas = {
      Caveat: mapped('ByPart', 'ByProperty'),
      Fields: typeField('Part caveat'),
      Kind: { type: 'string', description: 'Property caveat' },
      ByPart: { allOf: [ref('Caveat'), ref('Fields')] },
      ByProperty: { allOf: [ref('Caveat'), { properties: { type: ref('Kind') } }] },
    };
    expect(typeDescriptions(schemas)).toEqual({
      ByPart: 'Part caveat',
      ByProperty: 'Property caveat',
    });
  });

  it('prefers a referenced part over the base text another part inherits', () => {
    const schemas = {
      Caveat: mapped('Indirect'),
      Middle: { allOf: [ref('Caveat')] },
      Fields: typeField('Part caveat'),
      Indirect: { allOf: [ref('Middle'), ref('Fields')] },
    };
    expect(typeDescriptions(schemas)).toEqual({ Indirect: 'Part caveat' });
  });

  it('prefers an own description over the one of a referenced property', () => {
    const kind = { type: ref('Kind') };
    const schemas = {
      Kind: { type: 'string', description: 'Type of the caveat' },
      Caveat: { ...mapped('SameProperty', 'LaterPart', 'Shared'), properties: kind },
      SameProperty: {
        allOf: [
          ref('Caveat'),
          { properties: { type: { allOf: [ref('Kind'), { description: 'Same property' }] } } },
        ],
      },
      LaterPart: { allOf: [ref('Caveat'), { properties: kind }, typeField('Later part')] },
      Shared: { allOf: [ref('Caveat'), { properties: kind }] },
    };
    expect(typeDescriptions(schemas)).toEqual({
      SameProperty: 'Same property',
      LaterPart: 'Later part',
      Shared: 'Type of the caveat',
    });
  });

  it('follows a referenced property through further references', () => {
    const schemas = {
      Caveat: mapped('ByAlias', 'ByPart'),
      Kind: { type: 'string', description: 'Property caveat' },
      Alias: ref('Kind'),
      Composed: { allOf: [{ type: 'string' }, ref('Kind')] },
      ByAlias: { allOf: [ref('Caveat'), { properties: { type: ref('Alias') } }] },
      ByPart: { allOf: [ref('Caveat'), { properties: { type: ref('Composed') } }] },
    };
    expect(typeDescriptions(schemas)).toEqual({
      ByAlias: 'Property caveat',
      ByPart: 'Property caveat',
    });
  });

  it('reads each schema of a diamond inheritance once', () => {
    let reads = 0;
    const counted = (allOf: unknown[]) => ({
      get allOf() {
        reads++;
        return allOf;
      },
    });
    const schemas: Record<string, unknown> = {
      Caveat: mapped('Leaf'),
      Leaf: { allOf: [ref('Left0'), ref('Right0')] },
    };
    for (let i = 0; i < 14; i++) {
      const next = i < 13 ? [ref(`Left${i + 1}`), ref(`Right${i + 1}`)] : [ref('Caveat')];
      schemas[`Left${i}`] = counted(next);
      schemas[`Right${i}`] = counted(next);
    }

    expect(typeDescriptions(schemas)).toEqual({ Leaf: 'Type of the caveat' });
    expect(reads).toBeLessThan(1000);
  });

  it('ends on subtypes that extend each other', () => {
    const schemas = {
      Caveat: mapped('A', 'B'),
      A: { allOf: [ref('B'), typeField()] },
      B: { allOf: [ref('A'), ref('Caveat')] },
    };
    expect(typeDescriptions(schemas)).toEqual({
      A: 'Type of the caveat',
      B: 'Type of the caveat',
    });
  });

  it('comes from the subtype when fields of the base and the subtype refer back to the base', () => {
    const child = { properties: { child: ref('Caveat') } };
    const schemas = {
      Caveat: {
        ...base(),
        properties: { ...typeField('Type of the caveat').properties, parent: ref('Caveat') },
      },
      Time: { allOf: [ref('Caveat'), typeField('Time caveat'), child] },
      Ip: { allOf: [ref('Caveat'), typeField(), child] },
    };
    const result = schemaProcessor(ref('Caveat'), makeDocument(schemas), {
      rootJsonPointer: ref('Caveat').$ref,
    });
    const { Time: time, Ip: ip } = result.switcher?.options ?? {};

    expect(time.properties?.type.description).toBe('Time caveat');
    expect(ip.properties?.type.description).toBe('Type of the caveat');
    expect(time.properties?.child.isCircular).toBe(true);
  });

  it('ignores an allOf part with a malformed $ref', () => {
    const Broken = { allOf: [ref('Caveat'), { $ref: 1 }, typeField('Broken caveat')] };
    expect(typeDescriptions({ Caveat: mapped('Broken'), Broken })).toEqual({
      Broken: 'Broken caveat',
    });
  });

  it('changes no other field and no schema of the document', () => {
    const named = (name: string, type: string) => ({
      type: 'object',
      properties: {
        type: { type: 'string', description: type },
        name: { type: 'string', description: name },
      },
    });
    const schemas = {
      Caveat: { ...mapped('Time'), ...named('Base name', 'Type of the caveat') },
      Time: { allOf: [ref('Caveat'), named('Time name', 'Time caveat')] },
    };
    const before = structuredClone(schemas);
    const result = schemaProcessor(ref('Caveat'), makeDocument(schemas));
    const option = result.switcher?.options.Time;

    expect(option?.properties?.type.description).toBe('Time caveat');
    expect(option?.properties?.name.description).toBe('Base name');
    expect(result.properties?.type.description).toBe('Type of the caveat');
    expect(schemas).toEqual(before);
  });
});
