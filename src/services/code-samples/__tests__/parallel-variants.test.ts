import { describe, it, expect } from 'vitest';
import { sample } from 'openapi-sampler';

import type { SchemaEntry } from '../../../types/store.js';

import { applyActiveVariantsToStore, findSchemaVariantLeaves } from '../discriminator.js';
import { toSamplerSpec } from '../sampler-spec.js';

const object = (...names: string[]) => ({
  type: 'object',
  properties: Object.fromEntries(names.map((name) => [name, { type: 'string' }])),
});
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const twoGroups = {
  allOf: [
    object('id'),
    { oneOf: [ref('Woman'), ref('Man')] },
    { oneOf: [ref('Young'), ref('Old')] },
  ],
};

function storeOf(person: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const schemas: Record<string, unknown> = {
    Woman: object('haircolor'),
    Man: object('weight'),
    Young: object('schoolName'),
    Old: object('employerName'),
    Local: object('city'),
    Remote: object('timezone'),
    Person: person,
    ...extra,
  };
  return Object.fromEntries(
    Object.entries(schemas).map(([name, data]) => [
      `components/schemas/${name}`,
      { kind: 'json-schema', data } as SchemaEntry,
    ]),
  );
}

function samplerSpec(
  schemaStore: Record<string, SchemaEntry>,
  activeOneOf: Record<string, number>,
  activeDiscriminator: Record<string, number> = {},
  openapiVersion = '3.0.0',
) {
  return toSamplerSpec(
    applyActiveVariantsToStore({ schemaStore, activeDiscriminator, activeOneOf, openapiVersion }),
    openapiVersion,
  );
}

function sampledFields(
  store: Record<string, SchemaEntry>,
  activeOneOf: Record<string, number>,
  schema: Record<string, unknown> = ref('Person'),
) {
  return sample(schema, {}, samplerSpec(store, activeOneOf)) as Record<string, unknown>;
}

