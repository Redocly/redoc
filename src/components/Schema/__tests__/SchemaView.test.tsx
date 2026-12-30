import { describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';
import { MemoryRouter } from 'react-router';

import type { GlobalStoreAtom } from '../../../jotai/store.js';
import type { OpenAPISchema } from '../../../types/openapi.js';

import { globalStoreAtom } from '../../../jotai/store.js';
import { normalizeOptions } from '../../../options/normalizeOptions.js';
import { MarkdownAdapterProvider } from '../../../contexts/markdownAdapter.js';
import { createMarkdocAdapter } from '../../markdoc/markdocAdapter.js';
import { markdocParser } from '../../markdoc/markdocParser.js';
import { SchemaView } from '../SchemaView.js';
import type { Node } from '@redocly/markdoc';
import { useState, type ReactNode } from 'react';
import type { ApiDocsOptions } from '../../../types/options.js';

const emptyStore = {
  schemaStore: {},
  exampleStore: {},
  securitySchemeStore: {},
} as GlobalStoreAtom['store'];

function renderSchemaView(
  schema: OpenAPISchema,
  schemasExpansionLevel?: number | 'all',
  markdownAdapter = createMarkdocAdapter(),
  rootJsonPointer?: string,
  sortRequiredPropsFirst?: boolean,
): (next: OpenAPISchema, nextRootJsonPointer?: string) => void {
  const jotaiStore = createStore();
  const options = normalizeOptions({
    specType: 'openapi',
    downloadUrls: [],
    metadata: {},
    maxDisplayedEnumValues: 10,
    basePath: '',
    schemasExpansionLevel,
    sortRequiredPropsFirst,
    markdownParser: function (
      _: string,
      __?: Partial<Pick<ApiDocsOptions, 'sanitize'>>,
    ): Node | Node[] | undefined {
      throw new Error('Function not implemented.');
    },
  });
  jotaiStore.set(globalStoreAtom, {
    items: [],
    store: emptyStore,
    options,
  });

  const tree = (root: OpenAPISchema, pointer?: string) => (
    <MemoryRouter>
      <JotaiProvider store={jotaiStore}>
        <MarkdownAdapterProvider value={markdownAdapter}>
          <SchemaView schema={root} expandByDefault rootJsonPointer={pointer} />
        </MarkdownAdapterProvider>
      </JotaiProvider>
    </MemoryRouter>
  );
  const { rerender } = render(tree(schema, rootJsonPointer));
  return (next, nextRootJsonPointer) => rerender(tree(next, nextRootJsonPointer));
}

describe('SchemaView field examples', () => {
  it('shows every value of an examples list under the Examples label', () => {
    renderSchemaView({
      type: 'object',
      properties: { size: { type: 'string', examples: ['small', 'large'] } },
    });

    expect(screen.getByText('Examples:')).toBeTruthy();
    expect(screen.getByText('"small"')).toBeTruthy();
    expect(screen.getByText('"large"')).toBeTruthy();
    cleanup();
  });

  it('shows an examples list of one value under the Example label', () => {
    renderSchemaView({
      type: 'object',
      properties: { size: { type: 'string', examples: ['small'] } },
    });

    expect(screen.getByText('Example:')).toBeTruthy();
    expect(screen.queryByText('Examples:')).toBeNull();
    cleanup();
  });
});

describe('SchemaView default level', () => {
  it('renders the collapsible nesting chrome for a oneOf object variant without an explicit level', () => {
    // Sections that omit `level` (AsyncAPI messages, MCP tools, fields) must
    // render the same nesting chrome as sections passing `level={1}`.
    renderSchemaView({
      type: 'object',
      properties: {
        actor: {
          oneOf: [{ type: 'object', properties: { id: { type: 'string' } } }, { type: 'null' }],
        },
      },
    });

    expect(screen.getByText(/^show/i)).toBeInTheDocument();
  });
});

describe('SchemaView processed schema', () => {
  it('orders the properties of a schema object shared by two views by the option of each view', () => {
    const shared: OpenAPISchema = {
      type: 'object',
      required: ['alpha'],
      properties: { zeta: { type: 'string' }, alpha: { type: 'string' } },
    };
    const text = (): string => document.body.textContent ?? '';

    renderSchemaView(shared);
    expect(text().indexOf('zeta')).toBeLessThan(text().indexOf('alpha'));
    cleanup();

    renderSchemaView(shared, undefined, undefined, undefined, true);
    expect(text().indexOf('alpha')).toBeLessThan(text().indexOf('zeta'));
  });
});

describe('SchemaView single-element tuple arrays', () => {
  it('renders a single-element items-tuple array as a positional [0] entry', () => {
    renderSchemaView(
      {
        type: 'object',
        properties: {
          data: {
            type: 'array',
            items: [
              {
                type: 'object',
                properties: {
                  object: { type: 'string', const: 'api_function' },
                  status: { type: 'integer' },
                },
              },
            ],
            additionalItems: false,
            minItems: 1,
            maxItems: 1,
          },
        },
      },
      'all',
    );

    expect(screen.getByText('[0]')).toBeInTheDocument();
  });
});

describe('SchemaView boolean schemas', () => {
  it.each([true, false])('renders nothing for a %s root schema', (schema) => {
    expect(() => renderSchemaView(schema as unknown as OpenAPISchema)).not.toThrow();
  });

  it('labels a false property as no value allowed', () => {
    renderSchemaView({
      type: 'object',
      properties: { never: false, anything: true },
    } as unknown as OpenAPISchema);

    expect(screen.getByText('no value allowed')).toBeInTheDocument();
    expect(screen.getByText('any')).toBeInTheDocument();
  });
});

describe('SchemaView array root', () => {
  it('opens the items of a root array with a lowercase array bracket', () => {
    renderSchemaView({
      type: 'array',
      items: { type: 'object', properties: { name: { type: 'string' } } },
    });

    expect(screen.getByText('array [')).toBeInTheDocument();
  });
});

describe('SchemaView root description', () => {
  const DESCRIPTION = 'root-schema-description';

  it.each<[string, OpenAPISchema]>([
    [
      'object',
      { type: 'object', description: DESCRIPTION, properties: { id: { type: 'string' } } },
    ],
    ['array', { type: 'array', description: DESCRIPTION, items: { type: 'string' } }],
    [
      'array of objects',
      {
        type: 'array',
        description: DESCRIPTION,
        items: { type: 'object', properties: { id: { type: 'string' } } },
      },
    ],
    ['primitive', { type: 'string', description: DESCRIPTION }],
    [
      'oneOf',
      {
        description: DESCRIPTION,
        oneOf: [
          { type: 'object', properties: { a: { type: 'string' } } },
          { type: 'object', properties: { b: { type: 'string' } } },
        ],
      },
    ],
    [
      'oneOf with properties',
      {
        description: DESCRIPTION,
        properties: { id: { type: 'string' } },
        oneOf: [
          { type: 'object', properties: { a: { type: 'string' } } },
          { type: 'object', properties: { b: { type: 'string' } } },
        ],
      },
    ],
  ])('renders the description of a(n) %s root exactly once', (_, schema) => {
    renderSchemaView(schema);

    expect(screen.getAllByText(DESCRIPTION)).toHaveLength(1);
  });

  it.each<[string, (description: unknown) => unknown]>([
    [
      'the root',
      (description) => ({ type: 'object', description, properties: { id: { type: 'string' } } }),
    ],
    [
      'an array item',
      (description) => ({
        type: 'array',
        items: { type: 'object', description, properties: { id: { type: 'string' } } },
      }),
    ],
    [
      'a field',
      (description) => ({ type: 'object', properties: { id: { type: 'string', description } } }),
    ],
  ])(
    'remounts a pre-parsed description of %s when the root schema switches',
    (_, withDescription) => {
      function City({ name }: { name: string }) {
        const [shown] = useState(name);
        return <i>{shown}</i>;
      }
      const adapter = createMarkdocAdapter({
        tags: {
          city: { render: 'City', selfClosing: true, attributes: { name: { type: String } } },
        },
        components: { City },
      });
      const withCity = (name: string) =>
        withDescription(markdocParser(`{% city name="${name}" /%}`)) as OpenAPISchema;

      const switchTo = renderSchemaView(withCity('Paris'), 'all', adapter, '#/a');
      switchTo(withCity('Sydney'), '#/b');

      expect(screen.getByText('Sydney')).toBeInTheDocument();
    },
  );

  it('renders a Markdoc description with the host tags', () => {
    const adapter = createMarkdocAdapter({
      tags: { note: { render: 'Note', children: ['paragraph'] } },
      components: { Note: ({ children }: { children: ReactNode }) => <aside>{children}</aside> },
    });
    renderSchemaView(
      {
        type: 'object',
        description: 'Plain **bold** text.\n\n{% note %}\nInside a tag.\n{% /note %}',
        properties: { id: { type: 'string' } },
      },
      undefined,
      adapter,
    );

    expect(screen.getByText('bold').tagName).toBe('STRONG');
    expect(screen.getByText('Inside a tag.').closest('aside')).toBeInTheDocument();
  });
});

describe('SchemaView root external docs', () => {
  const externalDocs = {
    description: 'RFC 7807 (Problem Details for HTTP APIs)',
    url: 'https://tools.ietf.org/html/rfc7807',
  };

  it.each<[string, OpenAPISchema]>([
    ['object', { type: 'object', externalDocs, properties: { title: { type: 'string' } } }],
    ['array', { type: 'array', externalDocs, items: { type: 'string' } }],
    ['primitive', { type: 'string', externalDocs }],
  ])('renders the external docs link of a(n) %s root exactly once', (_, schema) => {
    renderSchemaView(schema);

    const links = screen.getAllByRole('link', { name: externalDocs.description });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', externalDocs.url);
  });

  it.each<[string, OpenAPISchema, string]>([
    [
      'object',
      {
        type: 'object',
        description: 'Root description',
        externalDocs,
        properties: { title: { type: 'string' } },
      },
      'title',
    ],
    [
      'primitive',
      { type: 'string', description: 'Root description', externalDocs, enum: ['e1', 'e2'] },
      '"e1"',
    ],
  ])(
    'renders the external docs link of a(n) %s root between its description and its content',
    (_, schema, content) => {
      renderSchemaView(schema);

      const link = screen.getByRole('link', { name: externalDocs.description });
      const follows = (first: Element, second: Element): boolean =>
        Boolean(first.compareDocumentPosition(second) & first.DOCUMENT_POSITION_FOLLOWING);
      expect(follows(screen.getByText('Root description'), link)).toBe(true);
      expect(follows(link, screen.getByText(content))).toBe(true);
    },
  );
});

describe('SchemaView external docs of composed schemas and array items', () => {
  const externalDocs = { description: 'Schema docs', url: 'https://example.com/docs' };
  const object: OpenAPISchema = { type: 'object', properties: { id: { type: 'string' } } };
  const variants: OpenAPISchema[] = [{ type: 'string' }, object];
  const discriminated: OpenAPISchema = {
    type: 'object',
    externalDocs,
    discriminator: { propertyName: 'kind' },
    oneOf: [
      { title: 'Cat', type: 'object', properties: { kind: { type: 'string' } } },
      { title: 'Dog', type: 'object', properties: { kind: { type: 'string' } } },
    ],
  };
  const field = (schema: OpenAPISchema): OpenAPISchema => ({
    type: 'object',
    properties: { field: schema },
  });

  it.each<[string, OpenAPISchema]>([
    ['oneOf root', { externalDocs, oneOf: variants }],
    ['anyOf root', { externalDocs, anyOf: variants }],
    ['discriminator root', discriminated],
    ['oneOf field', field({ externalDocs, oneOf: variants })],
    ['anyOf field', field({ externalDocs, anyOf: variants })],
    ['discriminator field', field(discriminated)],
    ['oneOf nested in a oneOf variant', { externalDocs, oneOf: [{ oneOf: variants }, object] }],
    ['object items of a root array', { type: 'array', items: { ...object, externalDocs } }],
    [
      'object items of an array field',
      field({ type: 'array', items: { ...object, externalDocs } }),
    ],
    ['oneOf items', { type: 'array', items: { externalDocs, oneOf: variants } }],
    [
      'oneOf items of an array field',
      field({ type: 'array', items: { externalDocs, oneOf: variants } }),
    ],
    ['discriminator items', { type: 'array', items: discriminated }],
    ['array items', { type: 'array', items: { type: 'array', externalDocs, items: object } }],
    [
      'discriminator property',
      {
        type: 'object',
        discriminator: { propertyName: 'kind' },
        properties: { kind: { type: 'string', externalDocs } },
        oneOf: [
          { title: 'Cat', type: 'object', properties: { name: { type: 'string' } } },
          { title: 'Dog', type: 'object', properties: { name: { type: 'string' } } },
        ],
      },
    ],
  ])('renders the external docs link of %s exactly once', (_, schema) => {
    renderSchemaView(schema, 'all');

    const links = screen.getAllByText(externalDocs.description);
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', externalDocs.url);
  });
});

describe('SchemaView oneOf variant external docs', () => {
  const hostDocs = { description: 'Host docs', url: 'https://example.com/host' };
  const variantDocs = { description: 'Variant docs', url: 'https://example.com/variant' };
  const object: OpenAPISchema = { type: 'object', properties: { id: { type: 'string' } } };
  const linkTexts = (): (string | null)[] =>
    screen.getAllByText(/ docs$/).map((link) => link.textContent);

  it.each<[string, OpenAPISchema, string[]]>([
    [
      'the selected primitive variant',
      { oneOf: [{ type: 'string', externalDocs: variantDocs }, object] },
      ['Variant docs'],
    ],
    [
      'the selected object variant',
      { anyOf: [{ ...object, externalDocs: variantDocs }, { type: 'string' }] },
      ['Variant docs'],
    ],
    [
      'the schema, then the selected variant',
      { externalDocs: hostDocs, oneOf: [{ ...object, externalDocs: variantDocs }] },
      ['Host docs', 'Variant docs'],
    ],
    [
      'the schema once when the variant repeats its link',
      { externalDocs: hostDocs, oneOf: [{ ...object, externalDocs: hostDocs }] },
      ['Host docs'],
    ],
    [
      'a variant that is itself a oneOf once',
      { oneOf: [{ externalDocs: variantDocs, oneOf: [object, { type: 'string' }] }, object] },
      ['Variant docs'],
    ],
    [
      'the schema once for if / then / else branches',
      {
        type: 'object',
        externalDocs: hostDocs,
        if: { properties: { id: { const: 'a' } } },
        then: { properties: { a: { type: 'string' } } },
        else: { properties: { b: { type: 'string' } } },
      },
      ['Host docs'],
    ],
    [
      'no link of a variant that is not selected',
      { oneOf: [object, { type: 'string', externalDocs: variantDocs }] },
      [],
    ],
  ])('renders the external docs link of %s', (_, schema, expected) => {
    renderSchemaView({ type: 'object', properties: { field: schema } }, 'all');

    expect(expected.length ? linkTexts() : screen.queryAllByText(/ docs$/)).toEqual(expected);
  });
});

describe('SchemaView array item description', () => {
  const ITEM = 'array-item-description';
  const object = { type: 'object', description: ITEM, properties: { id: { type: 'string' } } };

  it.each<[string, OpenAPISchema]>([
    ['an object item at the root', { type: 'array', description: 'list', items: object }],
    [
      'an object item of a nested array field',
      {
        type: 'object',
        properties: { list: { type: 'array', description: 'list', items: object } },
      },
    ],
    [
      'a primitive array item at the root',
      { type: 'array', items: { type: 'array', description: ITEM, items: { type: 'string' } } },
    ],
    [
      'an array item of objects at the root',
      {
        type: 'array',
        items: {
          type: 'array',
          description: ITEM,
          items: { type: 'object', properties: { id: { type: 'string' } } },
        },
      },
    ],
    ['a primitive item', { type: 'array', items: { type: 'string', description: ITEM } }],
    [
      'a tuple item',
      { type: 'array', prefixItems: [{ type: 'string', description: ITEM }, { type: 'integer' }] },
    ],
    [
      'a oneOf item',
      {
        type: 'array',
        items: {
          description: ITEM,
          oneOf: [
            { type: 'object', properties: { a: { type: 'string' } } },
            { type: 'object', properties: { b: { type: 'string' } } },
          ],
        },
      },
    ],
  ] as [string, OpenAPISchema][])('renders the description of %s exactly once', (_, schema) => {
    renderSchemaView(schema, 'all');

    expect(screen.getAllByText(ITEM)).toHaveLength(1);
  });
});

describe('SchemaView discriminator description', () => {
  const DESCRIPTION = 'discriminator-description';
  const pet = {
    type: 'object',
    description: DESCRIPTION,
    properties: { kind: { type: 'string' } },
    required: ['kind'],
    discriminator: { propertyName: 'kind' },
    oneOf: [
      {
        title: 'Cat',
        type: 'object',
        properties: { kind: { type: 'string', enum: ['cat'] }, meow: { type: 'boolean' } },
      },
      {
        title: 'Dog',
        type: 'object',
        properties: { kind: { type: 'string', enum: ['dog'] }, bark: { type: 'boolean' } },
      },
    ],
  };

  it.each<[string, OpenAPISchema]>([
    ['a discriminator root', pet as OpenAPISchema],
    ['a discriminator field', { type: 'object', properties: { pet } } as OpenAPISchema],
    ['a discriminator array item', { type: 'array', items: pet } as OpenAPISchema],
  ])('renders the description of %s exactly once', (_, schema) => {
    renderSchemaView(schema, 'all');

    expect(screen.getAllByText(DESCRIPTION)).toHaveLength(1);
  });
});

describe('SchemaView oneOf variant description', () => {
  const PARENT = 'oneof-parent-description';
  const VARIANT = 'oneof-variant-description';
  const object = (name: string) => ({ type: 'object', properties: { [name]: { type: 'string' } } });
  const payment = {
    description: PARENT,
    oneOf: [
      { title: 'Card', description: VARIANT, ...object('number') },
      { title: 'Transfer', ...object('iban') },
    ],
  };

  it.each<[string, OpenAPISchema]>([
    ['a root', payment],
    ['a field', { type: 'object', properties: { payment } }],
    [
      'a variant that is itself a oneOf',
      {
        description: PARENT,
        oneOf: [
          { title: 'Card', description: VARIANT, oneOf: [object('a'), object('b')] },
          { title: 'Transfer', ...object('iban') },
        ],
      },
    ],
  ])('shows the parent and the selected variant description once each on %s', (_, schema) => {
    renderSchemaView(schema, 'all');

    expect(screen.getAllByText(PARENT)).toHaveLength(1);
    expect(screen.getAllByText(VARIANT)).toHaveLength(1);
  });

  it('shows a variant description that repeats the parent once', () => {
    renderSchemaView({
      description: PARENT,
      oneOf: [{ title: 'Card', description: PARENT, ...object('number') }, object('iban')],
    });

    expect(screen.getAllByText(PARENT)).toHaveLength(1);
  });
});

describe('SchemaView translate markers', () => {
  it('marks the names and values a request uses translate="no", and leaves types, patterns and descriptions translatable', () => {
    renderSchemaView({
      type: 'object',
      properties: {
        status: {
          type: 'string',
          description: 'Current state of the pet.',
          enum: ['available', 'sold'],
          default: 'available',
          pattern: '^[a-z]+$',
        },
        kind: { type: 'string', const: 'pet' },
      },
    });

    expect(screen.getByText('status')).toHaveAttribute('translate', 'no');
    for (const value of screen.getAllByText(/available|sold/)) {
      expect(value).toHaveAttribute('translate', 'no');
    }
    expect(screen.getByText('"pet"')).toHaveAttribute('translate', 'no');
    const translatable = [
      screen.getByText('^[a-z]+$'),
      screen.getByText('Current state of the pet.'),
      ...screen.getAllByText('string'),
    ];
    for (const element of translatable) {
      expect(element.closest('[translate]')).toBeNull();
    }
  });
});

describe('SchemaView patterns of one allOf', () => {
  const allOf = [
    { type: 'string', description: 'first', pattern: '_session_id=' },
    { type: 'string', description: 'second', pattern: '_tracking_id=' },
  ];
  const rowTexts = () =>
    screen.getAllByRole('row').map((row) => [...row.children].map((cell) => cell.textContent));

  it.each([
    ['a root schema', { allOf }],
    ['a property', { type: 'object', properties: { cookie: { allOf } } }],
  ])('shows each pattern next to its description for %s', (_, schema) => {
    renderSchemaView(schema);

    expect(rowTexts()).toEqual([
      ['Pattern', 'Description'],
      ['_session_id=', 'first'],
      ['_tracking_id=', 'second'],
    ]);
  });
});
