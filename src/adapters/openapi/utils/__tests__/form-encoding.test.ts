import { describe, expect, it } from 'vitest';

import {
  NESTING_LIMIT,
  pickFormFieldEncoding,
  pickPositionalEncoding,
  pickStoredFormEncoding,
} from '../form-encoding.js';

describe('pickFormFieldEncoding', () => {
  it('keeps style, explode, allowReserved and contentType per field', () => {
    expect(
      pickFormFieldEncoding('multipart/form-data', {
        to: { style: 'form', explode: true },
        meta: { contentType: 'application/json', allowReserved: true },
      }),
    ).toEqual({
      to: { style: 'form', explode: true },
      meta: { contentType: 'application/json', allowReserved: true },
    });
  });

  it('ignores the serialization fields of a multipart field in an OpenAPI 3.0 document', () => {
    const encoding = {
      tags: { explode: false },
      color: { style: 'deepObject' as const, contentType: 'application/json' },
    };

    expect(pickFormFieldEncoding('multipart/form-data', encoding, { openapi: '3.0.3' })).toEqual({
      color: { contentType: 'application/json' },
    });
    expect(
      pickFormFieldEncoding('application/x-www-form-urlencoded', encoding, { openapi: '3.0.3' }),
    ).toEqual(encoding);
    expect(pickFormFieldEncoding('multipart/form-data', encoding, { openapi: '3.1.0' })).toEqual(
      encoding,
    );
  });

  it('drops part headers for urlencoded bodies and entries without a serialization field', () => {
    expect(
      pickFormFieldEncoding('application/x-www-form-urlencoded', {
        file: { headers: { 'X-Rate-Limit': { schema: { type: 'integer' } } } },
        tags: { explode: false },
      }),
    ).toEqual({ tags: { explode: false } });
  });

  it('reduces multipart part headers to one sample value each, resolving references', () => {
    const doc = {
      components: {
        headers: { Checksum: { schema: { type: 'string', example: 'sha256' } } },
      },
    };
    expect(
      pickFormFieldEncoding(
        'multipart/form-data',
        {
          file: {
            headers: {
              'X-Checksum': { $ref: '#/components/headers/Checksum' },
              'X-Retries': { schema: { type: 'integer' } },
              'X-Mode': { schema: { type: 'string', enum: ['fast', 'slow'] } },
              'Content-Type': { schema: { type: 'string' } },
              'Content-Disposition': { schema: { type: 'string' } },
            },
          },
        },
        doc,
      ),
    ).toEqual({
      file: { headers: { 'X-Checksum': 'sha256', 'X-Retries': '0', 'X-Mode': 'fast' } },
    });
  });

  it('takes only the file name from the Content-Disposition header of a named field', () => {
    const headers = {
      'content-disposition': { example: 'form-data; name="other"; filename="me.png"' },
    };
    expect(pickFormFieldEncoding('multipart/form-data', { file: { headers } })).toEqual({
      file: { fileName: 'me.png' },
    });
    expect(pickFormFieldEncoding('application/x-www-form-urlencoded', { file: { headers } })).toBe(
      undefined,
    );
  });

  it('keeps every part header sample on one line', () => {
    expect(
      pickFormFieldEncoding('multipart/form-data', {
        file: {
          headers: {
            'X-Signature': { schema: { type: 'string', example: 'sha256=abc\n' } },
            'X-Note': { example: 'a\r\nInjected: 1' },
          },
        },
      }),
    ).toEqual({ file: { headers: { 'X-Signature': 'sha256=abc', 'X-Note': 'a Injected: 1' } } });
  });

  it('samples a part header declared without a value as a placeholder', () => {
    expect(
      pickFormFieldEncoding('multipart/form-data', {
        file: { contentType: 'image/png', headers: { 'X-Rate-Limit-Limit': null } },
      } as never),
    ).toEqual({ file: { contentType: 'image/png', headers: { 'X-Rate-Limit-Limit': 'string' } } });
  });

  it('samples part headers from every example form, serialized in simple style', () => {
    const doc = {
      components: {
        examples: { Retry: { dataValue: 3 } },
        headers: {
          Range: {
            content: {
              'text/plain': {
                schema: { type: 'string' },
                examples: { first: { serializedValue: 'bytes 0-1023/4096' } },
              },
            },
          },
        },
      },
    };
    expect(
      pickFormFieldEncoding(
        'multipart/form-data',
        {
          file: {
            headers: {
              'X-Schema-Examples': { schema: { type: 'string', examples: ['ex-1'] } },
              'X-Header-Examples': {
                schema: { type: 'string' },
                examples: { first: { value: 'ex-2' } },
              },
              'X-Ref-Example': {
                schema: { type: 'integer' },
                examples: { retry: { $ref: '#/components/examples/Retry' } },
              },
              'Content-Range': { $ref: '#/components/headers/Range' },
              'X-List': {
                schema: { type: 'array', items: { type: 'string' }, example: ['a', 'b'] },
              },
              'X-Map': { explode: true, schema: { type: 'object', example: { k: 1, j: 2 } } },
            },
          },
        },
        doc,
      ),
    ).toEqual({
      file: {
        headers: {
          'X-Schema-Examples': 'ex-1',
          'X-Header-Examples': 'ex-2',
          'X-Ref-Example': '3',
          'Content-Range': 'bytes 0-1023/4096',
          'X-List': 'a,b',
          'X-Map': 'k=1,j=2',
        },
      },
    });
  });

  it('adds the xml name of an XML-typed urlencoded field through $ref, allOf and array items', () => {
    const doc = {
      components: {
        schemas: {
          Resume: { type: 'object', xml: { name: 'resume' } },
          Tag: { type: 'object', xml: { name: 'tag' } },
        },
      },
    };
    const schema = {
      allOf: [
        { properties: { cv: { $ref: '#/components/schemas/Resume' } } },
        {
          properties: {
            tags: { type: 'array', items: { $ref: '#/components/schemas/Tag' } },
            plain: { type: 'object' },
          },
        },
      ],
    };
    const encoding = {
      cv: { contentType: 'application/xml' },
      tags: { contentType: 'text/xml' },
      plain: { contentType: 'application/xml' },
    };

    expect(
      pickFormFieldEncoding('application/x-www-form-urlencoded', encoding, doc, schema),
    ).toEqual({
      cv: { contentType: 'application/xml', xmlName: 'resume' },
      tags: { contentType: 'text/xml', xmlName: 'tag' },
      plain: { contentType: 'application/xml' },
    });
    expect(pickFormFieldEncoding('multipart/form-data', encoding, doc, schema)).toEqual(encoding);
  });

  it('stores the encoding of both form media types, with xml names for urlencoded fields', () => {
    const media = {
      schema: { type: 'object', properties: { cv: { type: 'object', xml: { name: 'resume' } } } },
      encoding: { cv: { contentType: 'application/xml' } },
    };

    expect(pickStoredFormEncoding('application/x-www-form-urlencoded', media, {})).toEqual({
      cv: { contentType: 'application/xml', xmlName: 'resume' },
    });
    expect(pickStoredFormEncoding('multipart/form-data', media, {})).toEqual({
      cv: { contentType: 'application/xml' },
    });
    expect(pickStoredFormEncoding('application/json', media, {})).toBeUndefined();
  });

  it('keeps the nested Encoding Objects only of a multipart field that declares a multipart type', () => {
    expect(
      pickFormFieldEncoding('multipart/form-data', {
        bundle: {
          contentType: 'multipart/mixed',
          prefixEncoding: [
            {},
            {
              contentType: 'image/png',
              headers: {
                'Content-Location': { schema: { type: 'string', example: 'https://a.test/x' } },
              },
            },
          ],
        },
        meta: {
          contentType: 'multipart/form-data',
          encoding: {
            scan: {
              contentType: 'application/pdf',
              prefixEncoding: [{ contentType: 'text/plain' }],
            },
          },
        },
        styled: {
          style: 'form',
          contentType: 'multipart/mixed',
          itemEncoding: { contentType: 'text/plain' },
        },
        note: { contentType: 'text/plain', itemEncoding: { contentType: 'text/csv' } },
      }),
    ).toEqual({
      bundle: {
        contentType: 'multipart/mixed',
        prefixEncoding: [
          {},
          { contentType: 'image/png', headers: { 'Content-Location': 'https://a.test/x' } },
        ],
      },
      meta: {
        contentType: 'multipart/form-data',
        encoding: { scan: { contentType: 'application/pdf' } },
      },
      styled: { style: 'form', contentType: 'multipart/mixed' },
      note: { contentType: 'text/plain' },
    });
    expect(
      pickFormFieldEncoding('application/x-www-form-urlencoded', {
        query: {
          contentType: 'application/x-www-form-urlencoded',
          encoding: { tags: { style: 'form' } },
        },
      }),
    ).toEqual({ query: { contentType: 'application/x-www-form-urlencoded' } });
  });

  it('nests named parts as deep as positional parts, down to NESTING_LIMIT', () => {
    const part = (depth: number): Record<string, unknown> => ({
      contentType: 'multipart/form-data',
      headers: { [`X-${depth}`]: { schema: { type: 'string', example: `v${depth}` } } },
      ...(depth < NESTING_LIMIT + 1 && { encoding: { next: part(depth + 1) } }),
    });
    let entry = pickFormFieldEncoding('multipart/form-data', { next: part(0) })?.next;
    const depths: number[] = [];
    for (let depth = 0; entry; depth++) {
      expect(entry.headers).toEqual({ [`X-${depth}`]: `v${depth}` });
      depths.push(depth);
      entry = entry.encoding?.next;
    }
    expect(depths).toEqual([0, 1, 2, 3, 4]);
  });

  it('returns undefined for a non-form media type or when nothing survives', () => {
    expect(
      pickFormFieldEncoding('application/json', { tags: { style: 'form', explode: false } }),
    ).toBeUndefined();
    expect(pickFormFieldEncoding('multipart/form-data', undefined)).toBeUndefined();
    expect(pickFormFieldEncoding('multipart/form-data', { file: {} })).toBeUndefined();
  });
});

