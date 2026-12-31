import { describe, test, expect } from 'vitest';

import type { AvroSchema } from '../../../../types/asyncapi.js';

import { avroToJsonSchema } from '../avro-to-json-schema.js';

describe('avroToJsonSchema', () => {
  test('should convert primitive types', () => {
    const avroSchema: AvroSchema = {
      type: 'record',
      name: 'SimpleTypes',
      fields: [
        { name: 'stringField', type: 'string' },
        { name: 'intField', type: 'int' },
        { name: 'longField', type: 'long' },
        { name: 'booleanField', type: 'boolean' },
        { name: 'bytesField', type: 'bytes' },
      ],
    };

    const result = avroToJsonSchema(avroSchema);

    expect(result).toEqual({
      type: 'object',
      title: 'SimpleTypes',
      properties: {
        stringField: { type: 'string' },
        intField: { type: 'integer' },
        longField: { type: 'integer' },
        booleanField: { type: 'boolean' },
        bytesField: { type: 'string', contentEncoding: 'base64' },
      },
      required: ['stringField', 'intField', 'longField', 'booleanField', 'bytesField'],
      additionalProperties: false,
    });
  });

  test('should convert fields with documentation and default values', () => {
    const avroSchema: AvroSchema = {
      type: 'record',
      name: 'WithDefaults',
      fields: [
        {
          name: 'fieldWithDoc',
          type: 'string',
          doc: 'This is a documentation',
        },
        {
          name: 'fieldWithDefault',
          type: 'string',
          default: 'default value',
        },
      ],
    };

    const result = avroToJsonSchema(avroSchema);

    expect(result).toEqual({
      type: 'object',
      title: 'WithDefaults',
      properties: {
        fieldWithDoc: {
          type: 'string',
          description: 'This is a documentation',
        },
        fieldWithDefault: {
          type: 'string',
          default: 'default value',
        },
      },
      required: ['fieldWithDoc'],
      additionalProperties: false,
    });
  });

  test('should convert arrays', () => {
    const avroSchema: AvroSchema = {
      type: 'record',
      name: 'ArrayTypes',
      fields: [
        {
          name: 'simpleArray',
          type: {
            type: 'array',
            items: 'string',
          },
        },
      ],
    };

    const result = avroToJsonSchema(avroSchema);

    expect(result).toEqual({
      type: 'object',
      title: 'ArrayTypes',
      properties: {
        simpleArray: {
          type: 'array',
          items: { type: 'string' },
        },
      },
      required: ['simpleArray'],
      additionalProperties: false,
    });
  });

  test('should convert nested records', () => {
    const avroSchema: AvroSchema = {
      type: 'record',
      name: 'NestedRecord',
      fields: [
        {
          name: 'address',
          type: {
            type: 'record',
            name: 'Address',
            fields: [
              { name: 'street', type: 'string' },
              { name: 'city', type: 'string' },
            ],
          },
        },
      ],
    };

    const result = avroToJsonSchema(avroSchema);

    expect(result).toEqual({
      type: 'object',
      title: 'NestedRecord',
      properties: {
        address: {
          type: 'object',
          title: 'Address',
          properties: {
            street: { type: 'string' },
            city: { type: 'string' },
          },
          required: ['street', 'city'],
          additionalProperties: false,
        },
      },
      required: ['address'],
      additionalProperties: false,
    });
  });

  test('should convert enum types', () => {
    const avroSchema: AvroSchema = {
      type: 'record',
      name: 'EnumRecord',
      fields: [
        {
          name: 'status',
          type: {
            type: 'enum',
            name: 'Status',
            symbols: ['ACTIVE', 'INACTIVE', 'PENDING'],
            doc: 'User status',
          },
        },
      ],
    };

    const result = avroToJsonSchema(avroSchema);

    expect(result).toEqual({
      type: 'object',
      title: 'EnumRecord',
      properties: {
        status: {
          type: 'string',
          enum: ['ACTIVE', 'INACTIVE', 'PENDING'],
          title: 'Status',
          description: 'User status',
        },
      },
      required: ['status'],
      additionalProperties: false,
    });
  });

  test('should convert union types', () => {
    const avroSchema: AvroSchema = {
      type: 'record',
      name: 'UnionRecord',
      fields: [
        {
          name: 'nullableString',
          type: ['null', 'string'],
        },
        {
          name: 'multiType',
          type: ['string', 'int', 'boolean'],
        },
      ],
    };

    const result = avroToJsonSchema(avroSchema);

    expect(result).toEqual({
      type: 'object',
      title: 'UnionRecord',
      properties: {
        nullableString: {
          type: 'string',
          nullable: true,
        },
        multiType: {
          oneOf: [{ type: 'string' }, { type: 'integer' }, { type: 'boolean' }],
        },
      },
      required: ['multiType'],
      additionalProperties: false,
    });
  });

  test('should handle unknown types', () => {
    const avroSchema: AvroSchema = {
      type: 'record',
      fields: [
        {
          name: 'invalid',
          type: 'unknown',
        },
      ],
    };

    expect(avroToJsonSchema(avroSchema)).toEqual({
      type: 'object',
      properties: {
        invalid: { type: 'null' },
      },
      required: ['invalid'],
      additionalProperties: false,
    });
  });

  test('should convert named types', () => {
    const avroSchema: AvroSchema = {
      type: 'record',
      name: 'NamedTypes',
      fields: [
        {
          name: 'before',
          type: [
            'null',
            {
              type: 'record',
              name: 'row',
              fields: [
                {
                  name: 'ID',
                  type: ['null', 'double'],
                  default: null,
                },
              ],
            },
          ],
          default: null,
        },
        {
          name: 'after',
          type: ['null', 'row'],
          default: null,
        },
      ],
    };

    const result = avroToJsonSchema(avroSchema);

    expect(result).toEqual({
      type: 'object',
      title: 'NamedTypes',
      properties: {
        before: {
          default: null,
          nullable: true,
          type: 'object',
          title: 'row',
          properties: {
            ID: { type: 'number', nullable: true, default: null },
          },
          additionalProperties: false,
        },
        after: {
          default: null,
          nullable: true,
          type: 'object',
          title: 'row',
          properties: {
            ID: { type: 'number', nullable: true, default: null },
          },
          additionalProperties: false,
        },
      },
      additionalProperties: false,
    });
  });

  test.each([
    {
      name: 'own namespace',
      root: { name: 'Order' },
      address: { name: 'Address', namespace: 'com.example' },
      ref: 'com.example.Address',
    },
    {
      name: 'namespace inherited from the enclosing record',
      root: { name: 'Order', namespace: 'com.example' },
      address: { name: 'Address' },
      ref: 'com.example.Address',
    },
    {
      name: 'namespace inherited from the dotted name of the enclosing record',
      root: { name: 'com.example.Order' },
      address: { name: 'Address' },
      ref: 'com.example.Address',
    },
    {
      name: 'dotted name referenced by its short name',
      root: { name: 'com.example.Order' },
      address: { name: 'com.example.Address' },
      ref: 'Address',
    },
  ])('should resolve named types with $name', ({ root, address, ref }) => {
    const avroSchema: AvroSchema = {
      type: 'record',
      ...root,
      fields: [
        {
          name: 'billing',
          type: { type: 'record', ...address, fields: [{ name: 'city', type: 'string' }] },
        },
        { name: 'shipping', type: ref },
      ],
    };

    expect(avroToJsonSchema(avroSchema)).toMatchObject({
      properties: {
        shipping: { type: 'object', properties: { city: { type: 'string' } } },
      },
    });
  });

  test.each(['Status', 'com.a.Status'])(
    'should resolve %s when another namespace has a type with the same name',
    (ref) => {
      const avroSchema: AvroSchema = {
        type: 'record',
        name: 'Order',
        namespace: 'com.a',
        fields: [
          { name: 'first', type: { type: 'enum', name: 'Status', symbols: ['A'] } },
          {
            name: 'second',
            type: { type: 'enum', name: 'Status', namespace: 'com.b', symbols: ['B'] },
          },
          { name: 'third', type: ref },
        ],
      };

      expect(avroToJsonSchema(avroSchema)).toMatchObject({
        properties: { third: { type: 'string', enum: ['A'] } },
      });
    },
  );

  test('should not resolve a recursive reference to a type of another namespace', () => {
    const avroSchema: AvroSchema = {
      type: 'record',
      name: 'Order',
      namespace: 'com.a',
      fields: [
        { name: 'other', type: { type: 'enum', name: 'com.b.Node', symbols: ['B'] } },
        {
          name: 'tree',
          type: {
            type: 'record',
            name: 'Node',
            fields: [{ name: 'next', type: ['null', 'Node'] }],
          },
        },
      ],
    };

    expect(avroToJsonSchema(avroSchema)).toMatchObject({
      properties: { tree: { properties: { next: { type: 'null' } } } },
    });
  });

  test('should convert fixed types', () => {
    const avroSchema: AvroSchema = {
      type: 'record',
      name: 'FixedRecord',
      fields: [
        { name: 'hash', type: { type: 'fixed', name: 'MD5', size: 16, doc: 'MD5 hash' } },
        { name: 'previousHash', type: 'MD5' },
      ],
    };

    const fixed = {
      type: 'string',
      contentEncoding: 'base64',
      title: 'MD5',
      description: 'MD5 hash',
    };

    expect(avroToJsonSchema(avroSchema)).toEqual({
      type: 'object',
      title: 'FixedRecord',
      properties: { hash: fixed, previousHash: fixed },
      required: ['hash', 'previousHash'],
      additionalProperties: false,
    });
  });

  test('should not leak field documentation and default value into named types', () => {
    const status = { type: 'enum', name: 'Status', symbols: ['ACTIVE'], doc: 'User status' };
    const avroSchema: AvroSchema = {
      type: 'record',
      name: 'User',
      fields: [
        { name: 'current', type: status, doc: 'Current status', default: 'ACTIVE' },
        { name: 'previous', type: 'Status' },
      ],
    };

    expect(avroToJsonSchema(avroSchema)).toEqual({
      type: 'object',
      title: 'User',
      properties: {
        current: {
          type: 'string',
          enum: ['ACTIVE'],
          title: 'Status',
          description: 'Current status',
          default: 'ACTIVE',
        },
        previous: {
          type: 'string',
          enum: ['ACTIVE'],
          title: 'Status',
          description: 'User status',
        },
      },
      required: ['previous'],
      additionalProperties: false,
    });
  });
});
