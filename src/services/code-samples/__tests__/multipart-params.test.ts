import { describe, expect, it } from 'vitest';

import { buildMultipartParams, formDataParams, formDataText } from '../multipart-params.js';

const schema = {
  type: 'object',
  properties: {
    avatar: { type: 'string', format: 'binary' },
    document: { type: 'string', contentEncoding: 'base64' },
    anything: {},
    metadata: { type: 'object', properties: { title: { type: 'string' } } },
    displayName: { type: 'string' },
    photos: { type: 'array', items: { type: 'string', format: 'binary' } },
    tags: { type: 'array', items: { type: 'string' } },
    linked: { $ref: '#/components/schemas/Attachment' },
  },
};

const components: Record<string, Record<string, unknown>> = {
  'components/schemas/Attachment': { type: 'string', format: 'binary' },
  'components/schemas/Profile': {
    type: 'object',
    properties: { avatar: { type: 'string', format: 'binary' } },
  },
  'components/schemas/Resume': {
    type: 'object',
    xml: { name: 'resume' },
    properties: { title: { type: 'string' } },
  },
};

const resolveSchema = (id: string): Record<string, unknown> | undefined => components[id];

const transferEncoding = (value: string) => [{ name: 'Content-Transfer-Encoding', value }];

describe('buildMultipartParams', () => {
  it('turns raw binary properties into file parts with a derived file name', () => {
    const params = buildMultipartParams(
      { avatar: 'string', anything: '', displayName: 'Alice' },
      {},
      schema,
    );

    expect(params).toEqual([
      { name: 'avatar', fileName: 'avatar.bin' },
      { name: 'anything', fileName: 'anything.bin' },
      { name: 'displayName', value: 'Alice' },
    ]);
  });

  it('sends a value of a field with an empty schema as a value part unless it is missing or names a file', () => {
    expect(
      buildMultipartParams(
        { note: 'hello world', meta: { a: 1 }, count: 42, pic: 'photo.png', blank: '' },
        {},
        { properties: { note: {}, meta: {}, count: {}, pic: {}, blank: {} } },
      ),
    ).toEqual([
      { name: 'note', value: 'hello world' },
      { name: 'meta', value: '{"a":1}', contentType: 'application/json' },
      { name: 'count', value: '42' },
      { name: 'pic', fileName: 'photo.png' },
      { name: 'blank', fileName: 'blank.bin' },
    ]);
  });

  it('keeps an explicit content type and transfer encoding header for an encoded binary', () => {
    expect(
      buildMultipartParams(
        { document: 'SGVsbG8=' },
        {
          document: {
            contentType: 'application/pdf',
            headers: { 'content-transfer-encoding': 'base64' },
          },
        },
        schema,
      ),
    ).toEqual([
      {
        name: 'document',
        value: 'SGVsbG8=',
        contentType: 'application/pdf',
        headers: [{ name: 'content-transfer-encoding', value: 'base64' }],
      },
    ]);
  });

  it('treats an OpenAPI 3.0 byte format as base64 and a binary content encoding as raw', () => {
    expect(
      buildMultipartParams(
        { legacy: 'SGVsbG8=', raw: 'string' },
        {},
        {
          properties: {
            legacy: { type: 'string', format: 'byte' },
            raw: { type: 'string', contentEncoding: 'binary' },
          },
        },
      ),
    ).toEqual([
      {
        name: 'legacy',
        value: 'SGVsbG8=',
        contentType: 'application/octet-stream',
        headers: transferEncoding('base64'),
      },
      { name: 'raw', fileName: 'raw.bin' },
    ]);
  });

  it('uses the encoding content type for the file extension and the part content type', () => {
    const params = buildMultipartParams(
      { avatar: 'string', anything: 'string' },
      {
        avatar: { contentType: 'image/png, image/jpeg' },
        anything: { contentType: 'application/pdf' },
      },
      schema,
    );

    expect(params).toEqual([
      { name: 'avatar', fileName: 'avatar.png', contentType: 'image/png' },
      { name: 'anything', fileName: 'anything.pdf', contentType: 'application/pdf' },
    ]);
  });

  it('declares no part type for a media type range, only for a concrete entry', () => {
    expect(
      buildMultipartParams({ avatar: 'me.png' }, { avatar: { contentType: 'image/*' } }, schema),
    ).toEqual([{ name: 'avatar', fileName: 'me.png' }]);
    expect(
      buildMultipartParams(
        { avatar: 'string' },
        { avatar: { contentType: 'image/*, image/webp' } },
        schema,
      ),
    ).toEqual([{ name: 'avatar', fileName: 'avatar.webp', contentType: 'image/webp' }]);
    expect(
      buildMultipartParams(
        { metadata: { title: 'Resume' } },
        { metadata: { contentType: 'text/*' } },
        schema,
      ),
    ).toEqual([{ name: 'metadata', value: '{"title":"Resume"}' }]);
  });

  it('derives a file name when the reported value is empty (an unfilled file field)', () => {
    expect(
      buildMultipartParams({ avatar: '' }, { avatar: { contentType: 'image/png' } }, schema),
    ).toEqual([{ name: 'avatar', fileName: 'avatar.png', contentType: 'image/png' }]);
  });

  it('keeps a value that looks like a file name, such as the name of a picked file', () => {
    const fileName = (value: string) =>
      buildMultipartParams({ avatar: value }, { avatar: { contentType: 'image/jpeg' } }, schema)[0]
        .fileName;

    expect(['me.jpeg', 'My photo (1).jpg', 'report.v2.pdf', 'фото.jpg'].map(fileName)).toEqual([
      'me.jpeg',
      'My photo (1).jpg',
      'report.v2.pdf',
      'фото.jpg',
    ]);
    expect(['string', 'tmp/a.jpg'].map(fileName)).toEqual(['avatar.jpg', 'avatar.jpg']);
  });

  it('makes a non-binary property a file part only when its content type is not text-based', () => {
    const typed = (contentType: string) =>
      buildMultipartParams({ displayName: 'x' }, { displayName: { contentType } }, schema);

    expect(typed('image/gif')).toEqual([
      { name: 'displayName', fileName: 'displayName.gif', contentType: 'image/gif' },
    ]);
    expect(typed('application/x-sqlite3')[0]).toHaveProperty('fileName');
    for (const contentType of [
      'application/yaml',
      'application/x-yaml',
      'application/vnd.api+yaml',
      'application/javascript',
      'application/sql',
    ]) {
      expect(typed(contentType)).toEqual([{ name: 'displayName', value: 'x', contentType }]);
    }
  });

  it('declares application/json for a part whose schema is an object, also as JSON text', () => {
    expect(buildMultipartParams({ metadata: '{"title":"Resume"}' }, {}, schema)).toEqual([
      { name: 'metadata', value: '{"title":"Resume"}', contentType: 'application/json' },
    ]);
  });

  it('serializes an XML part on one line, named after the property or its xml name', () => {
    const [byProperty] = buildMultipartParams(
      { metadata: { title: 'Resume' } },
      { metadata: { contentType: 'application/xml' } },
      schema,
    );
    expect(byProperty).toEqual({
      name: 'metadata',
      value: '<metadata><title>Resume</title></metadata>',
      contentType: 'application/xml',
    });

    const [byXmlName] = buildMultipartParams(
      { cv: { title: 'Resume' } },
      { cv: { contentType: 'application/xml' } },
      { properties: { cv: { $ref: '#/components/schemas/Resume' } } },
      resolveSchema,
    );
    expect(byXmlName.value).toBe('<resume><title>Resume</title></resume>');
  });

  it('puts the items of a wrapped array of an XML part in their wrapper', () => {
    const tags = {
      type: 'array',
      xml: { wrapped: true },
      items: { type: 'string', xml: { name: 'tag' } },
    };
    const [part] = buildMultipartParams(
      { order: { tags: ['a', 'b'] } },
      { order: { contentType: 'application/xml' } },
      { properties: { order: { type: 'object', properties: { tags } } } },
    );

    expect(part.value).toBe('<order><tags><tag>a</tag><tag>b</tag></tags></order>');
  });

  it('sends every item of an array property as its own part', () => {
    expect(buildMultipartParams({ tags: ['a', 'b'] }, {}, schema)).toEqual([
      { name: 'tags', value: 'a' },
      { name: 'tags', value: 'b' },
    ]);
    expect(buildMultipartParams({ points: [{ x: 1 }, [2]] })).toEqual([
      { name: 'points', value: '{"x":1}', contentType: 'application/json' },
      { name: 'points', value: '[2]', contentType: 'application/json' },
    ]);
    expect(buildMultipartParams({ tags: [] }, {}, schema)).toEqual([]);
  });

  it('applies the encoding content type and headers to every item', () => {
    expect(
      buildMultipartParams(
        { photos: ['a.png', 'string'] },
        { photos: { contentType: 'image/png', headers: { 'X-Kind': 'photo' } } },
        schema,
      ),
    ).toEqual([
      {
        name: 'photos',
        fileName: 'a.png',
        contentType: 'image/png',
        headers: [{ name: 'X-Kind', value: 'photo' }],
      },
      {
        name: 'photos',
        fileName: 'photos-2.png',
        contentType: 'image/png',
        headers: [{ name: 'X-Kind', value: 'photo' }],
      },
    ]);
  });

  it('numbers derived file names of array items', () => {
    expect(buildMultipartParams({ photos: ['string', 'string'] }, {}, schema)).toEqual([
      { name: 'photos', fileName: 'photos-1.bin' },
      { name: 'photos', fileName: 'photos-2.bin' },
    ]);
  });

  it('repeats an exploded style-serialized array with its headers and ignores its content type', () => {
    const headers = [{ name: 'X-Kind', value: 'tag' }];
    expect(
      buildMultipartParams(
        { tags: ['a', 'b'] },
        { tags: { style: 'form', headers: { 'X-Kind': 'tag' } } },
        schema,
      ),
    ).toEqual([
      { name: 'tags', value: 'a', headers },
      { name: 'tags', value: 'b', headers },
    ]);
    expect(
      buildMultipartParams(
        { photos: ['a.png', 'b.png'] },
        { photos: { style: 'form', explode: true, contentType: 'image/png' } },
        schema,
      ),
    ).toEqual([
      { name: 'photos', fileName: 'a.png' },
      { name: 'photos', fileName: 'b.png' },
    ]);
  });

  it('joins a non-exploded style-serialized value without percent-encoding', () => {
    expect(
      buildMultipartParams({ photos: ['a.png', 'b.png'] }, { photos: { explode: false } }, schema),
    ).toEqual([{ name: 'photos', value: 'a.png,b.png' }]);
    expect(
      buildMultipartParams(
        { tags: ['a b', 'c'] },
        { tags: { style: 'spaceDelimited', explode: false } },
        schema,
      ),
    ).toEqual([{ name: 'tags', value: 'a b c' }]);
    expect(
      buildMultipartParams({ color: { R: 100, G: 200 } }, { color: { style: 'pipeDelimited' } }),
    ).toEqual([{ name: 'color', value: 'R|100|G|200' }]);
  });

  it('splits a style-serialized object into deepObject or exploded parts', () => {
    expect(
      buildMultipartParams(
        { filter: { a: 1, b: [2], c: { d: 3 } } },
        { filter: { style: 'deepObject' } },
      ),
    ).toEqual([
      { name: 'filter[a]', value: '1' },
      { name: 'filter[b]', value: '[2]' },
      { name: 'filter[c][d]', value: '3' },
    ]);
    expect(
      buildMultipartParams({ filter: { a: 1 } }, { filter: { style: 'form', explode: true } }),
    ).toEqual([{ name: 'a', value: '1' }]);
  });

  it('switches to style serialization when only allowReserved is set', () => {
    expect(
      buildMultipartParams(
        { metadata: { title: 'a/b' } },
        { metadata: { allowReserved: true, contentType: 'application/xml' } },
        schema,
      ),
    ).toEqual([{ name: 'title', value: 'a/b' }]);
  });

  it('follows $ref and allOf when deciding which parts are files', () => {
    const composed = {
      allOf: [
        { $ref: '#/components/schemas/Profile' },
        {
          properties: {
            linked: { $ref: '#/components/schemas/Attachment' },
            cover: { allOf: [{ $ref: '#/components/schemas/Attachment' }] },
            gallery: { type: 'array', items: { $ref: '#/components/schemas/Attachment' } },
            note: { allOf: [{ description: 'Untyped' }, { type: 'string' }] },
          },
        },
      ],
    };

    expect(
      buildMultipartParams(
        { avatar: 'string', linked: 'string', cover: 'string', gallery: ['g.png'], note: 'hi' },
        {},
        composed,
        resolveSchema,
      ),
    ).toEqual([
      { name: 'avatar', fileName: 'avatar.bin' },
      { name: 'linked', fileName: 'linked.bin' },
      { name: 'cover', fileName: 'cover.bin' },
      { name: 'gallery', fileName: 'g.png' },
      { name: 'note', value: 'hi' },
    ]);
  });

  it('makes a part a file only when its schema is empty or marked binary', () => {
    const loose = {
      type: 'object',
      properties: {
        name: { description: 'Display name', example: 'Alice' },
        age: { minimum: 0 },
        created: { format: 'date-time' },
        extra: { description: 'free-form' },
        png: { contentMediaType: 'image/png' },
        pdf: { type: 'string', contentMediaType: 'application/pdf' },
        note: { contentMediaType: 'text/plain' },
      },
    };
    const body = {
      name: 'Alice',
      age: 42,
      created: '2024-01-01T00:00:00Z',
      extra: { a: 1 },
      png: 'string',
      pdf: 'string',
      note: 'hi',
    };

    expect(buildMultipartParams(body, {}, loose)).toEqual([
      { name: 'name', value: 'Alice' },
      { name: 'age', value: '42' },
      { name: 'created', value: '2024-01-01T00:00:00Z' },
      { name: 'extra', value: '{"a":1}', contentType: 'application/json' },
      { name: 'png', fileName: 'png.bin' },
      { name: 'pdf', fileName: 'pdf.bin' },
      { name: 'note', value: 'hi' },
    ]);
  });

  it('does not treat an unresolved reference as binary', () => {
    expect(buildMultipartParams({ linked: 'string' }, {}, schema)).toEqual([
      { name: 'linked', value: 'string' },
    ]);
  });

  it('keeps a single value of a styled file array a file part when it is reported as a one-item array', () => {
    expect(
      buildMultipartParams(
        { files: 'a.png' },
        { files: { style: 'form', explode: true } },
        { properties: { files: { type: 'array', items: { type: 'string', format: 'binary' } } } },
      ),
    ).toEqual([{ name: 'files', fileName: 'a.png' }]);
  });

  it('keeps a null item of a file field as a file part, as the schema sampler gives for an empty schema', () => {
    expect(
      buildMultipartParams(
        { files: [null], avatar: null },
        {},
        { properties: { files: { type: 'array', items: {} }, avatar: {} } },
      ),
    ).toEqual([
      { name: 'files', fileName: 'files.bin' },
      { name: 'avatar', fileName: 'avatar.bin' },
    ]);
  });

  it('leaves out null values and empty styled values, unless a JSON content type writes null', () => {
    expect(
      buildMultipartParams(
        { a: null, tags: [], ids: ['x', null], metadata: null, json: null, b: 'x' },
        {
          tags: { explode: false },
          ids: { style: 'form', explode: true },
          json: { contentType: 'application/json' },
        },
        schema,
      ),
    ).toEqual([
      { name: 'ids', value: 'x' },
      { name: 'json', value: 'null', contentType: 'application/json' },
      { name: 'b', value: 'x' },
    ]);
  });
});