describe('pickPositionalEncoding', () => {
  const doc = {
    components: {
      headers: {
        Location: {
          required: true,
          content: { 'text/plain': { schema: { type: 'string', example: 'https://a.test/x' } } },
        },
      },
    },
  };

  it('reduces prefixEncoding and itemEncoding of a multipart/mixed media type in position', () => {
    expect(
      pickPositionalEncoding(
        'multipart/mixed',
        {
          prefixEncoding: [
            {},
            {
              contentType: 'image/*',
              headers: {
                'Content-Location': { $ref: '#/components/headers/Location' },
                'Content-Type': { schema: { type: 'string' } },
                'Content-Disposition': { schema: { type: 'string', const: 'inline' } },
              },
            },
          ],
          itemEncoding: { contentType: 'text/css,text/javascript', style: 'form' },
        },
        doc,
      ),
    ).toEqual({
      prefixEncoding: [
        {},
        {
          contentType: 'image/*',
          headers: { 'Content-Location': 'https://a.test/x', 'Content-Disposition': 'inline' },
        },
      ],
      itemEncoding: { contentType: 'text/css,text/javascript' },
    });
  });

  it('keeps nested positional encodings only on a part that declares a multipart type', () => {
    const nested = [{ contentType: 'application/xml' }, {}, { contentType: 'image/png' }];
    expect(
      pickPositionalEncoding('multipart/mixed', {
        prefixEncoding: [
          { prefixEncoding: [{ contentType: 'text/csv' }] },
          { contentType: 'application/json', itemEncoding: { contentType: 'text/csv' } },
          { contentType: 'multipart/*', itemEncoding: { contentType: 'text/csv' } },
          {
            contentType: 'multipart/form-data',
            prefixEncoding: [
              { headers: { 'Content-Disposition': { example: 'form-data; name="a"' } } },
            ],
          },
          { contentType: 'multipart/mixed', prefixEncoding: nested },
        ],
      }),
    ).toEqual({
      prefixEncoding: [
        {},
        { contentType: 'application/json' },
        { contentType: 'multipart/*', itemEncoding: { contentType: 'text/csv' } },
        { contentType: 'multipart/form-data', prefixEncoding: [{ partName: 'a' }] },
        { contentType: 'multipart/mixed', prefixEncoding: nested },
      ],
    });
  });

  it('keeps the by-name encoding of a part typed as a form, with its header samples', () => {
    expect(
      pickPositionalEncoding('multipart/mixed', {
        prefixEncoding: [
          {
            contentType: 'multipart/form-data',
            encoding: {
              a: {
                contentType: 'text/csv',
                headers: { 'X-Checksum': { schema: { type: 'string', example: 'sha256' } } },
              },
            },
          },
          {
            contentType: 'application/x-www-form-urlencoded',
            encoding: { q: { style: 'form', explode: false } },
          },
          { encoding: { ignored: { contentType: 'text/csv' } } },
          { contentType: 'application/json', encoding: { ignored: { contentType: 'text/csv' } } },
        ],
      }),
    ).toEqual({
      prefixEncoding: [
        {
          contentType: 'multipart/form-data',
          encoding: { a: { contentType: 'text/csv', headers: { 'X-Checksum': 'sha256' } } },
        },
        {
          contentType: 'application/x-www-form-urlencoded',
          encoding: { q: { style: 'form', explode: false } },
        },
        {},
        { contentType: 'application/json' },
      ],
    });
  });

  it('names multipart/form-data parts after their Content-Disposition header sample', () => {
    expect(
      pickPositionalEncoding('multipart/form-data', {
        prefixEncoding: [
          { contentType: 'application/json' },
          {
            contentType: 'image/png',
            headers: {
              'content-disposition': {
                schema: { type: 'string', const: 'form-data; name="picture"; filename="me.png"' },
              },
              'X-Checksum': { schema: { type: 'string', example: 'sha256' } },
            },
          },
        ],
        itemEncoding: {
          headers: { 'Content-Disposition': { example: 'form-data; name=attachment' } },
        },
      }),
    ).toEqual({
      prefixEncoding: [
        { contentType: 'application/json' },
        {
          contentType: 'image/png',
          headers: { 'X-Checksum': 'sha256' },
          partName: 'picture',
          fileName: 'me.png',
        },
      ],
      itemEncoding: { partName: 'attachment' },
    });
  });

  it('omits a part header whose schema is false', () => {
    const related = {
      components: {
        headers: {
          NoId: { schema: false },
          Location: {
            content: { 'text/plain': { schema: { type: 'string', example: 'https://a.test/x' } } },
          },
        },
      },
    };
    expect(
      pickPositionalEncoding(
        'multipart/related; type=text/html',
        {
          itemEncoding: {
            contentType: 'text/css',
            headers: {
              'Content-ID': { $ref: '#/components/headers/NoId' },
              'Content-Location': { $ref: '#/components/headers/Location' },
            },
          },
        },
        related,
      ),
    ).toEqual({
      itemEncoding: {
        contentType: 'text/css',
        headers: { 'Content-Location': 'https://a.test/x' },
      },
    });
  });

  it('ignores a contentType that is not a string and keeps the rest of the Encoding Object', () => {
    const headers = { 'Content-Location': { $ref: '#/components/headers/Location' } };
    for (const contentType of [5, true, ['image/png', 'image/jpeg'], { type: 'image/png' }]) {
      expect(
        pickPositionalEncoding(
          'multipart/mixed',
          { itemEncoding: { contentType, headers } } as never,
          doc,
        ),
      ).toEqual({ itemEncoding: { headers: { 'Content-Location': 'https://a.test/x' } } });
    }
  });

  it('returns undefined for non-multipart media types and when neither field is set', () => {
    const media = { prefixEncoding: [{ contentType: 'image/png' }] };
    expect(pickPositionalEncoding('multipart/related; type=text/html', media)).toEqual(media);
    expect(pickPositionalEncoding('application/x-www-form-urlencoded', media)).toBeUndefined();
    expect(pickPositionalEncoding('application/json', media)).toBeUndefined();
    expect(pickPositionalEncoding('multipart/mixed', {})).toBeUndefined();
    expect(pickPositionalEncoding('multipart/mixed', { prefixEncoding: [] })).toBeUndefined();
  });
});
