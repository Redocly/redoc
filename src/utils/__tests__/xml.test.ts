import { describe, expect, it } from 'vitest';

import { jsonToXml } from '../xml.js';

describe('jsonToXml', () => {
  it('wraps a flat object in a <root> element', () => {
    const xml = jsonToXml({ name: 'Mona', count: 5 });

    expect(xml).toContain('<root>');
    expect(xml).toContain('<name>Mona</name>');
    expect(xml).toContain('<count>5</count>');
    expect(xml).toContain('</root>');
  });

  it('renders compact XML on one line', () => {
    expect(
      jsonToXml({ title: 'Resume', year: 2026 }, { rootName: 'metadata', compact: true }),
    ).toBe('<metadata><title>Resume</title><year>2026</year></metadata>');
  });

  it('does not wrap top-level arrays in <root>', () => {
    const xml = jsonToXml([{ item: 'one' }, { item: 'two' }]);

    expect(xml).not.toContain('<root>');
    expect(xml).toContain('<item>one</item>');
    expect(xml).toContain('<item>two</item>');
  });

  it('renders #cdata properties as CDATA sections', () => {
    const xml = jsonToXml({
      Documentation: {
        '#cdata': '<html><head><title>Docs</title></head></html>',
      },
    });

    expect(xml).toContain('<![CDATA[');
    expect(xml).toContain('<html><head><title>Docs</title></head></html>');
    expect(xml).toContain(']]>');
    expect(jsonToXml({ '#cdata': 'a <b>' }, { rootName: 'note', compact: true })).toBe(
      '<note><![CDATA[a <b>]]></note>',
    );
  });

  it('returns an empty string for null or undefined', () => {
    expect(jsonToXml(null)).toBe('');
    expect(jsonToXml(undefined)).toBe('');
  });

  it('returns the string representation of primitive values as-is', () => {
    expect(jsonToXml('hello')).toBe('hello');
    expect(jsonToXml(42)).toBe('42');
  });
});

describe('jsonToXml with a schema', () => {
  type Schema = Record<string, unknown>;
  const deepFreeze = <T>(node: T): T => {
    if (node && typeof node === 'object' && !Object.isFrozen(node)) {
      Object.freeze(node);
      Object.values(node).forEach(deepFreeze);
    }
    return node;
  };
  const document = deepFreeze({
    components: {
      schemas: {
        Record: { type: 'object', properties: { id: { type: 'integer' } } },
        Records: {
          type: 'array',
          xml: { wrapped: true },
          items: { $ref: '#/components/schemas/Record' },
          example: [{ id: 9 }, { id: 8 }],
        },
        Loop: {
          type: 'object',
          properties: {
            next: { $ref: '#/components/schemas/Loop' },
            tags: { type: 'array', xml: { wrapped: true }, items: { xml: { name: 'tag' } } },
          },
        },
      },
    },
  });
  const resolveSchema = (ref: string) =>
    ref.split('/').reduce<unknown>((node, key) => (node as Schema | undefined)?.[key], document) as
      | Schema
      | undefined;
  const xml = (value: unknown, schema: Schema, rootName?: string) =>
    jsonToXml(value, { schema, resolveSchema, rootName, compact: true });
  const records = { $ref: '#/components/schemas/Records' };

  it('renders the value as openapi-sampler renders an example of the schema', () => {
    expect(xml({ records: [{ id: 1 }, { id: 2 }] }, { properties: { records } })).toBe(
      '<root><records><Record><id>1</id></Record><Record><id>2</id></Record></records></root>',
    );
  });

  it('names the root element after the component of a root $ref, else root, unless rootName is set', () => {
    expect(xml([{ id: 1 }], records)).toBe('<Records><Record><id>1</id></Record></Records>');
    expect(xml({ id: 1 }, { properties: { id: { type: 'integer' } } })).toBe(
      '<root><id>1</id></root>',
    );
    expect(xml({ id: 1 }, { $ref: '#/components/schemas/Record' }, 'item')).toBe(
      '<item><id>1</id></item>',
    );
  });

  it('renders the value without the schema when a $ref does not resolve', () => {
    expect(xml({ id: 1 }, { $ref: '#/components/schemas/Missing' })).toBe(
      '<root><id>1</id></root>',
    );
  });

  it('follows a schema that leads back to itself without writing to the schemas it reads', () => {
    const schema = {
      properties: {
        loop: { $ref: '#/components/schemas/Loop' },
        tags: { $ref: '#/components/schemas/Loop/properties/tags' },
      },
    };

    expect(xml({ loop: { next: { tags: ['a'] } }, tags: ['b'] }, schema)).toBe(
      '<root><loop><next><tags><tag>a</tag></tags></next></loop><tags><tag>b</tag></tags></root>',
    );
  });
});