describe('formDataParams', () => {
  it('maps a reported named form back onto the positions of a positional form-data body', () => {
    const options = {
      prefixEncoding: [
        { partName: 'meta' },
        {
          partName: 'picture',
          contentType: 'image/png',
          fileName: 'me.png',
          headers: { 'X-Checksum': 'sha256' },
        },
        { partName: 'meta' },
      ],
      itemEncoding: { partName: 'note' },
      schema: {
        type: 'array',
        prefixItems: [{ type: 'object' }, {}, { type: 'string' }],
        items: { type: 'string' },
      },
    };
    const positions = formDataParams(
      [{ author: 'Ann' }, 'me.png', 'second', 'one', 'two'],
      options,
    );

    expect(
      formDataParams(
        {
          meta: ['{"author":"Ann"}', 'second'],
          picture: 'me.png',
          note: ['one', 'two'],
          added: 'by hand',
        },
        options,
      ),
    ).toEqual([...(positions ?? []), { name: 'added', value: 'by hand' }]);
  });
});

describe('buildMultipartParams nested documents', () => {
  const document = (boundary: string, ...parts: string[]) =>
    `${parts.map((part) => `--${boundary}\r\n${part}`).join('\r\n')}\r\n--${boundary}--`;

  it('renders a field typed as a non-form multipart type as a nested document per item', () => {
    const image = (name: string) =>
      `Content-Type: image/png\r\nContent-Location: https://a.test/${name}\r\n\r\n[Binary data]`;
    const json = (author: string) =>
      `Content-Type: application/json\r\n\r\n{\n  "author": "${author}"\n}`;

    expect(
      buildMultipartParams(
        {
          bundle: [
            [{ author: 'Ada' }, 'ada.png'],
            [{ author: 'Bob' }, 'bob.png'],
          ],
          page: [['<p>hi</p>', 'a { }']],
          any: [['x']],
          prebuilt: 'bundle.mixed',
        },
        {
          bundle: {
            contentType: 'multipart/mixed',
            prefixEncoding: [
              {},
              {
                contentType: 'image/png',
                headers: { 'Content-Location': 'https://a.test/ada.png' },
              },
            ],
          },
          page: { contentType: 'multipart/related; boundary=frame' },
          any: { contentType: 'multipart/*' },
          prebuilt: { contentType: 'multipart/mixed' },
        },
        {
          type: 'object',
          properties: {
            bundle: {
              type: 'array',
              items: { type: 'array', prefixItems: [{ type: 'object' }, {}] },
            },
            page: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
            any: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
            prebuilt: {},
          },
        },
      ),
    ).toEqual([
      {
        name: 'bundle',
        value: document('nested-boundary', json('Ada'), image('ada.png')),
        contentType: 'multipart/mixed; boundary=nested-boundary',
      },
      {
        name: 'bundle',
        value: document('nested-boundary', json('Bob'), image('ada.png')),
        contentType: 'multipart/mixed; boundary=nested-boundary',
      },
      {
        name: 'page',
        value: document(
          'frame',
          'Content-Type: text/plain\r\n\r\n<p>hi</p>',
          'Content-Type: text/plain\r\n\r\na { }',
        ),
        contentType: 'multipart/related; boundary=frame',
      },
      {
        name: 'any',
        value: document('nested-boundary', 'Content-Type: text/plain\r\n\r\nx'),
        contentType: 'multipart/mixed; boundary=nested-boundary',
      },
      { name: 'prebuilt', fileName: 'bundle.mixed', contentType: 'multipart/mixed' },
    ]);
  });

  it('renders a field typed as a form media type as a nested form document', () => {
    expect(
      buildMultipartParams(
        { meta: { scan: 'scan.pdf', title: 'Report' }, query: { tags: ['a', 'b'] } },
        {
          meta: {
            contentType: 'multipart/form-data',
            headers: { 'X-Batch': '7' },
            encoding: { scan: { contentType: 'application/pdf' } },
          },
          query: {
            contentType: 'application/x-www-form-urlencoded',
            encoding: { tags: { style: 'form', explode: false } },
          },
        },
        {
          type: 'object',
          properties: {
            meta: {
              type: 'object',
              properties: { scan: { type: 'string', format: 'binary' }, title: { type: 'string' } },
            },
            query: { type: 'object' },
          },
        },
      ),
    ).toEqual([
      {
        name: 'meta',
        value: document(
          'nested-boundary',
          'Content-Disposition: form-data; name="scan"; filename="scan.pdf"\r\nContent-Type: application/pdf\r\n\r\n[Binary data]',
          'Content-Disposition: form-data; name="title"\r\n\r\nReport',
        ),
        contentType: 'multipart/form-data; boundary=nested-boundary',
        headers: [{ name: 'X-Batch', value: '7' }],
      },
      { name: 'query', value: 'tags=a,b', contentType: 'application/x-www-form-urlencoded' },
    ]);
  });

  it('keeps a nested document that comes back as its text a document part', () => {
    const encoding = { bundle: { contentType: 'multipart/mixed' } };
    const parts = buildMultipartParams({ bundle: [[{ author: 'Ann' }, 'ann.png']] }, encoding);

    expect(buildMultipartParams({ bundle: parts[0].value }, encoding)).toEqual(parts);
  });

  it('types a document example by its own boundary, the display boundary of the form included, unless the encoding declares another one', () => {
    const own = document('abc', 'Content-Type: text/plain\r\n\r\nhi');
    const display = document('boundary-separator', 'Content-Type: text/plain\r\n\r\nhi');

    expect(
      buildMultipartParams({ bundle: own }, { bundle: { contentType: 'multipart/mixed' } }),
    ).toEqual([{ name: 'bundle', value: own, contentType: 'multipart/mixed; boundary=abc' }]);
    expect(
      buildMultipartParams({ bundle: display }, { bundle: { contentType: 'multipart/mixed' } }),
    ).toEqual([
      {
        name: 'bundle',
        value: display,
        contentType: 'multipart/mixed; boundary=boundary-separator',
      },
    ]);
    expect(
      buildMultipartParams(
        { bundle: own },
        { bundle: { contentType: 'multipart/mixed; boundary=frame' } },
      ),
    ).toEqual([
      { name: 'bundle', fileName: 'bundle.mixed', contentType: 'multipart/mixed; boundary=frame' },
    ]);
  });
});

