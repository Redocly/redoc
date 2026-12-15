import { describe, expect, it } from 'vitest';

import { createOpenApiStoreContext } from '../resolver.js';

const document: Record<string, unknown> = {
  openapi: '3.1.0',
  components: {
    schemas: {
      Hidden: { type: 'object', properties: { secret: { type: 'string' } } },
      Pet: { type: 'object', properties: { name: { type: 'string' } } },
      PetWithExample: { $ref: '#/components/schemas/Pet', example: { name: 'Rex' } },
      PetWithProperties: {
        $ref: '#/components/schemas/Pet',
        properties: { status: { type: 'string' } },
      },
      AnyValue: true,
      Deep: {
        type: 'object',
        properties: {
          a: { type: 'object', properties: { b: { $ref: '#/components/schemas/Hidden' } } },
        },
      },
    },
    parameters: {
      Id: { name: 'id', in: 'query', description: 'original', schema: { type: 'integer' } },
      Secret: { name: 'secret', in: 'header', schema: { $ref: '#/components/schemas/Hidden' } },
    },
    pathItems: {
      Hidden: { get: { summary: 'path item' } },
    },
  },
};

const placeholder = { type: 'object', title: 'Hidden' };

function resolverFor(ignore: string[]) {
  return createOpenApiStoreContext(document, new Set(ignore)).resolver;
}

describe('createOpenApiStoreContext resolver', () => {
  describe('schema', () => {
    it('resolves a top-level local ref', () => {
      expect(resolverFor([]).schema({ $ref: '#/components/schemas/Pet' })).toEqual(
        (document.components as { schemas: Record<string, unknown> }).schemas.Pet,
      );
    });

    it.each(['PetWithExample', 'PetWithProperties'])(
      'returns the component %s, a $ref with siblings, with its siblings',
      (name) => {
        const components = document.components as { schemas: Record<string, unknown> };
        expect(resolverFor([]).schema({ $ref: `#/components/schemas/${name}` })).toEqual(
          components.schemas[name],
        );
      },
    );

    it('returns a non-ref schema as it is', () => {
      const schema = { type: 'string' };
      expect(resolverFor([]).schema(schema)).toEqual(schema);
    });

    it('returns undefined for a value that is not a schema object', () => {
      expect(resolverFor([]).schema(undefined)).toBeUndefined();
      expect(resolverFor([]).schema('string')).toBeUndefined();
    });

    it('returns a ref to a boolean schema as written, never the boolean', () => {
      const schema = { $ref: '#/components/schemas/AnyValue' };
      expect(resolverFor([]).schema(schema)).toEqual(schema);
    });

    it('gives the placeholder for a ref to a hidden schema', () => {
      expect(resolverFor(['Hidden']).schema({ $ref: '#/components/schemas/Hidden' })).toEqual(
        placeholder,
      );
    });

    it('replaces a hidden schema ref nested three levels deep', () => {
      const resolved = resolverFor(['Hidden']).schema({ $ref: '#/components/schemas/Deep' });
      expect(resolved).toEqual({
        type: 'object',
        properties: { a: { type: 'object', properties: { b: placeholder } } },
      });
    });

    it('does not apply the policy to refs outside components/schemas', () => {
      expect(resolverFor(['Hidden']).schema({ $ref: '#/components/pathItems/Hidden' })).toEqual({
        get: { summary: 'path item' },
      });
    });

    it('leaves every ref untouched with an empty policy', () => {
      const resolved = resolverFor([]).schema({ $ref: '#/components/schemas/Deep' });
      expect(resolved).toEqual(
        (document.components as { schemas: { Deep: unknown } }).schemas.Deep,
      );
    });
  });

  describe('parameter', () => {
    it('lets $ref siblings override the target', () => {
      expect(
        resolverFor([]).parameter({
          $ref: '#/components/parameters/Id',
          description: 'override',
          example: 7,
        }),
      ).toEqual({
        name: 'id',
        in: 'query',
        description: 'override',
        example: 7,
        schema: { type: 'integer' },
      });
    });

    it('replaces a hidden schema in the parameter schema', () => {
      expect(resolverFor(['Hidden']).parameter({ $ref: '#/components/parameters/Secret' })).toEqual(
        { name: 'secret', in: 'header', schema: placeholder },
      );
    });

    it('returns an inline parameter as it is with an empty policy', () => {
      const param = { name: 'q', in: 'query', schema: { $ref: '#/components/schemas/Hidden' } };
      expect(resolverFor([]).parameter(param)).toEqual(param);
    });
  });
});
