import { describe, it, expect } from 'vitest';

import type { Document, PropertyType, SwitcherOptionType } from '../../../types/schema.js';

import { schemaProcessor } from '../schemaProcessor.js';

type VariantTree = { fields: string[]; required: string[]; options?: Record<string, VariantTree> };

const object = (...names: string[]) => ({
  type: 'object',
  properties: Object.fromEntries(names.map((name) => [name, { type: 'string' }])),
});
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });

const schemas = {
  Woman: object('haircolor'),
  Man: object('weight'),
  Young: object('schoolName'),
  Old: object('employerName'),
  Local: object('city'),
  Remote: object('timezone'),
};

function process(
  schema: Record<string, unknown>,
  extra: Record<string, unknown> = {},
  rootJsonPointer?: string,
) {
  const document = {
    openapi: '3.1.0',
    info: { title: '', version: '1.0' },
    paths: {},
    components: { schemas: { ...schemas, ...extra } },
  } as unknown as Document;
  return schemaProcessor(schema, document, { rootJsonPointer });
}

function treeOf({ properties = {}, switcher }: PropertyType | SwitcherOptionType): VariantTree {
  return {
    fields: Object.keys(properties),
    required: Object.keys(properties).filter((name) => properties[name].isRequired),
    ...(switcher && {
      options: Object.fromEntries(
        Object.entries(switcher.options).map(([label, option]) => [label, treeOf(option)]),
      ),
    }),
  };
}

const optional = (...fields: string[]) => ({ fields, required: [] });