describe('buildMultipartParams nested boundaries', () => {
  it('nests a document inside a nested form one level deeper, under a boundary of its own', () => {
    const [meta] = buildMultipartParams(
      { meta: { inner: [['a', 'b']] } },
      {
        meta: {
          contentType: 'multipart/form-data',
          encoding: { inner: { contentType: 'multipart/mixed' } },
        },
      },
      {
        type: 'object',
        properties: {
          meta: {
            type: 'object',
            properties: {
              inner: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
            },
          },
        },
      },
    );

    expect(meta.contentType).toBe('multipart/form-data; boundary=nested-boundary');
    expect(meta.value).toBe(
      [
        '--nested-boundary',
        'Content-Disposition: form-data; name="inner"',
        'Content-Type: multipart/mixed; boundary=nested-2-boundary',
        '',
        '--nested-2-boundary\r\nContent-Type: text/plain\r\n\r\na\r\n--nested-2-boundary\r\nContent-Type: text/plain\r\n\r\nb\r\n--nested-2-boundary--',
        '--nested-boundary--',
      ].join('\r\n'),
    );
  });
});

describe('formDataParams by position', () => {
  const arraySchema = {
    type: 'array',
    prefixItems: [
      { type: 'object', properties: { title: { type: 'string' } } },
      {},
      { $ref: '#/components/schemas/Attachment' },
    ],
    items: { type: 'string' },
  };

  it('names a file part after its value, and after the declared file name only when the value is missing', () => {
    const doc = { partName: 'doc', fileName: 'upload.pdf', contentType: 'application/pdf' };

    expect(formDataParams(['contract.pdf', null], { prefixEncoding: [doc, doc] })).toEqual([
      { name: 'doc', fileName: 'contract.pdf', contentType: 'application/pdf' },
      { name: 'doc', fileName: 'upload.pdf', contentType: 'application/pdf' },
    ]);
  });

  it('names each part after its partName and leaves unnamed positions out', () => {
    expect(
      formDataParams([{ title: 'Report' }, 'string', 'scan.pdf', 'first note', 'second note'], {
        prefixEncoding: [
          { partName: 'meta', headers: { 'X-Checksum': 'sha256' } },
          { contentType: 'image/png, image/jpeg', partName: 'picture', fileName: 'me.png' },
          { contentType: 'application/pdf' },
        ],
        itemEncoding: { partName: 'note' },
        schema: arraySchema,
        resolveSchema,
      }),
    ).toEqual([
      {
        name: 'meta',
        value: '{"title":"Report"}',
        contentType: 'application/json',
        headers: [{ name: 'X-Checksum', value: 'sha256' }],
      },
      { name: 'picture', fileName: 'me.png', contentType: 'image/png' },
      { name: 'note', value: 'first note' },
      { name: 'note', value: 'second note' },
    ]);
  });

  it('applies the encoding to the whole item, so an array item is one JSON part', () => {
    expect(
      formDataParams([['a', 'b'], 'SGVsbG8='], {
        prefixEncoding: [
          { partName: 'tags' },
          { partName: 'blob', headers: { 'content-transfer-encoding': 'base64' } },
        ],
        schema: {
          type: 'array',
          prefixItems: [{ type: 'array' }, { type: 'string', contentEncoding: 'base64' }],
        },
      }),
    ).toEqual([
      { name: 'tags', value: '["a","b"]', contentType: 'application/json' },
      {
        name: 'blob',
        value: 'SGVsbG8=',
        contentType: 'application/octet-stream',
        headers: [{ name: 'content-transfer-encoding', value: 'base64' }],
      },
    ]);
  });
});

