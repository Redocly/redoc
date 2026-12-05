import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';
import { MemoryRouter } from 'react-router';

import type { ItemContentNode } from '../../../../types/content.js';
import type { ApiStore } from '../../../../types/store.js';

import { globalStoreAtom } from '../../../../jotai/store.js';
import { nodeTypes, schemaKind } from '../../../../types/common.js';
import { normalizeOptions } from '../../../../options/normalizeOptions.js';
import { ParametersSection } from '../ParametersSection.js';
import { SchemaView } from '../../../Schema/SchemaView.js';
import { DiscriminatorPropertyRow } from '../../../Schema/views/DiscriminatorPropertyRow.js';

describe('x-extensible-enum rendering', () => {
  it('labels the values and does not repeat them as an extension', () => {
    const jotaiStore = createStore();
    const options = normalizeOptions({
      specType: 'openapi',
      downloadUrls: [],
      metadata: {},
      maxDisplayedEnumValues: 10,
      basePath: '',
      showExtensions: true,
    });
    const store: ApiStore = {
      schemaStore: {
        'schema-1': {
          id: 'schema-1',
          kind: schemaKind.JSON_SCHEMA,
          data: { type: 'string', 'x-extensible-enum': ['parcel', 'letter'] },
        },
      },
      exampleStore: {},
      securitySchemeStore: {},
    };
    jotaiStore.set(globalStoreAtom, { items: [], store, options });

    const node: ItemContentNode = {
      nodeType: nodeTypes.ITEM,
      variant: 'query',
      parameters: [{ name: 'method', in: 'query', schemaId: 'schema-1' }],
    };

    const { getByText, queryByText } = render(
      <MemoryRouter>
        <JotaiProvider store={jotaiStore}>
          <ParametersSection node={node} />
        </JotaiProvider>
      </MemoryRouter>,
    );

    expect(getByText('Extensible enum:')).toBeTruthy();
    expect(getByText('"parcel"')).toBeTruthy();
    expect(queryByText('extensible-enum:')).toBeNull();
  });
});

const open = { type: 'string', 'x-extensible-enum': ['parcel', 'letter'] };

describe('x-extensible-enum labels in other schema views', () => {
  it.each([
    ['a primitive schema', open],
    ['a oneOf option', { oneOf: [open, { type: 'integer' }] }],
  ])('labels the values of %s', (_case, schema) => {
    const jotaiStore = createStore();
    const options = normalizeOptions({
      specType: 'openapi',
      downloadUrls: [],
      metadata: {},
      maxDisplayedEnumValues: 10,
      basePath: '',
    });
    jotaiStore.set(globalStoreAtom, {
      items: [],
      store: { schemaStore: {}, exampleStore: {}, securitySchemeStore: {} },
      options,
    });

    const { getByText } = render(
      <MemoryRouter>
        <JotaiProvider store={jotaiStore}>
          <SchemaView schema={schema} level={1} />
        </JotaiProvider>
      </MemoryRouter>,
    );

    expect(getByText('Extensible enum:')).toBeTruthy();
  });
});

describe('x-extensible-enum on a discriminator property row', () => {
  it('labels the values', () => {
    const jotaiStore = createStore();
    const options = normalizeOptions({
      specType: 'openapi',
      downloadUrls: [],
      metadata: {},
      maxDisplayedEnumValues: 10,
      basePath: '',
    });
    jotaiStore.set(globalStoreAtom, {
      items: [],
      store: { schemaStore: {}, exampleStore: {}, securitySchemeStore: {} },
      options,
    });

    const { getByText } = render(
      <MemoryRouter>
        <JotaiProvider store={jotaiStore}>
          <DiscriminatorPropertyRow
            fieldName="kind"
            property={{ type: 'string', enum: ['parcel', 'letter'], isExtensibleEnum: true }}
            isFirst
            optionEntries={[['parcel', { isDeprecated: false, isDefaultMapping: false }]]}
            fieldParentsName={[]}
            activeIdx={0}
            onSelect={() => {}}
          />
        </JotaiProvider>
      </MemoryRouter>,
    );

    expect(getByText('Extensible enum:')).toBeTruthy();
  });
});
