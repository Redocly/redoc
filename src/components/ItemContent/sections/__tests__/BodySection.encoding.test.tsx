import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import '@testing-library/jest-dom/vitest';

import type { ContainerNode, ItemContentNode } from '../../../../types/content.js';
import type { OpenAPIDefinition } from '../../../../types/openapi.js';
import type { ApiItem } from '../../../../types/store.js';

import { buildItems } from '../../../../adapters/build.js';
import { MarkdownAdapterProvider } from '../../../../contexts/markdownAdapter.js';
import { CallbackScopeContext, ItemIdContext } from '../../../../hooks/useDeepLinkSection.js';
import { activeMediaTypeAtom } from '../../../../jotai/app.js';
import { globalStoreAtom } from '../../../../jotai/store.js';
import { normalizeOptions } from '../../../../options/normalizeOptions.js';
import { createMarkdocAdapter } from '../../../markdoc/markdocAdapter.js';
import { markdocParser } from '../../../markdoc/markdocParser.js';
import { SectionHeader } from '../../SectionHeader.js';
import { BodySection } from '../BodySection.js';

type Content = Record<string, unknown>;

const options = { specType: 'openapi' as const, downloadUrls: [], metadata: {} };

const components = {
  headers: {
    Disposition: {
      description: 'Names the uploaded file',
      required: true,
      schema: { type: 'string' },
    },
  },
  schemas: {
    Upload: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary' },
        details: { type: 'object', properties: { file: { type: 'string' } } },
        note: { type: 'string' },
      },
    },
  },
};

const upload = { $ref: '#/components/schemas/Upload' };

async function renderBodies(
  bodies: Record<string, Content>,
  { scope, schemasExpansionLevel }: { scope?: string; schemasExpansionLevel?: 'all' } = {},
) {
  const document = {
    openapi: '3.1.0',
    info: { title: 'Uploads', version: '1.0.0' },
    paths: Object.fromEntries(
      Object.entries(bodies).map(([operationId, content]) => [
        `/${operationId}`,
        { post: { operationId, requestBody: { content }, responses: {} } },
      ]),
    ),
    components,
  } as unknown as OpenAPIDefinition;
  const { items, store } = await buildItems({
    type: 'openapi',
    document,
    basePath: '/',
    options,
    markdownParser: markdocParser,
  });

  const jotaiStore = createStore();
  jotaiStore.set(globalStoreAtom, {
    items,
    store,
    options: {
      ...normalizeOptions({ ...options, schemasExpansionLevel }),
      markdownParser: markdocParser,
    },
  });
  const view = render(
    <MemoryRouter>
      <JotaiProvider store={jotaiStore}>
        <MarkdownAdapterProvider value={createMarkdocAdapter()}>
          {Object.keys(bodies).map((operationId) => (
            <ItemIdContext.Provider key={operationId} value={`/${operationId}`}>
              <section data-operation={operationId}>
                <CallbackScopeContext.Provider value={scope}>
                  <SectionHeader label="Request" deepLink="" suffix="request" />
                  <BodySection node={bodyNodeOf(items, operationId)} />
                </CallbackScopeContext.Provider>
              </section>
            </ItemIdContext.Provider>
          ))}
        </MarkdownAdapterProvider>
      </JotaiProvider>
    </MemoryRouter>,
  );
  const row = (name: string, operationId = Object.keys(bodies)[0]): HTMLElement => {
    const rows = view.container.querySelectorAll<HTMLElement>(
      `[data-operation="${operationId}"] .schema-property-item`,
    );
    const found = [...rows].find(
      (element) => element.querySelector('.schema-name')?.textContent === name,
    );
    if (!found) throw new Error(`No row for ${name}`);
    return found;
  };
  return { ...view, row, jotaiStore };
}

function bodyNodeOf(items: ApiItem[], operationId: string): ItemContentNode {
  const flat = items.flatMap((item) => [item, ...(item.items ?? [])]);
  const operation = flat.find((item) => item.link?.toLowerCase().endsWith(operationId));
  const node = (operation?.content?.children ?? [])
    .flatMap((section) => (section as ContainerNode).children ?? [])
    .find((child) => 'variant' in child && child.variant === 'body');
  if (!node) throw new Error(`No body for ${operationId}`);
  return node as ItemContentNode;
}