describe('formDataText', () => {
  it('serializes a named form as a multipart/form-data document with the parts curl sends', () => {
    expect(
      formDataText(
        { meta: { a: 1 }, scan: 'scan.pdf', note: 'hi' },
        {
          encoding: {
            scan: { contentType: 'application/pdf', headers: { 'X-Checksum': 'sha256' } },
          },
          schema: {
            type: 'object',
            properties: {
              meta: { type: 'object' },
              scan: { type: 'string', format: 'binary' },
              note: { type: 'string' },
            },
          },
        },
      ),
    ).toBe(
      [
        '--boundary-separator',
        'Content-Disposition: form-data; name="meta"',
        'Content-Type: application/json',
        '',
        '{"a":1}',
        '--boundary-separator',
        'Content-Disposition: form-data; name="scan"; filename="scan.pdf"',
        'Content-Type: application/pdf',
        'X-Checksum: sha256',
        '',
        '[Binary data]',
        '--boundary-separator',
        'Content-Disposition: form-data; name="note"',
        '',
        'hi',
        '--boundary-separator--',
      ].join('\r\n'),
    );
  });

  it('names the parts of a positional form by their partName, keeps a string body as written and gives no document for other values', () => {
    expect(
      formDataText(['{"a":1}', 'note'], {
        prefixEncoding: [
          { partName: 'meta', contentType: 'application/json' },
          { partName: 'text' },
        ],
        schema: { type: 'array', prefixItems: [{ type: 'string' }, { type: 'string' }] },
      }),
    ).toBe(
      [
        '--boundary-separator',
        'Content-Disposition: form-data; name="meta"',
        'Content-Type: application/json',
        '',
        '{"a":1}',
        '--boundary-separator',
        'Content-Disposition: form-data; name="text"',
        '',
        'note',
        '--boundary-separator--',
      ].join('\r\n'),
    );
    expect(formDataText('--b\r\nContent-Disposition: form-data; name="x"\r\n\r\n1\r\n--b--')).toBe(
      '--b\r\nContent-Disposition: form-data; name="x"\r\n\r\n1\r\n--b--',
    );
    expect(formDataText([1, 2])).toBeUndefined();
    expect(formDataText(42)).toBeUndefined();
  });

  it('picks an outer boundary that no field value starts a line with', () => {
    expect(formDataText({ note: 'see\r\n--boundary-separator\r\nhere' })).toBe(
      [
        '--boundary-separator-1',
        'Content-Disposition: form-data; name="note"',
        '',
        'see\r\n--boundary-separator\r\nhere',
        '--boundary-separator-1--',
      ].join('\r\n'),
    );
  });
});