describe('samples of a schema with several variant groups in one allOf', () => {
  it.each([
    ['Woman + Young', {}, ['id', 'haircolor', 'schoolName']],
    ['Woman + Old', { '&oneof=0/One of:': 1 }, ['id', 'haircolor', 'employerName']],
    ['Man + Young', { 'One of:': 1 }, ['id', 'weight', 'schoolName']],
    ['Man + Old', { 'One of:': 1, '&oneof=1/One of:': 1 }, ['id', 'weight', 'employerName']],
  ])('samples %s', (_name, activeOneOf, fields) => {
    expect(Object.keys(sampledFields(storeOf(twoGroups), activeOneOf))).toEqual(fields);
  });

  it('ignores the choice made under an option that is no longer selected', () => {
    const result = sampledFields(storeOf(twoGroups), { 'One of:': 1, '&oneof=0/One of:': 1 });
    expect(Object.keys(result)).toEqual(['id', 'weight', 'schoolName']);
  });

  it('follows both rows of a property', () => {
    const store = storeOf(twoGroups, {
      Order: { type: 'object', properties: { owner: ref('Person') } },
    });
    const { owner } = sampledFields(
      store,
      { 'owner/One of:': 1, 'owner&oneof=1/One of:': 1 },
      ref('Order'),
    );
    expect(Object.keys(owner as object)).toEqual(['id', 'weight', 'employerName']);
  });

  it('follows every row of three groups', () => {
    const store = storeOf({
      allOf: [...twoGroups.allOf, { oneOf: [ref('Local'), ref('Remote')] }],
    });
    const result = sampledFields(store, {
      '&oneof=0/One of:': 1,
      '&oneof=0&oneof=1/One of:': 1,
    });
    expect(Object.keys(result)).toEqual(['id', 'haircolor', 'employerName', 'timezone']);
  });

  it('follows both rows when the allOf parts bring the groups through a $ref', () => {
    const store = storeOf(
      { allOf: [ref('Gender'), ref('Age')] },
      {
        Gender: { ...object('id'), oneOf: [ref('Woman'), ref('Man')] },
        Age: { oneOf: [ref('Young'), ref('Old')] },
      },
    );
    const result = sampledFields(store, { '&oneof=0/One of:': 1 });
    expect(Object.keys(result).sort()).toEqual(['employerName', 'haircolor', 'id']);
  });

  it('follows both rows of a schema with anyOf and oneOf, anyOf first', () => {
    const store = storeOf({
      ...object('id'),
      oneOf: [ref('Woman'), ref('Man')],
      anyOf: [ref('Young'), ref('Old')],
    });
    const result = sampledFields(store, { 'Any of:': 1, '&oneof=1/One of:': 1 });
    expect(Object.keys(result).sort()).toEqual(['employerName', 'id', 'weight']);
  });

  it('keeps the groups of the selected option before the next group', () => {
    const store = storeOf(
      { allOf: [{ oneOf: [ref('Woman'), ref('Split')] }, { oneOf: [ref('Young'), ref('Old')] }] },
      { Split: { ...object('split'), oneOf: [ref('Local'), ref('Remote')] } },
    );
    const result = sampledFields(store, {
      'One of:': 1,
      '&oneof=1/One of:': 1,
      '&oneof=1&oneof=1/One of:': 0,
    });
    expect(Object.keys(result).sort()).toEqual(['schoolName', 'split', 'timezone']);
  });

  it('samples an option that refers back to the schema', () => {
    const store = storeOf({
      allOf: [object('id'), { oneOf: [ref('Person'), ref('Man')] }, { oneOf: [ref('Young')] }],
    });
    expect(Object.keys(sampledFields(store, { 'One of:': 1 }))).toEqual([
      'id',
      'weight',
      'schoolName',
    ]);
    expect(Object.keys(sampledFields(store, {}))).toEqual(expect.arrayContaining(['id']));
  });

  it('keeps the example declared next to the groups', () => {
    const store = storeOf({ ...twoGroups, example: { id: 'p1' } });
    expect(sampledFields(store, { 'One of:': 1 })).toEqual({ id: 'p1' });
  });

  it('follows a discriminator row and the row nested in its option', () => {
    const kind = (value: string, field: string) => ({
      type: 'object',
      properties: { kind: { type: 'string', enum: [value] }, [field]: { type: 'string' } },
    });
    const store = storeOf(
      {
        allOf: [
          { oneOf: [ref('Woman'), ref('Man')] },
          {
            oneOf: [ref('Student'), ref('Employee')],
            discriminator: {
              propertyName: 'kind',
              mapping: {
                student: '#/components/schemas/Student',
                employee: '#/components/schemas/Employee',
              },
            },
          },
        ],
      },
      { Student: kind('student', 'schoolName'), Employee: kind('employee', 'employerName') },
    );
    const spec = samplerSpec(store, { '&d=1/One of:': 1 }, { kind: 1 });
    expect(sample(ref('Person'), {}, spec)).toEqual({
      weight: 'string',
      kind: 'employee',
      employerName: 'string',
    });
  });

  it('offers no single-row picker, because one picker cannot name both choices', () => {
    const leaves = findSchemaVariantLeaves('components/schemas/Person', storeOf(twoGroups), {
      includeNested: true,
    });
    expect(leaves).toBeUndefined();
  });

  it('offers no single-row picker for a property with several groups', () => {
    const store = storeOf(twoGroups, {
      Order: { type: 'object', properties: { owner: ref('Person') } },
    });
    const leaves = findSchemaVariantLeaves('components/schemas/Order', store, {
      includeNested: true,
    });
    expect(leaves).toBeUndefined();
  });

  it('keeps the picker of a property whose one discriminator is declared in an allOf part', () => {
    const host = {
      ...object('kind'),
      discriminator: {
        propertyName: 'kind',
        mapping: {
          woman: '#/components/schemas/Woman',
          man: '#/components/schemas/Man',
        },
      },
    };
    const store = storeOf(
      { allOf: [host] },
      { Order: { type: 'object', properties: { owner: ref('Person') } } },
    );
    const leaves = findSchemaVariantLeaves('components/schemas/Order', store, {
      includeNested: true,
    });
    expect(leaves?.map(({ label }) => label)).toEqual(['woman', 'man']);
  });

  it('counts a group that two allOf parts inherit from one base once', () => {
    const store = storeOf(
      { allOf: [ref('Employed'), ref('Located')] },
      {
        Base: { ...object('id'), oneOf: [ref('Woman'), ref('Man')] },
        Employed: { allOf: [ref('Base'), object('job')] },
        Located: { allOf: [ref('Base'), object('address')] },
      },
    );
    expect(Object.keys(sampledFields(store, { 'One of:': 1 })).sort()).toEqual([
      'address',
      'id',
      'job',
      'weight',
    ]);
    const leaves = findSchemaVariantLeaves('components/schemas/Person', store, {
      includeNested: true,
    });
    expect(leaves?.map(({ label }) => label)).toEqual(['Woman', 'Man']);
  });

  it('follows a group again when a picked option inherits it once more', () => {
    const store = storeOf(
      {
        allOf: [
          ref('Animal'),
          { oneOf: [ref('Cat'), ref('Dog')] },
          { oneOf: [ref('Toy'), ref('Ball')] },
        ],
      },
      {
        Animal: { ...object('id'), oneOf: [ref('Home'), ref('Farm')] },
        Home: object('street'),
        Farm: object('acres'),
        Cat: { allOf: [ref('Animal'), object('size')] },
        Dog: object('packSize'),
        Toy: object('squeak'),
        Ball: object('bounce'),
      },
    );

    const fields = Object.keys(sampledFields(store, { '&oneof=0&oneof=0/One of:': 1 }));

    expect(fields.sort()).toEqual(['acres', 'id', 'size', 'squeak', 'street']);
  });

  it('reads each schema of a deep shared inheritance a limited number of times', () => {
    let reads = 0;
    const parents = (...names: string[]) => ({
      get allOf() {
        reads++;
        return names.map(ref);
      },
    });
    const levels = 14;
    const extra: Record<string, unknown> = {};
    for (let i = 0; i < levels; i++) {
      const next = i < levels - 1 ? [`Left${i + 1}`, `Right${i + 1}`] : ['Local'];
      extra[`Left${i}`] = parents(...next);
      extra[`Right${i}`] = parents(...next);
    }
    const store = storeOf({ allOf: [ref('Left0'), ref('Right0')] }, extra);

    findSchemaVariantLeaves('components/schemas/Person', store, { includeNested: true });

    expect(reads).toBeLessThan(5000);
  });

  it('stops expanding when the default options of both groups repeat on every level', () => {
    let reads = 0;
    const depth = 20;
    const levels = Object.fromEntries(
      Array.from({ length: depth }, (_, level) => {
        const groups = [
          { oneOf: [ref(`Level${level + 1}`), ref('Woman')] },
          { oneOf: [ref(`Level${level + 1}`), ref('Man')] },
        ];
        return [
          `Level${level}`,
          {
            get allOf() {
              reads++;
              return groups;
            },
          },
        ];
      }),
    );
    const store = storeOf(
      { allOf: [ref('Level0')] },
      { ...levels, [`Level${depth}`]: object('leaf') },
    );

    expect(samplerSpec(store, {}).components.schemas).toHaveProperty('Person');
    expect(reads).toBeLessThan(200);
  });

  it('merges each schema once when the options refer back to it', () => {
    const partsOf = (count: number) => {
      const groups = Array.from({ length: count }, (_, group) => group);
      const extra = Object.fromEntries(
        groups.flatMap((group) => [
          [
            `First${group}`,
            {
              type: 'object',
              properties: { [`field${group}`]: { type: 'string' }, child: ref('Person') },
              oneOf: [ref('Person'), object('leaf')],
            },
          ],
          [`Second${group}`, object(`other${group}`)],
        ]),
      );
      const groupsOf = groups.map((group) => ({
        oneOf: [ref(`First${group}`), ref(`Second${group}`)],
      }));
      const store = storeOf({ allOf: [object('id'), ...groupsOf] }, extra);
      return samplerSpec(store, {}).components.schemas.First0.allOf.length;
    };

    expect(partsOf(6)).toBeLessThan(20);
  });

  it('samples the other parts when one part contains itself', () => {
    const loop: Record<string, unknown> = {};
    loop.allOf = [loop];
    const store = storeOf({ allOf: [...twoGroups.allOf, ref('Loop')] }, { Loop: loop });

    expect(Object.keys(sampledFields(store, { 'One of:': 1 }) as object)).toEqual([
      'id',
      'weight',
      'schoolName',
    ]);
  });

  it('keeps the XML name of the schema', () => {
    const store = storeOf({ ...twoGroups, xml: { name: 'person' } });
    const { Person } = samplerSpec(store, {}).components.schemas as Record<string, object>;
    expect(Person).toHaveProperty('xml', { name: 'person' });
  });

  it.each([
    ['3.1.0', ['haircolor', 'id', 'nickname', 'schoolName']],
    ['3.0.0', ['haircolor', 'id', 'schoolName']],
  ])('applies the keywords next to a $ref with a group as OpenAPI %s does', (version, fields) => {
    const store = storeOf(
      {
        allOf: [
          { ...ref('Base'), properties: { nickname: { type: 'string' } } },
          { oneOf: [ref('Young'), ref('Old')] },
        ],
      },
      { Base: { ...object('id'), oneOf: [ref('Woman'), ref('Man')] } },
    );
    const spec = samplerSpec(store, {}, {}, version);
    expect(Object.keys(sample(ref('Person'), {}, spec) as object).sort()).toEqual(fields);
  });

  it('offers no single-row picker for a property with several groups of inline options', () => {
    const titled = (title: string) => ({ ...object(title), title });
    const owner = {
      allOf: [
        { oneOf: [titled('woman'), titled('man')] },
        { oneOf: [titled('young'), titled('old')] },
      ],
    };
    const store = storeOf(twoGroups, { Order: { type: 'object', properties: { owner } } });
    const leaves = findSchemaVariantLeaves('components/schemas/Order', store, {
      includeNested: true,
    });
    expect(leaves).toBeUndefined();
  });
});

describe('samples of a property with readOnly or writeOnly next to a oneOf of one $ref', () => {
  const store = storeOf(object('id'), {
    Order: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        owner: { readOnly: true, oneOf: [ref('Woman')] },
        secret: { writeOnly: true, anyOf: [ref('Man')] },
      },
    },
  });

  it.each(['2.0', '3.0.0', '3.1.0'])(
    'skips the property where it does not apply (%s)',
    (version) => {
      const spec = samplerSpec(store, {}, {}, version);
      expect(Object.keys(sample(ref('Order'), { skipReadOnly: true }, spec) as object)).toEqual([
        'id',
        'secret',
      ]);
      expect(Object.keys(sample(ref('Order'), { skipWriteOnly: true }, spec) as object)).toEqual([
        'id',
        'owner',
      ]);
    },
  );
});