const form = (encoding?: Content, schema: Content = upload): Content => ({
  'multipart/form-data': { schema, ...(encoding && { encoding }) },
});

describe('encoding of request body fields', () => {
  it('shows the content type of a field', async () => {
    const { row } = await renderBodies({
      one: form({ file: { contentType: 'image/png' } }),
    });

    expect(row('file')).toHaveTextContent('Content type:image/png');
    expect(row('file')).not.toHaveTextContent(/header/i);
  });

  it('shows the content type on the line of the field name, before the required mark', async () => {
    const schema = { type: 'object', required: ['file'], properties: { file: { type: 'string' } } };
    const { row } = await renderBodies({
      one: form({ file: { contentType: 'image/png' } }, schema),
    });

    const nameLine = row('file').querySelector('.schema-name')?.parentElement?.parentElement;
    expect(nameLine).toHaveTextContent(/^filestringContent type:image\/pngrequired$/);
  });

  it('names the content types only for screen readers', async () => {
    const { getByText } = await renderBodies({ one: form({ file: { contentType: 'image/png' } }) });

    expect(getByText('Content type:')).toHaveStyle({ position: 'absolute', width: '1px' });
  });

  it('lists several content types in a dropdown', async () => {
    const { row } = await renderBodies({
      one: form({ file: { contentType: 'image/png, image/jpeg' } }),
    });
    expect(row('file')).toHaveTextContent(/Content type:image\/png$/);

    fireEvent.click(within(row('file')).getByRole('button', { name: 'image/png' }));
    const types = screen.getAllByRole('menuitem').map((item) => item.textContent);
    expect(types).toEqual(['image/png', 'image/jpeg']);

    fireEvent.click(screen.getByRole('menuitem', { name: 'image/jpeg' }));
    expect(row('file')).toHaveTextContent(/Content type:image\/jpeg$/);
  });

  it('offers only concrete types, and lists the wildcard types as text', async () => {
    const { row } = await renderBodies({
      one: form({ file: { contentType: 'image/*, image/png, image/webp' } }),
    });
    expect(row('file')).toHaveTextContent(/Content type:image\/pngimage\/\*$/);

    fireEvent.click(within(row('file')).getByRole('button', { name: 'image/png' }));
    const types = screen.getAllByRole('menuitem').map((item) => item.textContent);
    expect(types).toEqual(['image/png', 'image/webp']);
  });

  it.each(['image/*, image/png', 'image/*, text/*'])(
    'shows %s as text, because it offers no choice of a concrete type',
    async (contentType) => {
      const { row } = await renderBodies({ one: form({ file: { contentType } }) });

      expect(row('file')).toHaveTextContent(`Content type:${contentType}`);
      expect(within(row('file')).queryByRole('button')).not.toBeInTheDocument();
    },
  );

  it.each(['multipart/form-data', 'application/x-www-form-urlencoded'])(
    'ignores a content type that is not a string in %s',
    async (mediaType) => {
      const { row } = await renderBodies({
        one: { [mediaType]: { schema: upload, encoding: { file: { contentType: 42 } } } },
      });

      expect(row('file')).not.toHaveTextContent('Content type');
    },
  );

  it('shows headers without a content type, and resolves a $ref header', async () => {
    const { row } = await renderBodies({
      one: form({
        file: {
          headers: {
            'content-disposition': { $ref: '#/components/headers/Disposition' },
            'X-Checksum': { description: 'SHA-256 of the file', schema: { type: 'string' } },
          },
        },
      }),
    });

    expect(row('file')).not.toHaveTextContent('Content type');
    expect(row('file').querySelector('.schema-property-item')).toBeNull();

    const toggle = within(row('file')).getByRole('button', { name: 'Show 2 headers' });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveTextContent('Headers');
    expect(row('content-disposition')).toHaveTextContent(/stringrequired.*Names the uploaded file/);
    expect(row('X-Checksum')).toHaveTextContent('SHA-256 of the file');
    expect(row('X-Checksum')).not.toHaveTextContent('required');

    fireEvent.click(toggle);
    expect(row('file').querySelector('.schema-property-item')).toBeNull();
  });

  it('opens the headers of a field when the URL links to one of them', async () => {
    window.location.hash = '#one/t=request&in=encoding/file&path=disposition';
    try {
      const { row } = await renderBodies({ one: form({ file: { headers: components.headers } }) });

      expect(within(row('file')).getByRole('button', { name: 'Headers' })).toHaveAttribute(
        'aria-expanded',
        'true',
      );
      expect(row('Disposition')).toHaveTextContent('Names the uploaded file');
    } finally {
      window.location.hash = '';
    }
  });

  it.each([
    ['a request body', undefined, 5],
    ['a callback body', 'onUpload', 6],
  ])('titles the headers one heading level below the section of %s', async (_, scope, level) => {
    const { row } = await renderBodies(
      {
        one: form({ file: { headers: { 'X-Checksum': { schema: { type: 'string' } } } } }),
      },
      { scope },
    );

    expect(within(row('file')).getByRole('heading', { name: 'Show header', level })).toBeVisible();
  });

  it('ignores a Content-Type header', async () => {
    const { row } = await renderBodies({
      one: form({
        file: {
          contentType: 'image/png',
          headers: { 'Content-Type': { schema: { type: 'string' } } },
        },
      }),
    });

    expect(row('file')).toHaveTextContent('Content type:image/png');
    expect(row('file')).not.toHaveTextContent(/header/i);
  });

  it('leaves fields without encoding, and nested fields with the same name, unchanged', async () => {
    const { row, container } = await renderBodies({
      one: form({ details: { contentType: 'application/json' }, file: { contentType: 'a/b' } }),
    });

    expect(row('note')).toHaveTextContent(/^notestring$/);
    act(() => row('details').querySelector('button')?.click());
    expect(row('details').querySelector('.schema-property-item')).toHaveTextContent('file');
    expect(container.textContent?.match(/a\/b/g)).toHaveLength(1);
  });

  it('keeps the encoding of two operations that share one schema apart', async () => {
    const { row } = await renderBodies({
      one: form({ file: { contentType: 'image/png' } }),
      two: form({ file: { contentType: 'text/csv' } }),
      three: form(),
    });

    expect(row('file', 'one')).toHaveTextContent('image/png');
    expect(row('file', 'one')).not.toHaveTextContent('text/csv');
    expect(row('file', 'two')).toHaveTextContent('text/csv');
    expect(row('file', 'three')).not.toHaveTextContent('Content type');
  });

  it('follows the selected media type', async () => {
    const { row, jotaiStore } = await renderBodies({
      one: {
        ...form({ file: { contentType: 'image/png', headers: components.headers } }),
        'application/x-www-form-urlencoded': {
          schema: upload,
          encoding: { file: { contentType: 'text/plain', headers: components.headers } },
        },
        'application/json': { schema: upload },
      },
    });
    expect(row('file')).toHaveTextContent(/image\/png.*Show header/);

    act(() => jotaiStore.set(activeMediaTypeAtom, 'application/x-www-form-urlencoded'));
    expect(row('file')).toHaveTextContent('text/plain');
    expect(row('file')).not.toHaveTextContent(/header/i);

    act(() => jotaiStore.set(activeMediaTypeAtom, 'application/json'));
    expect(row('file')).not.toHaveTextContent('Content type');
  });

  it.each([
    ['allOf', { allOf: [upload] }],
    ['oneOf', { oneOf: [upload, { type: 'object', properties: { url: { type: 'string' } } }] }],
    [
      'discriminator',
      {
        type: 'object',
        discriminator: { propertyName: 'note', mapping: { a: '#/components/schemas/Upload' } },
        oneOf: [upload],
      },
    ],
  ])('reaches the fields of a body with %s', async (_, schema) => {
    const { row } = await renderBodies({
      one: form({ file: { contentType: 'image/png' } }, schema),
    });

    expect(row('file')).toHaveTextContent('Content type:image/png');
  });

  it('shows the encoding of the discriminator field', async () => {
    const { container } = await renderBodies({
      one: form(
        { note: { contentType: 'text/csv' } },
        {
          type: 'object',
          discriminator: { propertyName: 'note', mapping: { a: '#/components/schemas/Upload' } },
          oneOf: [upload],
        },
      ),
    });

    expect(container.textContent?.match(/Content type:text\/csv/g)).toHaveLength(1);
  });

  it('gives a part header its own link, apart from a body field with the same name', async () => {
    const { container } = await renderBodies({
      one: form(
        { file: { headers: components.headers }, other: { headers: components.headers } },
        {
          type: 'object',
          properties: {
            Disposition: { type: 'string' },
            file: { type: 'string' },
            other: { type: 'string' },
          },
        },
      ),
    });

    for (const toggle of screen.getAllByRole('button', { name: 'Show header' })) {
      fireEvent.click(toggle);
    }

    const ids = [...container.querySelectorAll('.schema-property-item')].map(({ id }) => id);
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
  });

  it('opens and closes the headers with the properties, also in nested parts', async () => {
    const { row } = await renderBodies({
      one: form(
        {
          outer: {
            contentType: 'multipart/form-data',
            headers: components.headers,
            encoding: { details: { headers: components.headers } },
          },
        },
        { type: 'object', properties: { outer: upload } },
      ),
    });
    const openToggles = () => within(row('outer')).queryAllByRole('button', { expanded: true });
    expect(openToggles()).toHaveLength(0);

    fireEvent.click(await screen.findByRole('button', { name: 'Expand all' }));
    expect(openToggles()).toHaveLength(4);
    expect(within(row('outer')).queryAllByRole('button', { expanded: false })).toHaveLength(0);

    fireEvent.click(await screen.findByRole('button', { name: 'Collapse all' }));
    expect(openToggles()).toHaveLength(0);
  });

  it('opens the nested fields of an object header with one click', async () => {
    const nested = { type: 'object', properties: { id: { type: 'string' } } };
    const header = { schema: { type: 'object', properties: { nested } } };
    const { row } = await renderBodies({ one: form({ file: { headers: { 'X-Meta': header } } }) });

    fireEvent.click(await screen.findByRole('button', { name: 'Expand all' }));
    await act(async () => {});

    expect(within(row('file')).queryAllByRole('button', { expanded: false })).toHaveLength(0);
    expect(row('id')).toBeVisible();
    expect(row('id').id).toContain('in=encoding/file');
    expect(screen.getByRole('button', { name: 'Collapse all' })).toBeVisible();
  });

  it('expands all in a body whose only collapsible rows are headers', async () => {
    const { row } = await renderBodies({
      one: form(
        { file: { headers: components.headers } },
        { type: 'object', properties: { file: { type: 'string' } } },
      ),
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Expand all' }));
    expect(row('Disposition')).toHaveTextContent('Names the uploaded file');

    fireEvent.click(within(row('file')).getByRole('button', { name: 'Headers' }));
    expect(row('file').querySelector('.schema-property-item')).toBeNull();
    expect(screen.getByRole('button', { name: 'Expand all' })).toBeVisible();
  });

  it('starts with open headers when all schemas start expanded', async () => {
    const { row } = await renderBodies(
      { one: form({ details: { headers: components.headers } }) },
      { schemasExpansionLevel: 'all' },
    );

    expect(await screen.findByRole('button', { name: 'Collapse all' })).toBeVisible();
    expect(within(row('details')).queryAllByRole('button', { expanded: false })).toHaveLength(0);
    expect(row('Disposition')).toHaveTextContent('Names the uploaded file');
  });

  it('skips malformed encoding entries', async () => {
    const { row } = await renderBodies({
      one: form({
        file: null,
        note: { contentType: ' , ', headers: { A: null, B: { $ref: '#/components/headers/No' } } },
      }),
    });

    expect(row('file')).toHaveTextContent(/^filestring, \(binary\)$/);
    expect(row('note')).toHaveTextContent(/^notestring$/);
  });
});