describe('schemaProcessor with several variant groups in one allOf', () => {
  it.each(['oneOf', 'anyOf'])('nests the second %s group in each option of the first', (key) => {
    const tree = treeOf(
      process({
        allOf: [
          object('id'),
          { [key]: [ref('Woman'), ref('Man')] },
          { [key]: [ref('Young'), ref('Old')] },
        ],
      }),
    );

    expect(tree.options).toEqual({
      Woman: {
        ...optional('id', 'haircolor'),
        options: {
          Young: optional('id', 'haircolor', 'schoolName'),
          Old: optional('id', 'haircolor', 'employerName'),
        },
      },
      Man: {
        ...optional('id', 'weight'),
        options: {
          Young: optional('id', 'weight', 'schoolName'),
          Old: optional('id', 'weight', 'employerName'),
        },
      },
    });
  });

  it('names only the options of the first group in the type of a field', () => {
    const result = process({
      type: 'object',
      properties: {
        customer: {
          allOf: [
            { oneOf: [ref('Woman'), ref('Man')] },
            { oneOf: [ref('Young'), ref('Old')] },
            { oneOf: [ref('Local'), ref('Remote')] },
          ],
        },
      },
    });

    expect(result.properties?.customer.type).toBe('Woman (object) or Man (object)');
  });

  it('nests a third group in each option of the second', () => {
    const tree = treeOf(
      process({
        allOf: [
          object('id'),
          { oneOf: [ref('Woman'), ref('Man')] },
          { oneOf: [ref('Young'), ref('Old')] },
          { oneOf: [ref('Local'), ref('Remote')] },
        ],
      }),
    );

    expect(Object.keys(tree.options ?? {})).toEqual(['Woman', 'Man']);
    expect(tree.options?.Man.options?.Old.options).toEqual({
      Local: optional('id', 'weight', 'employerName', 'city'),
      Remote: optional('id', 'weight', 'employerName', 'timezone'),
    });
  });

  it('nests oneOf in each anyOf option and keeps the shared field in both levels', () => {
    const tree = treeOf(
      process({
        ...object('id'),
        oneOf: [ref('Woman'), ref('Man')],
        anyOf: [ref('Young'), ref('Old')],
      }),
    );

    expect(Object.keys(tree.options ?? {})).toEqual(['Young', 'Old']);
    expect(tree.options?.Old.options).toEqual({
      Woman: optional('id', 'employerName', 'haircolor'),
      Man: optional('id', 'employerName', 'weight'),
    });
  });

  it('keeps the shared field in a oneOf nested in a oneOf option', () => {
    const tree = treeOf(
      process({
        ...object('id'),
        oneOf: [{ title: 'Nested', oneOf: [ref('Woman'), ref('Man')] }, ref('Old')],
      }),
    );

    expect(tree.options?.Nested.options).toEqual({
      Woman: optional('id', 'haircolor'),
      Man: optional('id', 'weight'),
    });
  });

  it('marks the shared fields that the selected options of both groups require', () => {
    const requires = (name: string) => ({ title: name, required: [name] });
    const tree = treeOf(
      process({
        allOf: [
          { ...object('id', 'email', 'phone', 'street', 'box'), required: ['id'] },
          { oneOf: [requires('email'), requires('phone')] },
          { oneOf: [requires('street'), requires('box')] },
        ],
      }),
    );

    const fields = ['id', 'email', 'phone', 'street', 'box'];
    expect(tree.options?.email).toEqual({
      fields,
      required: ['id', 'email'],
      options: {
        street: { fields, required: ['id', 'email', 'street'] },
        box: { fields, required: ['id', 'email', 'box'] },
      },
    });
    expect(tree.options?.phone.options?.box).toEqual({ fields, required: ['id', 'phone', 'box'] });
  });

  it('nests the groups that the allOf parts bring through a $ref', () => {
    const tree = treeOf(
      process(
        { allOf: [ref('Gender'), ref('Age')] },
        {
          Gender: { ...object('id'), oneOf: [ref('Woman'), ref('Man')] },
          Age: { oneOf: [ref('Young'), ref('Old')] },
        },
      ),
    );

    expect(tree.options?.Man.options).toEqual({
      Young: optional('id', 'weight', 'schoolName'),
      Old: optional('id', 'weight', 'employerName'),
    });
  });

  it('closes a recursive field in an option of the second group', () => {
    const person = {
      allOf: [
        object('id'),
        { oneOf: [ref('Woman'), ref('Man')] },
        { oneOf: [ref('Parent'), ref('Old')] },
      ],
    };
    const result = process(
      ref('Person'),
      { Person: person, Parent: { type: 'object', properties: { child: ref('Person') } } },
      '#/components/schemas/Person',
    );
    const parent = result.switcher?.options.Man.switcher?.options.Parent;

    expect(Object.keys(parent?.properties ?? {})).toEqual(['id', 'weight', 'child']);
    expect(parent?.properties?.child.isCircular).toBe(true);
  });

  it('shows the options of a discriminator without a switcher inside them', () => {
    const kind = (value: string, field: string) => ({
      type: 'object',
      properties: { kind: { type: 'string', enum: [value] }, [field]: { type: 'string' } },
    });
    const result = process(
      {
        allOf: [
          object('id'),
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

    expect(result.switcher?.propertyName).toBe('kind');
    expect(Object.keys(result.switcher?.options ?? {})).toEqual(['student', 'employee']);
    expect(result.switcher?.options.employee.switcher).toBeUndefined();
    expect(Object.keys(result.switcher?.options.employee.properties ?? {})).toEqual([
      'haircolor',
      'kind',
      'employerName',
    ]);
  });

  it('shares the rows of the host with the options nested in its options', () => {
    const { properties, switcher } = process({
      ...object('id', 'name'),
      oneOf: [{ ...object('job'), title: 'Employed', oneOf: [ref('Local'), ref('Remote')] }],
    });
    const remote = switcher?.options['Employed'].switcher?.options['Remote'].properties;

    expect(Object.keys(remote ?? {})).toEqual(['id', 'name', 'job', 'timezone']);
    expect(remote?.id).toBe(properties?.id);
    expect(remote?.name).toBe(properties?.name);
  });

  it('marks a host field as required only in the nested option that requires it', () => {
    const { properties, switcher } = process({
      ...object('id'),
      oneOf: [{ title: 'Employed', oneOf: [{ ...ref('Local'), required: ['id'] }, ref('Remote')] }],
    });
    const nested = switcher?.options['Employed'].switcher?.options;

    expect(nested?.['Local'].properties?.id.isRequired).toBe(true);
    expect(nested?.['Remote'].properties?.id.isRequired).toBeFalsy();
    expect(properties?.id.isRequired).toBeFalsy();
  });

  it('shows a group that two allOf parts inherit from one base once', () => {
    const { switcher } = process(
      { allOf: [{ oneOf: [ref('Young'), ref('Old')] }, ref('Employed'), ref('Located')] },
      {
        Base: { ...object('id'), oneOf: [ref('Woman'), ref('Man')] },
        Employed: { allOf: [ref('Base'), object('job')] },
        Located: { allOf: [ref('Base'), object('address')] },
      },
    );
    const inner = switcher?.options['Young'].switcher;
    expect(Object.keys(inner?.options ?? {})).toEqual(['Woman', 'Man']);
    expect(inner?.options['Woman'].switcher).toBeUndefined();
  });

  it('keeps the other options when a group has an empty entry', () => {
    const { switcher } = process({
      allOf: [{ oneOf: [ref('Woman'), ref('Man')] }, { oneOf: [null, ref('Young')] }],
    });
    expect(Object.keys(switcher?.options['Woman'].switcher?.options ?? {})).toContain('Young');
  });
});
