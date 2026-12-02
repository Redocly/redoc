import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { load } from 'js-yaml';
import { createEmptyRedoclyConfig } from '@redocly/openapi-core/lib/bundle-oas';
import { BaseResolver, bundle, detectSpec, type Document } from '@redocly/openapi-core';

import { bundleChangesNothing } from '../bundleChangesNothing.js';

const PACKAGE = join(__dirname, '../../..');
const PLAYGROUND_SPECS = join(PACKAGE, 'playground/specs');

function descriptionFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.(ya?ml|json)$/.test(name) && !name.includes('node_modules'))
    .map((name) => join(dir, name));
}

function readDescription(path: string): Record<string, unknown> | undefined {
  try {
    const document = load(readFileSync(path, 'utf8'));
    detectSpec(document);
    return document as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

function changesNothing(document: Record<string, unknown>): boolean {
  return bundleChangesNothing(document, detectSpec(document), createEmptyRedoclyConfig());
}

async function bundled(document: Record<string, unknown>): Promise<unknown> {
  const config = createEmptyRedoclyConfig();
  const { bundle: result } = await bundle({
    config,
    externalRefResolver: new BaseResolver(config.resolve),
    doc: { source: { absoluteRef: 'https://example.com/api.json' }, parsed: document } as Document,
  });
  return result.parsed;
}

function openapi(extra: Record<string, unknown>): Record<string, unknown> {
  return {
    openapi: '3.1.0',
    info: { title: 'T', version: '1' },
    paths: {},
    components: { schemas: { Cat: { type: 'object' }, Dog: { type: 'object' } } },
    ...extra,
  };
}

function withSchema(schema: unknown, schemas?: Record<string, unknown>): Record<string, unknown> {
  return openapi({
    paths: {
      '/pets': {
        get: {
          responses: {
            '200': { description: 'OK', content: { 'application/json': { schema } } },
          },
        },
      },
    },
    ...(schemas ? { components: { schemas } } : {}),
  });
}

const oneOfPets = (discriminator: unknown) => ({
  oneOf: [{ $ref: '#/components/schemas/Cat' }, { $ref: '#/components/schemas/Dog' }],
  discriminator,
});

describe('bundleChangesNothing', () => {
  it('scans an array longer than the call stack allows to spread', () => {
    const document = withSchema({
      type: 'string',
      enum: Array.from({ length: 1_000_000 }, String),
    });
    expect(changesNothing(document)).toBe(true);
  });

  it('returns instead of looping on a description whose objects contain themselves', () => {
    const document = withSchema({ type: 'object' });
    const schemas = (document.components as { schemas: Record<string, unknown> }).schemas;
    schemas.Self = { type: 'object', properties: { self: schemas } };
    expect(typeof changesNothing(document)).toBe('boolean');
  });

  it.each(readdirSync(PLAYGROUND_SPECS).filter((name) => /\.ya?ml$/.test(name)))(
    'skips bundle() for playground/specs/%s',
    (name) => {
      expect(changesNothing(readDescription(join(PLAYGROUND_SPECS, name)) ?? {})).toBe(true);
    },
  );

  it.each(
    [...descriptionFiles(PLAYGROUND_SPECS), ...descriptionFiles(join(PACKAGE, 'src'))]
      .map((path) => [relative(PACKAGE, path), readDescription(path)] as const)
      .filter((entry): entry is readonly [string, Record<string, unknown>] => !!entry[1]),
  )('returns true only when bundle() leaves %s unchanged', async (_, document) => {
    if (!changesNothing(structuredClone(document))) return;
    expect(await bundled(structuredClone(document))).toStrictEqual(document);
  });

  it.each([
    ['refs that point into the document', withSchema({ $ref: '#/components/schemas/Cat' })],
    [
      'a mapping to schema components',
      withSchema(
        oneOfPets({
          propertyName: 'kind',
          mapping: { cat: '#/components/schemas/Cat', dog: '#/components/schemas/Dog' },
        }),
      ),
    ],
    [
      'a mapping to bare schema names',
      withSchema(oneOfPets({ propertyName: 'kind', mapping: { cat: 'Cat' } })),
    ],
    [
      'a composed ref (a $ref with siblings)',
      withSchema({ $ref: '#/components/schemas/Cat', description: 'A cat' }),
    ],
  ])('skips a document with %s, and bundle() returns it unchanged', async (_, document) => {
    expect(changesNothing(structuredClone(document))).toBe(true);
    expect(JSON.stringify(await bundled(structuredClone(document)))).toBe(JSON.stringify(document));
  });

  const rewritten: [string, Record<string, unknown>][] = [
    [
      'an example whose externalValue points into the document',
      openapi({
        paths: {
          '/pets': {
            get: {
              responses: {
                '200': {
                  description: 'OK',
                  content: {
                    'application/json': { examples: { a: { externalValue: '#/x-example' } } },
                  },
                },
              },
            },
          },
        },
        'x-example': { name: 'Tom' },
      }),
    ],
    [
      'a $ref inside an extension',
      openapi({ 'x-schema': { items: { $ref: '#/components/schemas/Cat' } } }),
    ],
    [
      'a $ref where a string is expected',
      openapi({
        info: { title: 'T', version: '1', description: { $ref: '#/x-text' } },
        'x-text': 'Hi',
      }),
    ],
    [
      'a mapping to a schema outside components',
      {
        ...withSchema(oneOfPets({ propertyName: 'kind', mapping: { cat: '#/x-defs/Cat' } })),
        'x-defs': { Cat: { type: 'object' } },
      },
    ],
    [
      'a mapping to a schema that is an alias',
      withSchema(
        oneOfPets({ propertyName: 'kind', mapping: { cat: '#/components/schemas/Kitty' } }),
        {
          Cat: { type: 'object' },
          Dog: { type: 'object' },
          Kitty: { $ref: '#/components/schemas/Cat' },
        },
      ),
    ],
    [
      'a mapping to an escaped schema name',
      withSchema(
        oneOfPets({ propertyName: 'kind', mapping: { cat: '#/components/schemas/a~1b' } }),
        {
          Cat: { type: 'object' },
          Dog: { type: 'object' },
          'a/b': { type: 'object' },
        },
      ),
    ],
    [
      'a defaultMapping to a schema outside components',
      {
        ...withSchema(oneOfPets({ propertyName: 'kind', defaultMapping: '#/x-defs/Cat' })),
        openapi: '3.2.0',
        'x-defs': { Cat: { type: 'object' } },
      },
    ],
    ['no components', { openapi: '3.1.0', info: { title: 'T', version: '1' }, paths: {} }],
  ];

  it.each(rewritten)('bundles a document with %s, which bundle() rewrites', async (_, document) => {
    expect(changesNothing(structuredClone(document))).toBe(false);
    expect(JSON.stringify(await bundled(structuredClone(document)))).not.toBe(
      JSON.stringify(document),
    );
  });

  it.each([
    ['an external $ref', withSchema({ $ref: './cat.yaml' })],
    [
      'an external $ref outside any known position',
      openapi({ 'x-data': { a: { $ref: 'a.yaml' } } }),
    ],
    ['an anchor $ref', withSchema({ $ref: '#cat' }, { Cat: { $anchor: 'cat', type: 'object' } })],
    ['a null discriminator, which bundle() throws on', withSchema(oneOfPets(null))],
    [
      'a $ref cycle',
      openapi({ components: { schemas: { A: { $ref: '#/components/schemas/A' } } } }),
    ],
  ])('bundles a document with %s', (_, document) => {
    expect(changesNothing(document)).toBe(false);
  });
});
