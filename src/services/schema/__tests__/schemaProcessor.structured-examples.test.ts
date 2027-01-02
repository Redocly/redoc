import { describe, expect, it } from 'vitest';

import type { Document } from '../../../types/schema.js';

import { schemaProcessor } from '../schemaProcessor.js';

function makeDocument(components: Record<string, unknown>): Document {
  return {
    openapi: '3.1.0',
    info: { title: 'test', version: '1.0.0' },
    paths: {},
    components: { schemas: components },
  } as Document;
}

const emptyDoc = makeDocument({});

// Structured example values stay raw so the UI can render them as pretty-printed JSON,
// while scalar examples remain serialized strings.
describe('schemaProcessor structured example values', () => {
  it('preserves object examples as structured values', () => {
    const result = schemaProcessor(
      { type: 'object', example: { key: 'val', nested: { a: 1 } } },
      emptyDoc,
    );
    expect(result.example).toEqual({ key: 'val', nested: { a: 1 } });
  });

  it('preserves array examples as structured values', () => {
    const result = schemaProcessor(
      { type: 'array', items: { type: 'string' }, example: ['first', 'second'] },
      emptyDoc,
    );
    expect(result.example).toEqual(['first', 'second']);
  });

  it('keeps scalar examples JSON-stringified', () => {
    const result = schemaProcessor({ type: 'string', example: 'hello' }, emptyDoc);
    expect(result.example).toBe('"hello"');
  });

  it.each([
    ['\n', 'one\ntwo'],
    ['\r\n', 'one\r\ntwo'],
  ])('keeps the %j line break of a string example as a real line break', (_lineBreak, example) => {
    const result = schemaProcessor({ type: 'string', example }, emptyDoc);
    expect(result.example).toBe('"one\ntwo"');
  });

  it('keeps every other character of a multiline string example escaped', () => {
    const result = schemaProcessor(
      { type: 'string', example: 'say "hi"\nC:\\new\n\ttab' },
      emptyDoc,
    );
    expect(result.example).toBe('"say \\"hi\\"\nC:\\\\new\n\\ttab"');
  });

  it('closes the quote right after the text when a string example ends with a line break', () => {
    const result = schemaProcessor({ type: 'string', example: 'one\ntwo\n' }, emptyDoc);
    expect(result.example).toBe('"one\ntwo"');
  });

  it('keeps the final line break of a one-line string example and default escaped', () => {
    const result = schemaProcessor(
      { type: 'string', example: 'hello\n', default: 'hello\r\n' },
      emptyDoc,
    );
    expect(result.example).toBe('"hello\\n"');
    expect(result.default).toBe('"hello\\r\\n"');
  });

  it.each(['\n', '\r\n', ' \n'])('keeps the whitespace-only string %j escaped', (value) => {
    const result = schemaProcessor({ type: 'string', example: value, default: value }, emptyDoc);
    expect(result.example).toBe(JSON.stringify(value));
    expect(result.default).toBe(JSON.stringify(value));
  });

  it('formats a string default like a string example', () => {
    const value = 'say "hi"\nC:\\new\n';
    const result = schemaProcessor({ type: 'string', example: value, default: value }, emptyDoc);
    expect(result.default).toBe('"say \\"hi\\"\nC:\\\\new"');
    expect(result.default).toBe(result.example);
  });

  it('keeps a structured default on one line', () => {
    const result = schemaProcessor({ type: 'object', default: { text: 'one\ntwo' } }, emptyDoc);
    expect(result.default).toBe('{"text":"one\\ntwo"}');
  });

  it('keeps line breaks of a string example shared by all oneOf variants', () => {
    const result = schemaProcessor(
      {
        oneOf: [
          { type: 'string', example: 'one\ntwo' },
          { type: 'integer', example: 'one\ntwo' },
        ],
      },
      emptyDoc,
    );
    expect(result.example).toBe('"one\ntwo"');
  });

  it('keeps serializer output for parameter-style examples even for objects', () => {
    const result = schemaProcessor({ type: 'object', example: { size: '700x700' } }, emptyDoc, {
      exampleSerializer: () => 'size=700x700',
    });
    expect(result.example).toBe('size=700x700');
  });

  it('derives a structured array example from primitive items examples', () => {
    const result = schemaProcessor(
      { type: 'array', items: { type: 'integer', example: 42 } },
      emptyDoc,
    );
    expect(result.example).toEqual([42]);
  });

  it('derives a structured array example from complex items examples', () => {
    const result = schemaProcessor(
      {
        type: 'array',
        items: {
          type: 'object',
          properties: { id: { type: 'string' } },
          example: { id: '123' },
        },
      },
      emptyDoc,
    );
    expect(result.example).toEqual([{ id: '123' }]);
  });

  it('applies the exampleSerializer to array examples derived from primitive items', () => {
    const result = schemaProcessor(
      { type: 'array', items: { type: 'string', example: 'foo' } },
      emptyDoc,
      { exampleSerializer: (v) => `ids=${(v as string[]).join(',')}` },
    );
    expect(result.example).toBe('ids=foo');
  });

  it('applies the exampleSerializer to array examples derived from complex items', () => {
    const result = schemaProcessor(
      {
        type: 'array',
        items: {
          type: 'object',
          properties: { id: { type: 'string' } },
          example: { id: '123' },
        },
      },
      emptyDoc,
      { exampleSerializer: (v) => JSON.stringify(v) },
    );
    expect(result.example).toBe('[{"id":"123"}]');
  });

  it('applies the exampleSerializer to hoisted shared variant examples', () => {
    const result = schemaProcessor(
      {
        type: 'object',
        properties: {
          payload: {
            oneOf: [
              { type: 'object', example: { id: 'x' } },
              { type: 'object', example: { id: 'x' } },
            ],
          },
        },
      },
      emptyDoc,
      { exampleSerializer: (v) => `serialized:${JSON.stringify(v)}` },
    );
    expect((result.properties ?? {})['payload']?.example).toBe('serialized:{"id":"x"}');
  });

  it('hoists a shared structured variant example as a structured value', () => {
    const result = schemaProcessor(
      {
        type: 'object',
        properties: {
          payload: {
            oneOf: [
              { type: 'object', example: { id: 'x' } },
              { type: 'object', example: { id: 'x' } },
            ],
          },
        },
      },
      emptyDoc,
    );
    expect((result.properties ?? {})['payload']?.example).toEqual({ id: 'x' });
  });

  it('shows every value of a JSON Schema examples list', () => {
    const result = schemaProcessor({ type: 'number', examples: [55, 60, 65] }, emptyDoc);
    expect(result.example).toBe('55');
    expect(result.otherExamples).toEqual(['60', '65']);
    expect(result.examples).toBeUndefined();
  });

  it('shows a JSON Schema examples list of one value as a single example', () => {
    const result = schemaProcessor({ type: 'number', examples: [55] }, emptyDoc);
    expect(result.example).toBe('55');
    expect(result.otherExamples).toBeUndefined();
  });

  it('keeps a null example', () => {
    const result = schemaProcessor({ type: 'string', example: null, examples: ['x'] }, emptyDoc);
    expect(result.example).toBe('null');
  });

  it('prefers example over an examples list', () => {
    const result = schemaProcessor({ type: 'number', example: 10, examples: [55, 60] }, emptyDoc);
    expect(result.example).toBe('10');
    expect(result.otherExamples).toBeUndefined();
  });

  it('shows an examples list placed next to a $ref', () => {
    const doc = makeDocument({ Num: { type: 'number' } });
    const result = schemaProcessor(
      {
        type: 'object',
        properties: { max: { $ref: '#/components/schemas/Num', minimum: 51, examples: [55] } },
      },
      doc,
    );
    expect((result.properties ?? {})['max']?.example).toBe('55');
  });

  it.each(['anyOf', 'oneOf'])('shows an examples list placed next to %s', (key) => {
    const result = schemaProcessor(
      { [key]: [{ type: 'string' }, { type: 'null' }], examples: ['first', 'second'] },
      emptyDoc,
    );
    expect(result.type).toBe('string or null');
    expect(result.example).toBe('"first"');
    expect(result.otherExamples).toEqual(['"second"']);
  });

  it('shows an examples list placed next to a discriminator with its variants', () => {
    const doc = makeDocument({
      Cat: { type: 'object', properties: { kind: { type: 'string' } } },
      Dog: { type: 'object', properties: { kind: { type: 'string' } } },
    });
    const result = schemaProcessor(
      {
        oneOf: [{ $ref: '#/components/schemas/Cat' }, { $ref: '#/components/schemas/Dog' }],
        discriminator: { propertyName: 'kind' },
        examples: [{ kind: 'Cat' }, { kind: 'Dog' }],
      },
      doc,
    );
    expect(result.example).toEqual({ kind: 'Cat' });
    expect(result.otherExamples).toEqual([{ kind: 'Dog' }]);
  });

  it('shows named examples placed next to anyOf', () => {
    const result = schemaProcessor(
      {
        anyOf: [{ type: 'string' }, { type: 'null' }],
        examples: { short: { summary: 'Short', value: 'a' } },
      },
      emptyDoc,
      { exampleSerializer: (value) => `q=${value}` },
    );
    expect(result.examples).toEqual({ short: { summary: 'Short', value: 'q=a' } });
  });

  it('leaves the examples list of a single variant off the field', () => {
    const result = schemaProcessor(
      { anyOf: [{ type: 'string', examples: ['a'] }, { type: 'null' }] },
      emptyDoc,
    );
    expect(result.example).toBeUndefined();
    expect(result.otherExamples).toBeUndefined();
  });

  it('keeps an example given by the parent apart from the list of a recursive schema', () => {
    const doc = makeDocument({
      Json: {
        anyOf: [
          { type: 'string' },
          { type: 'object', additionalProperties: { $ref: '#/components/schemas/Json' } },
        ],
        examples: ['a', 'b'],
      },
    });
    const value = { $ref: '#/components/schemas/Json' };
    const { properties = {} } = schemaProcessor(
      {
        type: 'object',
        properties: { first: value, second: value, third: value },
        example: { second: 'own' },
      },
      doc,
    );
    expect(properties['first'].otherExamples).toEqual(['"b"']);
    expect(properties['second'].example).toBe('"own"');
    expect(properties['second'].otherExamples).toBeUndefined();
    expect(properties['third'].otherExamples).toEqual(['"b"']);
  });

  it('keeps a named example description given as a string or parsed into a Markdown tree', () => {
    const parsed = {
      $$mdtype: 'Tag',
      name: 'p',
      attributes: {},
      children: ['Sends it to review first.'],
    };
    const result = schemaProcessor(
      {
        type: 'string',
        examples: {
          parsed: { value: 'manual', description: parsed },
          plain: { value: 'auto', description: 'Review first.' },
        },
      },
      emptyDoc,
    );
    expect(result.examples?.parsed?.description).toEqual(parsed);
    expect(result.examples?.plain?.description).toBe('Review first.');
  });
});
