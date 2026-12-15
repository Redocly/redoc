import { describe, expect, it } from 'vitest';
import { render, type RenderResult } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { MemoryRouter } from 'react-router';

import { type GlobalStoreAtom, globalStoreAtom } from '../../../../jotai/store.js';
import type { PropertyType, Document, SchemaNode } from '../../../../types/schema.js';

import { normalizeOptions } from '../../../../options/normalizeOptions.js';
import { schemaProcessor } from '../../../../services/schema/schemaProcessor.js';
import { MarkdownAdapterProvider } from '../../../../contexts/markdownAdapter.js';
import { createMarkdocAdapter } from '../../../markdoc/markdocAdapter.js';
import { ArrayRenderer } from '../ArrayRenderer.js';

const emptyDoc = {
  openapi: '3.1.0',
  info: { title: '', version: '1.0' },
  paths: {},
  components: { schemas: {} },
} as Document;

const emptyStore = {
  schemaStore: {},
  exampleStore: {},
  securitySchemeStore: {},
} as GlobalStoreAtom['store'];

function renderArray(
  property: PropertyType,
  fieldParentsName: string[],
  showExtensions = false,
  level = 2,
): RenderResult {
  const jotaiStore = createStore();
  const options = normalizeOptions({
    specType: 'openapi',
    downloadUrls: [],
    metadata: {},
    basePath: '',
    schemasExpansionLevel: 10,
    showExtensions,
  });
  jotaiStore.set(globalStoreAtom, {
    items: [],
    store: emptyStore,
    options,
  });

  return render(
    <MemoryRouter>
      <Provider store={jotaiStore}>
        <MarkdownAdapterProvider value={createMarkdocAdapter()}>
          <ArrayRenderer property={property} level={level} fieldParentsName={fieldParentsName} />
        </MarkdownAdapterProvider>
      </Provider>
    </MemoryRouter>,
  );
}

function process(schema: SchemaNode): PropertyType {
  return schemaProcessor(schema, emptyDoc);
}

describe('ArrayRenderer — documented primitive items row', () => {
  it('renders documented primitive items as an `owners.[i]` row without the [] marker', () => {
    const property = process({
      type: 'array',
      minItems: 1,
      maxItems: 20,
      description: 'Description for property.',
      items: {
        type: 'string',
        maxLength: 256,
        pattern: '^\\S+@\\S+$',
        description: 'Sibling description for items.',
        example: 'kuku.test',
        'x-original-ref': '#/components/schemas/AclGroup',
      },
    });

    const { container, getByText } = renderArray(property, ['owners']);

    expect(container.textContent?.includes('owners.\u200B[i]')).toBe(true);
    expect(container.textContent?.includes('owners[]')).toBe(false);
    expect(getByText('string, <= 256 characters')).toBeInTheDocument();
    expect(getByText(/AclGroup/)).toBeInTheDocument();
    expect(getByText('Sibling description for items.')).toBeInTheDocument();
    expect(getByText('"kuku.test"')).toBeInTheDocument();
  });

  it('renders the nested array own row with its type and constraints', () => {
    const property = process({
      type: 'array',
      maxItems: 5,
      items: {
        type: 'array',
        maxItems: 10,
        items: {
          type: 'string',
          maxLength: 64,
          pattern: '^[0-9a-f-]+$',
          description: 'Inner primitive item description.',
        },
      },
    });

    const { container, getByText } = renderArray(property, ['matrix']);

    // the middle array keeps its own row instead of being skipped
    expect(container.textContent?.includes('matrix.\u200B[i]')).toBe(true);
    expect(getByText('array of strings, <= 10 items')).toBeInTheDocument();
    // the documented inner items render one level deeper
    expect(container.textContent?.includes('matrix.\u200B[i].\u200B[i]')).toBe(true);
    expect(getByText('string, <= 64 characters')).toBeInTheDocument();
    expect(getByText('Inner primitive item description.')).toBeInTheDocument();
  });

  it('indexes tuple rows on the parent name without the [] marker', () => {
    const property = process({
      type: 'array',
      example: ['data.default.owners@opendes.testing.slb.com'],
      prefixItems: [
        { type: 'string', description: 'Sibling description for items 111.' },
        { type: 'number', description: 'Description for second item. 222.' },
      ],
      items: { type: 'string', description: 'Description for additional items.' },
    });

    const { container, getByText } = renderArray(property, ['owners']);

    expect(container.textContent?.includes('owners.\u200B[0]')).toBe(true);
    expect(container.textContent?.includes('owners.\u200B[1]')).toBe(true);
    expect(container.textContent?.includes('owners.\u200B[2...]')).toBe(true);
    expect(container.textContent?.includes('owners[]')).toBe(false);
    expect(getByText('Sibling description for items 111.')).toBeInTheDocument();
    // the tuple example is distributed to the item rows
    expect(getByText('"data.default.owners@opendes.testing.slb.com"')).toBeInTheDocument();
  });
});

describe('ArrayRenderer — object items', () => {
  const property = process({
    type: 'array',
    items: {
      type: 'object',
      description: 'An article.',
      'x-cross-validation': 'publishDate < endDate',
      properties: { title: { type: 'string' } },
    },
  });

  it('shows the extensions of an object item with its description when showExtensions is on', () => {
    const { getByText } = renderArray(property, ['articles'], true);

    expect(getByText('An article.')).toBeInTheDocument();
    expect(getByText('cross-validation')).toBeInTheDocument();
    expect(getByText('publishDate < endDate')).toBeInTheDocument();
  });

  it('hides the extensions of an object item when showExtensions is off', () => {
    const { queryByText } = renderArray(property, ['articles']);

    expect(queryByText('publishDate < endDate')).toBeNull();
  });
});

describe('ArrayRenderer — oneOf items', () => {
  const dog = { title: 'Dog', type: 'object', properties: { bark: { type: 'string' } } };
  const nullableCat = {
    title: 'Cat',
    type: ['object', 'null'],
    properties: { meow: { type: 'string' } },
  };

  it.each([1, 2])('shows that the selected object option can be null at level %i', (level) => {
    const property = process({ type: 'array', items: { oneOf: [nullableCat, dog] } });
    const { getByText } = renderArray(property, ['pets'], false, level);
    expect(getByText('object or null')).toBeTruthy();
  });

  it('shows no type label for a non-nullable object option', () => {
    const property = process({ type: 'array', items: { oneOf: [dog, nullableCat] } });
    const { queryByText } = renderArray(property, ['pets'], false, 1);
    expect(queryByText('object')).toBeNull();
    expect(queryByText('object or null')).toBeNull();
  });
});
