import { describe, expect, it } from 'vitest';

import { resolveSpec } from '../resolveSpec.js';

const info = { title: 'Cafe', version: '1.0.0' };
const ok = { '200': { description: 'OK' } };

async function load(spec: Record<string, unknown>, skipBundle = false) {
  const { document } = await resolveSpec({ spec, skipBundle });
  return document as Record<string, any>;
}

describe('percent-encoded local references', () => {
  it('decodes the reference to a path with a parameter', async () => {
    const spec = {
      openapi: '3.1.0',
      info,
      paths: {
        '/orders/{id}': { get: { responses: { '404': { description: 'No such order' } } } },
        '/orders/{id}/items': {
          get: { responses: { '404': { $ref: '#/paths/~1orders~1%7Bid%7D/get/responses/404' } } },
        },
        '/v1/orders/{id}': { $ref: '#/paths/~1orders~1%7Bid%7D' },
      },
    };
    const before = structuredClone(spec);

    const { paths } = await load(spec, true);

    expect(paths['/orders/{id}/items'].get.responses['404'].$ref).toBe(
      '#/paths/~1orders~1{id}/get/responses/404',
    );
    expect(paths['/v1/orders/{id}'].$ref).toBe('#/paths/~1orders~1{id}');
    expect(spec).toEqual(before);
  });

  it('decodes references to components and discriminator mappings', async () => {
    const pet = {
      oneOf: [{ $ref: '#/components/schemas/Page%5BCat%5D' }],
      discriminator: {
        propertyName: 'kind',
        mapping: { cat: '#/components/schemas/Page%5BCat%5D', dog: 'Dog' },
        defaultMapping: '#/components/schemas/Page%5BCat%5D',
      },
    };
    const { paths, components } = await load({
      openapi: '3.2.0',
      info,
      paths: {
        '/pets': {
          get: {
            parameters: [{ $ref: '#/components/parameters/%D0%98%D0%BC%D1%8F' }],
            responses: ok,
          },
        },
      },
      components: {
        parameters: { Имя: { name: 'name', in: 'query', schema: { type: 'string' } } },
        schemas: { 'Page[Cat]': { type: 'object' }, Dog: { type: 'object' }, Pet: pet },
      },
    });

    expect(paths['/pets'].get.parameters).toEqual([{ $ref: '#/components/parameters/Имя' }]);
    const ref = '#/components/schemas/Page[Cat]';
    expect(components.schemas.Pet.oneOf).toEqual([{ $ref: ref }]);
    expect(components.schemas.Pet.discriminator).toEqual({
      propertyName: 'kind',
      mapping: { cat: ref, dog: 'Dog' },
      defaultMapping: ref,
    });
  });

  it('keeps an encoded slash inside its name', async () => {
    const { components } = await load({
      openapi: '3.1.0',
      info,
      components: {
        schemas: {
          'a/b': { type: 'object' },
          List: { type: 'array', items: { $ref: '#/components/schemas/a%2Fb' } },
        },
      },
    });

    expect(components.schemas.List.items.$ref).toBe('#/components/schemas/a~1b');
  });

  it('keeps references that resolve as written or do not resolve at all', async () => {
    const spec = {
      openapi: '3.1.0',
      info,
      components: {
        schemas: {
          'a%20b': { type: 'string' },
          'a b': { type: 'number' },
          List: {
            anyOf: [
              { $ref: '#/components/schemas/a%20b' },
              { $ref: '#/components/schemas/No%20such' },
              { $ref: '#/components/schemas/100%' },
            ],
          },
        },
      },
    };

    expect(await load(spec, true)).toBe(spec);
  });

  it('keeps references to a name with a percent sign, which the sample generator decodes', async () => {
    const spec = {
      openapi: '3.1.0',
      info,
      components: {
        schemas: {
          'Off 10%': { type: 'object' },
          List: { type: 'array', items: { $ref: '#/components/schemas/Off%2010%25' } },
        },
      },
    };

    expect(await load(spec, true)).toBe(spec);
  });

  it('decodes the references that the Swagger 2.0 conversion keeps', async () => {
    const { paths } = await load({
      swagger: '2.0',
      info,
      paths: {
        '/orders/{id}': { get: { responses: ok } },
        '/v1/orders/{id}': { $ref: '#/paths/~1orders~1%7Bid%7D' },
      },
    });

    expect(paths['/v1/orders/{id}'].$ref).toBe('#/paths/~1orders~1{id}');
  });

  it('decodes references in AsyncAPI', async () => {
    const { operations } = await load({
      asyncapi: '3.0.0',
      info,
      channels: { 'orders/{id}': { address: 'orders/{id}', messages: {} } },
      operations: {
        placed: { action: 'send', channel: { $ref: '#/channels/orders~1%7Bid%7D' } },
      },
    });

    expect(operations.placed.channel.$ref).toBe('#/channels/orders~1{id}');
  });
});
