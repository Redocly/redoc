import { describe, it, expect } from 'vitest';

import { MediaTypes } from '../../../constants/openapi.js';
import { convertSampleToString, convertSequentialSample } from '../convertSampleToString.js';

describe('convertSampleToString', () => {
  describe('EVENT_STREAM', () => {
    it('should convert objects to SSE format', () => {
      const obj = {
        event: 'message',
        data: 'Hello World',
        id: '123',
        retry: 3000,
      };
      const result = convertSampleToString(obj, MediaTypes.EVENT_STREAM);
      expect(result).toBe('event: message\ndata: Hello World\nid: 123\nretry: 3000');
    });

    it('should convert object with only data field', () => {
      const obj = { data: 'test data' };
      const result = convertSampleToString(obj, MediaTypes.EVENT_STREAM);
      expect(result).toBe('data: test data');
    });

    it('should handle multi-line data', () => {
      const obj = { data: 'line1\nline2\nline3' };
      const result = convertSampleToString(obj, MediaTypes.EVENT_STREAM);
      expect(result).toBe('data: line1\ndata: line2\ndata: line3');
    });

    it('should convert object data as JSON', () => {
      const obj = { data: { key: 'value', number: 123 } };
      const result = convertSampleToString(obj, MediaTypes.EVENT_STREAM);
      expect(result).toBe('data: {"key":"value","number":123}');
    });

    it('should not convert non-object values', () => {
      expect(convertSampleToString('string', MediaTypes.EVENT_STREAM)).toBe('string');
      expect(convertSampleToString(42, MediaTypes.EVENT_STREAM)).toBe(42);
      expect(convertSampleToString(null, MediaTypes.EVENT_STREAM)).toBe(null);
    });
  });

  describe('JSONL', () => {
    it('should convert objects to JSON lines', () => {
      const obj = { name: 'test', value: 123 };
      const result = convertSampleToString(obj, MediaTypes.JSONL);
      expect(result).toBe('{"name":"test","value":123}');
    });
  });

  describe('NDJSON', () => {
    it('should convert objects to JSON lines', () => {
      const obj = { name: 'test', value: 123 };
      const result = convertSampleToString(obj, MediaTypes.NDJSON);
      expect(result).toBe('{"name":"test","value":123}');
    });
  });

  describe('JSON_SEQ', () => {
    it('should convert objects to JSON-Seq format with record separator', () => {
      const obj = { name: 'test', value: 123 };
      const result = convertSampleToString(obj, MediaTypes.JSON_SEQ);
      expect(result).toBe('0x1E{"name":"test","value":123}0x0A');
    });

    it('should convert objects with repeat flag to 3 duplicated items', () => {
      const obj = { name: 'test', value: 123 };
      const result = convertSampleToString(obj, MediaTypes.JSON_SEQ, undefined, true);
      const expected =
        '0x1E{"name":"test","value":123}0x0A\n0x1E{"name":"test","value":123}0x0A\n0x1E{"name":"test","value":123}0x0A';
      expect(result).toBe(expected);
    });
  });

  describe('non-object passthrough for JSON streaming media types', () => {
    const streamingMediaTypes = [MediaTypes.JSONL, MediaTypes.NDJSON, MediaTypes.JSON_SEQ] as const;

    it.each(streamingMediaTypes)('keeps primitive values unchanged for %s', (mediaType) => {
      expect(convertSampleToString('string', mediaType)).toBe('string');
      expect(convertSampleToString(42, mediaType)).toBe(42);
      expect(convertSampleToString(null, mediaType)).toBe(null);
    });
  });

  describe('array samples for JSON streaming media types', () => {
    it.each([
      [MediaTypes.JSONL, '{"a":1}\n{"a":2}', '[1,2]\n[3]'],
      [MediaTypes.NDJSON, '{"a":1}\n{"a":2}', '[1,2]\n[3]'],
      [MediaTypes.JSON_SEQ, '0x1E{"a":1}0x0A\n0x1E{"a":2}0x0A', '0x1E[1,2]0x0A\n0x1E[3]0x0A'],
    ])(
      'writes one record per array item for %s, also under an array schema',
      (mediaType, records, arrayRecords) => {
        const arraySchema = { type: 'array', items: { type: 'object' } };
        expect(convertSampleToString([{ a: 1 }, { a: 2 }], mediaType, arraySchema)).toBe(records);
        expect(convertSampleToString([[1, 2], [3]], mediaType, { type: 'array' })).toBe(
          arrayRecords,
        );
      },
    );

    it.each([MediaTypes.JSONL, MediaTypes.NDJSON, MediaTypes.JSON_SEQ, MediaTypes.EVENT_STREAM])(
      'writes no record for an empty array in %s, also when repeating',
      (mediaType) => {
        expect(convertSampleToString([], mediaType)).toBe('');
        expect(convertSampleToString([], mediaType, { type: 'array' }, true)).toBe('');
      },
    );
  });

  describe('MULTIPART_MIXED', () => {
    it('should convert objects to multipart format', () => {
      const obj = { name: 'test' };
      const result = convertSampleToString(obj, MediaTypes.MULTIPART_MIXED);
      expect(result).toBe(
        '--boundary-separator\r\nContent-Disposition: form-data; name="name"\r\n\r\ntest\r\n--boundary-separator--',
      );
    });

    it('should convert arrays to multipart format', () => {
      const arr = [{ name: 'test1' }, { name: 'test2' }];
      const result = convertSampleToString(arr, MediaTypes.MULTIPART_MIXED);
      expect(typeof result).toBe('string');
      expect(result).toContain('boundary-separator');
    });

    it('renders a null value without a schema as a binary part', () => {
      const result = convertSampleToString(null, MediaTypes.MULTIPART_MIXED);
      expect(result).toBe(
        '--boundary-separator\r\nContent-Type: application/octet-stream\r\n\r\n[Binary data]\r\n--boundary-separator--',
      );
    });

    it('keeps the example strings of a body without a schema as text, also those that look like file names', () => {
      expect(
        convertSampleToString(
          [{ subject: 'Hi' }, 'alice@example.com', 'Release notes for v1.2', ''],
          MediaTypes.MULTIPART_MIXED,
        ),
      ).toBe(
        [
          '--boundary-separator\r\nContent-Type: application/json\r\n\r\n{\n  "subject": "Hi"\n}',
          '--boundary-separator\r\nContent-Type: text/plain\r\n\r\nalice@example.com',
          '--boundary-separator\r\nContent-Type: text/plain\r\n\r\nRelease notes for v1.2',
          '--boundary-separator\r\nContent-Type: application/octet-stream\r\n\r\n[Binary data]',
          '--boundary-separator--',
        ].join('\r\n'),
      );
    });

    it('should handle primitive values', () => {
      const result = convertSampleToString('test', MediaTypes.MULTIPART_MIXED);
      expect(typeof result).toBe('string');
      expect(result).toContain('boundary-separator');
    });

    it('should emit binary placeholder for fields with format binary', () => {
      const obj = { file: 'string' };
      const schema = {
        type: 'object',
        properties: {
          file: { type: 'string', format: 'binary' },
        },
      };
      const result = convertSampleToString(obj, MediaTypes.MULTIPART_MIXED, schema);
      expect(typeof result).toBe('string');
      expect(result).toContain('[Binary data]');
    });

    it('emits binary placeholders for the fields of a JSON part whose item schema is a $ref', () => {
      const result = convertSampleToString(
        [{ file: 'string', title: 'Report' }],
        MediaTypes.MULTIPART_MIXED,
        { type: 'array', items: { $ref: '#/components/schemas/Upload' } },
        false,
        {
          resolveSchema: (ref) =>
            ref === 'components/schemas/Upload'
              ? { type: 'object', properties: { file: { type: 'string', format: 'binary' } } }
              : undefined,
        },
      );
      expect(result).toContain('"file": "[Binary data]"');
      expect(result).toContain('"title": "Report"');
    });

    it('should honor prefixItems for mixed json+binary multipart payloads', () => {
      const value = [
        { metadata: { documentId: 'doc_123', title: 'Report.pdf', size: 1024000 } },
        'string',
      ];
      const schema = {
        type: 'array',
        prefixItems: [
          {
            type: 'object',
            properties: {
              metadata: {
                type: 'object',
                properties: {
                  documentId: { type: 'string', example: 'doc_123' },
                  title: { type: 'string', example: 'Report.pdf' },
                  size: { type: 'integer', example: 1024000 },
                },
              },
            },
          },
          {
            type: 'string',
            format: 'binary',
            contentMediaType: 'application/pdf',
          },
        ],
      };

      const result = convertSampleToString(value, MediaTypes.MULTIPART_MIXED, schema);
      expect(typeof result).toBe('string');
      expect(result).toContain('Content-Type: application/json');
      expect(result).toContain('Content-Type: application/pdf\r\n\r\n[Binary data]');
      expect(result).not.toContain('Content-Transfer-Encoding');
      expect(result).not.toContain('Content-Type: text/plain');
    });

    it('types a part by its schema contentMediaType when the Encoding Object declares no concrete type', () => {
      const schema = {
        type: 'array',
        prefixItems: [
          { type: 'string', contentMediaType: 'image/png' },
          { type: 'string', contentMediaType: 'text/html' },
          { contentMediaType: 'image/png' },
          { type: 'string', contentMediaType: 'image/png' },
          { type: 'string', contentMediaType: 'image/png' },
        ],
      };

      expect(
        convertSampleToString(
          ['string', '<p>hi</p>', null, 'string', 'string'],
          MediaTypes.MULTIPART_MIXED,
          schema,
          false,
          {
            prefixEncoding: [{}, {}, {}, { contentType: 'image/*' }, { contentType: 'image/jpeg' }],
          },
        ),
      ).toBe(
        [
          '--boundary-separator\r\nContent-Type: image/png\r\n\r\n[Binary data]',
          '--boundary-separator\r\nContent-Type: text/html\r\n\r\n<p>hi</p>',
          '--boundary-separator\r\nContent-Type: image/png\r\n\r\n[Binary data]',
          '--boundary-separator\r\nContent-Type: image/png\r\n\r\n[Binary data]',
          '--boundary-separator\r\nContent-Type: image/jpeg\r\n\r\n[Binary data]',
          '--boundary-separator--',
        ].join('\r\n'),
      );
    });

    describe('positional encoding', () => {
      const part = (...lines: string[]) => `--boundary-separator\r\n${lines.join('\r\n')}`;
      const closing = '\r\n--boundary-separator--';

      it('applies prefixEncoding by position and itemEncoding to the remaining items', () => {
        const schema = {
          type: 'array',
          prefixItems: [{ type: 'object', properties: { author: { type: 'string' } } }, {}],
          items: { type: 'string' },
        };
        const encodings = {
          prefixEncoding: [
            {},
            { contentType: 'image/*', headers: { 'Content-Location': 'https://a.test/x' } },
            { contentType: 'text/html' },
          ],
          itemEncoding: { contentType: 'text/css, text/javascript' },
        };

        expect(
          convertSampleToString(
            [{ author: 'Ann' }, null, 'body { }', 'a { }'],
            MediaTypes.MULTIPART_MIXED,
            schema,
            true,
            encodings,
          ),
        ).toBe(
          [
            part('Content-Type: application/json', '', '{\n  "author": "Ann"\n}'),
            part(
              'Content-Type: image/*',
              'Content-Location: https://a.test/x',
              '',
              '[Binary data]',
            ),
            part('Content-Type: text/html', '', 'body { }'),
            part('Content-Type: text/css', '', 'a { }'),
          ].join('\r\n') + closing,
        );
      });

      it('ignores the prefixEncoding entries past the end of the array', () => {
        expect(
          convertSampleToString(['hi'], MediaTypes.MULTIPART_MIXED, { type: 'array' }, false, {
            prefixEncoding: [{ contentType: 'text/html' }, { contentType: 'image/png' }],
          }),
        ).toBe(part('Content-Type: text/html', '', 'hi') + closing);
      });

      it('types parts by the spec defaults when the encoding sets no content type', () => {
        const schema = {
          type: 'array',
          prefixItems: [
            {},
            { type: 'string', contentEncoding: 'base64' },
            { type: 'string', format: 'byte' },
            { $ref: '#/components/schemas/Photo' },
            { type: 'integer' },
            { type: 'array', items: { type: 'string' } },
          ],
        };
        const resolveSchema = (ref: string) =>
          ref === 'components/schemas/Photo' ? { type: 'string', format: 'binary' } : undefined;

        expect(
          convertSampleToString(
            [null, 'SGVsbG8=', 'SGVsbG8=', 'string', 7, ['a']],
            MediaTypes.MULTIPART_MIXED,
            schema,
            false,
            {
              prefixEncoding: [{}, {}, { headers: { 'content-transfer-encoding': 'base64' } }],
              resolveSchema,
            },
          ),
        ).toBe(
          [
            part('Content-Type: application/octet-stream', '', '[Binary data]'),
            part(
              'Content-Type: application/octet-stream',
              'Content-Transfer-Encoding: base64',
              '',
              'SGVsbG8=',
            ),
            part(
              'Content-Type: application/octet-stream',
              'content-transfer-encoding: base64',
              '',
              'SGVsbG8=',
            ),
            part('Content-Type: application/octet-stream', '', '[Binary data]'),
            part('Content-Type: text/plain', '', '7'),
            part('Content-Type: application/json', '', '[\n  "a"\n]'),
          ].join('\r\n') + closing,
        );
      });

      it('renders an object part as XML under an XML content type, named by xml.name', () => {
        const schema = {
          type: 'array',
          items: { type: 'object', xml: { name: 'note' }, properties: { to: { type: 'string' } } },
        };

        expect(
          convertSampleToString([{ to: 'Ann' }], MediaTypes.MULTIPART_MIXED, schema, false, {
            itemEncoding: { contentType: 'application/xml; charset=utf-8' },
          }),
        ).toBe(
          part(
            'Content-Type: application/xml; charset=utf-8',
            '',
            '<note>\n  <to>Ann</to>\n</note>',
          ) + closing,
        );
      });

      it('names nested boundaries by depth, so none contains an enclosing one', () => {
        const schema = {
          type: 'array',
          prefixItems: [
            { type: 'array' },
            {
              type: 'array',
              prefixItems: [{ type: 'object' }, { type: 'array', items: { type: 'string' } }, {}],
            },
          ],
        };
        const encodings = {
          prefixEncoding: [
            {},
            {
              contentType: 'multipart/mixed',
              prefixEncoding: [
                { contentType: 'application/xml' },
                { contentType: 'multipart/mixed' },
                { contentType: 'image/png' },
              ],
            },
          ],
        };

        expect(
          convertSampleToString(
            [
              [1, 2],
              [{ a: 1 }, ['hi'], null],
            ],
            MediaTypes.MULTIPART_MIXED,
            schema,
            false,
            encodings,
          ),
        ).toBe(
          [
            part('Content-Type: application/json', '', '[\n  1,\n  2\n]'),
            part(
              'Content-Type: multipart/mixed; boundary=nested-boundary',
              '',
              [
                '--nested-boundary\r\nContent-Type: application/xml\r\n\r\n<root>\n  <a>1</a>\n</root>',
                '--nested-boundary\r\nContent-Type: multipart/mixed; boundary=nested-2-boundary\r\n\r\n' +
                  '--nested-2-boundary\r\nContent-Type: text/plain\r\n\r\nhi\r\n--nested-2-boundary--',
                '--nested-boundary\r\nContent-Type: image/png\r\n\r\n[Binary data]',
              ].join('\r\n') + '\r\n--nested-boundary--',
            ),
          ].join('\r\n') + closing,
        );
      });

      it('renders a part typed as a form as a nested form document with its by-name encoding', () => {
        const schema = {
          type: 'array',
          prefixItems: [
            {
              type: 'object',
              properties: {
                meta: { type: 'object' },
                scan: { type: 'string', format: 'binary' },
                note: { type: 'string' },
              },
            },
            { type: 'object', properties: { q: { type: 'array', items: { type: 'integer' } } } },
          ],
        };
        const encodings = {
          prefixEncoding: [
            {
              contentType: 'multipart/form-data',
              encoding: {
                scan: { contentType: 'application/pdf', headers: { 'X-Checksum': 'sha256' } },
              },
            },
            {
              contentType: 'application/x-www-form-urlencoded',
              encoding: { q: { style: 'form', explode: false } },
            },
          ],
        };

        expect(
          convertSampleToString(
            [{ meta: { a: 1 }, scan: 'scan.pdf', note: 'hi' }, { q: [1, 2] }],
            MediaTypes.MULTIPART_MIXED,
            schema,
            false,
            encodings,
          ),
        ).toBe(
          [
            part(
              'Content-Type: multipart/form-data; boundary=nested-boundary',
              '',
              [
                '--nested-boundary\r\nContent-Disposition: form-data; name="meta"\r\nContent-Type: application/json\r\n\r\n{"a":1}',
                '--nested-boundary\r\nContent-Disposition: form-data; name="scan"; filename="scan.pdf"\r\nContent-Type: application/pdf\r\nX-Checksum: sha256\r\n\r\n[Binary data]',
                '--nested-boundary\r\nContent-Disposition: form-data; name="note"\r\n\r\nhi',
              ].join('\r\n') + '\r\n--nested-boundary--',
            ),
            part('Content-Type: application/x-www-form-urlencoded', '', 'q=1,2'),
          ].join('\r\n') + closing,
        );
      });

      it('picks an outer boundary that no part, nested ones included, starts a line with when the media type key declares none', () => {
        expect(
          convertSampleToString(
            [
              '--boundary-separator\r\nContent-Type: text/plain\r\n\r\nhi\r\n--boundary-separator--',
              ['notes\r\n--boundary-separator-1 is taken too'],
            ],
            MediaTypes.MULTIPART_MIXED,
            undefined,
            false,
            {
              prefixEncoding: [
                { contentType: 'multipart/mixed' },
                { contentType: 'multipart/mixed' },
              ],
            },
          ),
        ).toBe(
          [
            '--boundary-separator-2\r\nContent-Type: multipart/mixed; boundary=boundary-separator\r\n\r\n' +
              '--boundary-separator\r\nContent-Type: text/plain\r\n\r\nhi\r\n--boundary-separator--',
            '--boundary-separator-2\r\nContent-Type: multipart/mixed; boundary=nested-boundary\r\n\r\n' +
              '--nested-boundary\r\nContent-Type: text/plain\r\n\r\nnotes\r\n--boundary-separator-1 is taken too\r\n--nested-boundary--',
            '--boundary-separator-2--',
          ].join('\r\n'),
        );
      });

      it.each([
        ['reuses the boundary the key declares', 'frame'],
        ['starts with the boundary the key declares', 'frame-2'],
      ])('gives the binary placeholder for a document example that %s', (_, inner) => {
        expect(
          convertSampleToString(
            [`--${inner}\r\nContent-Type: text/plain\r\n\r\nhi\r\n--${inner}--`, 'second part'],
            'multipart/mixed; boundary=frame',
            undefined,
            false,
            { prefixEncoding: [{ contentType: 'multipart/mixed' }, { contentType: 'text/plain' }] },
          ),
        ).toBe(
          [
            '--frame\r\nContent-Type: multipart/mixed\r\n\r\n[Binary data]',
            '--frame\r\nContent-Type: text/plain\r\n\r\nsecond part',
            '--frame--',
          ].join('\r\n'),
        );
      });

      it('uses the boundary a parameterised media type key declares, and nests under one that does not contain it', () => {
        const nestedPart = {
          prefixEncoding: [{}, { contentType: 'multipart/mixed', itemEncoding: {} }],
        };
        expect(
          convertSampleToString(
            [{ a: 1 }, ['x']],
            'multipart/mixed; boundary="frame"',
            { type: 'array' },
            false,
            nestedPart,
          ),
        ).toBe(
          [
            '--frame\r\nContent-Type: application/json\r\n\r\n{\n  "a": 1\n}',
            '--frame\r\nContent-Type: multipart/mixed; boundary=nested-boundary\r\n\r\n' +
              '--nested-boundary\r\nContent-Type: text/plain\r\n\r\nx\r\n--nested-boundary--',
            '--frame--',
          ].join('\r\n'),
        );
        expect(
          convertSampleToString(
            [{ a: 1 }, ['x']],
            'multipart/mixed; boundary=nested',
            { type: 'array' },
            false,
            nestedPart,
          ),
        ).toContain(
          'Content-Type: multipart/mixed; boundary=qzjxkvwy\r\n\r\n--qzjxkvwy\r\nContent-Type: text/plain',
        );
      });

      it('nests a part by its declared multipart type, with default part types when it has no nested encodings', () => {
        const nested = (type: string, boundary: string, ...parts: string[]) =>
          part(
            `Content-Type: ${type}; boundary=${boundary}`,
            '',
            parts.map((nestedPart) => `--${boundary}\r\n${nestedPart}`).join('\r\n') +
              `\r\n--${boundary}--`,
          );

        expect(
          convertSampleToString(
            [[{ author: 'Ada' }, 'hi', null], { a: 1 }, ['x'], ['x', 'y']],
            MediaTypes.MULTIPART_MIXED,
            {
              type: 'array',
              prefixItems: [
                { type: 'array', prefixItems: [{ type: 'object' }, { type: 'string' }, {}] },
                { type: 'object' },
                { type: 'array', items: { type: 'string' } },
                { type: 'array' },
              ],
            },
            false,
            {
              prefixEncoding: [
                { contentType: 'multipart/mixed' },
                { contentType: 'multipart/related' },
                { contentType: 'multipart/*' },
                { prefixEncoding: [{}, { contentType: 'text/csv' }] },
              ],
            },
          ),
        ).toBe(
          [
            nested(
              'multipart/mixed',
              'nested-boundary',
              'Content-Type: application/json\r\n\r\n{\n  "author": "Ada"\n}',
              'Content-Type: text/plain\r\n\r\nhi',
              'Content-Type: application/octet-stream\r\n\r\n[Binary data]',
            ),
            nested(
              'multipart/related',
              'nested-boundary',
              'Content-Type: application/json\r\n\r\n{\n  "a": 1\n}',
            ),
            nested('multipart/mixed', 'nested-boundary', 'Content-Type: text/plain\r\n\r\nx'),
            part('Content-Type: application/json', '', '[\n  "x",\n  "y"\n]'),
          ].join('\r\n') + closing,
        );
      });

      it('renders a multipart/related body as positional parts', () => {
        const positional = {
          prefixEncoding: [
            { contentType: 'text/html', headers: { 'Content-Location': 'https://a.test/' } },
          ],
          itemEncoding: { contentType: 'text/css,text/javascript' },
        };
        expect(
          convertSampleToString(
            ['<p>hi</p>', 'a { }'],
            'multipart/related; type=text/html',
            { type: 'array', items: { type: 'string' } },
            true,
            positional,
          ),
        ).toBe(
          [
            part('Content-Type: text/html', 'Content-Location: https://a.test/', '', '<p>hi</p>'),
            part('Content-Type: text/css', '', 'a { }'),
          ].join('\r\n') + closing,
        );
        expect(convertSampleToString([{ a: 1 }], 'multipart/form-data', { type: 'array' })).toEqual(
          [{ a: 1 }],
        );
      });

      it('renders the null sample of an item schema without keywords as a binary part', () => {
        expect(
          convertSampleToString(null, MediaTypes.MULTIPART_MIXED, { $comment: 'one image' }, true, {
            itemEncoding: { contentType: 'image/jpg' },
          }),
        ).toBe(
          Array(3)
            .fill(part('Content-Type: image/jpg', '', '[Binary data]'))
            .join('\r\n') + closing,
        );
        expect(
          convertSampleToString(null, MediaTypes.MULTIPART_MIXED, { description: 'any' }),
        ).toBe(part('Content-Type: application/octet-stream', '', '[Binary data]') + closing);
      });

      it('types every value under an empty item schema as raw binary', () => {
        expect(
          convertSampleToString(['hello', { a: 1 }, 'ada.png'], MediaTypes.MULTIPART_MIXED, {
            type: 'array',
            prefixItems: [{}, { description: 'any' }, {}],
          }),
        ).toBe(
          [
            part('Content-Type: application/octet-stream', '', 'hello'),
            part('Content-Type: application/octet-stream', '', '{\n  "a": 1\n}'),
            part('Content-Type: application/octet-stream', '', '[Binary data]'),
          ].join('\r\n') + closing,
        );
      });

      it('keeps a wildcard-only contentType unless the default type falls inside it', () => {
        expect(
          convertSampleToString(
            ['photo', 'hello', 'hi', 'blob', { a: 1 }],
            MediaTypes.MULTIPART_MIXED,
            { type: 'array', items: { type: 'string' } },
            false,
            {
              prefixEncoding: [
                { contentType: 'image/*' },
                { contentType: 'text/*' },
                { contentType: 'image/*, image/png' },
                { contentType: '*/*' },
                { contentType: 'application/*' },
              ],
            },
          ),
        ).toBe(
          [
            part('Content-Type: image/*', '', '[Binary data]'),
            part('Content-Type: text/plain', '', 'hello'),
            part('Content-Type: image/png', '', '[Binary data]'),
            part('Content-Type: application/octet-stream', '', '[Binary data]'),
            part('Content-Type: application/json', '', '{\n  "a": 1\n}'),
          ].join('\r\n') + closing,
        );
      });

      it('types each repeated stream item by its own position', () => {
        const item = { type: 'object', properties: { id: { type: 'string' } } };
        const types = (text: unknown) => String(text).match(/^Content-Type: .*$/gm);
        const prefixEncoding = [
          { contentType: 'application/xml', headers: { 'Content-ID': 'first' } },
        ];

        const stream = convertSampleToString({ id: 'a' }, MediaTypes.MULTIPART_MIXED, item, true, {
          prefixEncoding,
          itemEncoding: { contentType: 'text/csv' },
          isItemSchema: true,
        });
        expect(types(stream)).toEqual([
          'Content-Type: application/xml',
          'Content-Type: text/csv',
          'Content-Type: text/csv',
        ]);
        expect(String(stream).match(/Content-ID: first/g)).toHaveLength(1);
        expect(
          types(
            convertSampleToString({ id: 'a' }, MediaTypes.MULTIPART_MIXED, item, true, {
              prefixEncoding,
              isItemSchema: true,
            }),
          ),
        ).toEqual([
          'Content-Type: application/xml',
          'Content-Type: application/json',
          'Content-Type: application/json',
        ]);
      });

      it('repeats only a single streamed item, never an array sample or schema', () => {
        const delimiters = (text: unknown) =>
          String(text).split('--boundary-separator\r\n').length - 1;
        const item = { type: 'object', properties: { id: { type: 'string' } } };

        expect(
          delimiters(
            convertSampleToString({ id: 'a' }, MediaTypes.MULTIPART_MIXED, item, true, {
              isItemSchema: true,
            }),
          ),
        ).toBe(3);
        expect(
          delimiters(
            convertSampleToString(
              [{ id: 'a' }],
              MediaTypes.MULTIPART_MIXED,
              { type: 'array', items: item },
              true,
            ),
          ),
        ).toBe(1);
        expect(
          delimiters(
            convertSampleToString(
              [{ id: 'a' }, { id: 'b' }],
              MediaTypes.MULTIPART_MIXED,
              undefined,
              true,
            ),
          ),
        ).toBe(2);
        expect(
          delimiters(
            convertSampleToString('a', MediaTypes.MULTIPART_MIXED, { prefixItems: [item] }, true),
          ),
        ).toBe(1);
      });

      it('renders an object that is the whole content once, one part per property named as in a form', () => {
        const text = String(
          convertSampleToString(
            { meta: { a: 1 }, note: 'hi' },
            'multipart/related',
            { type: 'object', properties: { meta: { type: 'object' }, note: { type: 'string' } } },
            true,
          ),
        );

        expect(text.split('--boundary-separator\r\n')).toHaveLength(3);
        expect(text).toContain('Content-Disposition: form-data; name="meta"');
        expect(text).toContain('Content-Disposition: form-data; name="note"');
      });
    });
  });

  describe('convertSequentialSample', () => {
    const events = { oneOf: [{ title: 'created' }, null, { title: 'deleted' }] };
    const sampleVariant = (variant: Record<string, unknown>) =>
      variant.title === 'deleted' ? null : { event: variant.title };
    const repeated = Array(3).fill('{"event":"first"}').join('\n');

    it('streams one record per oneOf variant that samples to a value', () => {
      expect(
        convertSequentialSample({ event: 'first' }, MediaTypes.JSONL, events, sampleVariant),
      ).toBe('{"event":"created"}');
    });

    it('repeats the single sample without variants or without a sampler', () => {
      expect(
        convertSequentialSample(
          { event: 'first' },
          MediaTypes.JSONL,
          { type: 'object' },
          sampleVariant,
        ),
      ).toBe(repeated);
      expect(convertSequentialSample({ event: 'first' }, MediaTypes.JSONL, events, undefined)).toBe(
        repeated,
      );
    });

    it('repeats a generated item of an item schema as one record, also when the item is an array', () => {
      const item = (mime: string) =>
        convertSequentialSample([1, 2], mime, { type: 'array' }, undefined, { isItemSchema: true });

      expect(item(MediaTypes.JSONL)).toBe('[1,2]\n[1,2]\n[1,2]');
      expect(item(MediaTypes.JSON_SEQ)).toBe('0x1E[1,2]0x0A\n0x1E[1,2]0x0A\n0x1E[1,2]0x0A');
      expect(
        String(item(MediaTypes.MULTIPART_MIXED)).split('Content-Type: application/json'),
      ).toHaveLength(4);
    });
  });

  describe('non-streaming media types', () => {
    it('should not convert for application/json', () => {
      const obj = { name: 'test' };
      const result = convertSampleToString(obj, MediaTypes.JSON);
      expect(result).toBe(obj);
    });

    it('should not convert for text/plain', () => {
      const value = 'test string';
      const result = convertSampleToString(value, 'text/plain');
      expect(result).toBe(value);
    });
  });
});
