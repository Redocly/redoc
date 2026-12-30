import { describe, it, expect } from 'vitest';

import type { SerializableParameter } from '../serialize-parameter.js';

import {
  fromSerializedParameter,
  formatParameterExample,
  parameterValue,
  serializeParameter,
} from '../serialize-parameter.js';

const color = (style: string, explode: boolean, location = 'query'): SerializableParameter =>
  ({ name: 'color', in: location, style, explode }) as SerializableParameter;

const ARRAY = ['blue', 'black', 'brown'];
const OBJECT = { R: 100, G: 200, B: 150 };

describe('serializeParameter', () => {
  it.each([
    ['form', true, 'blue', [['color', 'blue']]],
    [
      'form',
      true,
      ARRAY,
      [
        ['color', 'blue'],
        ['color', 'black'],
        ['color', 'brown'],
      ],
    ],
    [
      'form',
      true,
      OBJECT,
      [
        ['R', '100'],
        ['G', '200'],
        ['B', '150'],
      ],
    ],
    ['form', false, ARRAY, [['color', 'blue,black,brown']]],
    ['form', false, OBJECT, [['color', 'R,100,G,200,B,150']]],
    ['spaceDelimited', false, ARRAY, [['color', 'blue black brown']]],
    ['pipeDelimited', false, ARRAY, [['color', 'blue|black|brown']]],
    [
      'deepObject',
      true,
      OBJECT,
      [
        ['color[R]', '100'],
        ['color[G]', '200'],
        ['color[B]', '150'],
      ],
    ],
  ])('serializes a query parameter with style %s, explode %s', (style, explode, value, pairs) => {
    expect(serializeParameter(color(style, explode), value)).toEqual(
      pairs.map(([name, v]) => ({ name, value: v })),
    );
  });

  it.each([
    ['simple', false, 'blue', 'blue'],
    ['simple', false, ARRAY, 'blue,black,brown'],
    ['simple', true, ARRAY, 'blue,black,brown'],
    ['simple', false, OBJECT, 'R,100,G,200,B,150'],
    ['simple', true, OBJECT, 'R=100,G=200,B=150'],
    ['label', false, 'blue', '.blue'],
    ['label', false, ARRAY, '.blue,black,brown'],
    ['label', true, ARRAY, '.blue.black.brown'],
    ['label', false, OBJECT, '.R,100,G,200,B,150'],
    ['label', true, OBJECT, '.R=100.G=200.B=150'],
    ['matrix', false, 'blue', ';color=blue'],
    ['matrix', false, ARRAY, ';color=blue,black,brown'],
    ['matrix', true, ARRAY, ';color=blue;color=black;color=brown'],
    ['matrix', false, OBJECT, ';color=R,100,G,200,B,150'],
    ['matrix', true, OBJECT, ';R=100;G=200;B=150'],
  ])('serializes a path parameter with style %s, explode %s', (style, explode, value, text) => {
    expect(serializeParameter(color(style, explode, 'path'), value)).toEqual([
      { name: 'color', value: text },
    ]);
  });

  it.each([
    [true, ARRAY, ['blue', 'black', 'brown']],
    [false, ARRAY, ['blue,black,brown']],
    [false, OBJECT, ['R,100,G,200,B,150']],
  ])('serializes a cookie parameter with style form, explode %s', (explode, value, values) => {
    expect(serializeParameter(color('form', explode, 'cookie'), value)).toEqual(
      values.map((v) => ({ name: 'color', value: v })),
    );
  });

  it.each([
    [false, ARRAY, 'blue,black,brown'],
    [true, ARRAY, 'blue,black,brown'],
    [false, OBJECT, 'R,100,G,200,B,150'],
    [true, OBJECT, 'R=100,G=200,B=150'],
  ])('serializes a header parameter with style simple, explode %s', (explode, value, text) => {
    expect(serializeParameter(color('simple', explode, 'header'), value)).toEqual([
      { name: 'color', value: text },
    ]);
  });

  it('uses form with explode for query and cookie, and simple for path and header', () => {
    expect(serializeParameter({ name: 'c', in: 'cookie' }, ['a', 'b'])).toEqual([
      { name: 'c', value: 'a' },
      { name: 'c', value: 'b' },
    ]);
    expect(serializeParameter({ name: 'h', in: 'header' }, ['a', 'b'])).toEqual([
      { name: 'h', value: 'a,b' },
    ]);
  });

  it.each(['query', 'header', 'cookie'] as const)(
    'sends a JSON content %s parameter as one JSON value',
    (location) => {
      const param = { name: 'filter', in: location, serializationMime: 'application/json' };

      expect(serializeParameter(param, { a: 1 })).toEqual([{ name: 'filter', value: '{"a":1}' }]);
      expect(serializeParameter(param, [1, 2])).toEqual([{ name: 'filter', value: '[1,2]' }]);
      expect(serializeParameter(param, '{"a":1}')).toEqual([{ name: 'filter', value: '{"a":1}' }]);
    },
  );

  it('treats a +json media type as JSON and ignores the style', () => {
    expect(
      serializeParameter(
        { name: 'f', in: 'query', style: 'deepObject', serializationMime: 'application/geo+json' },
        { a: 1 },
      ),
    ).toEqual([{ name: 'f', value: '{"a":1}' }]);
  });

  it('flattens a urlencoded querystring object into its fields', () => {
    expect(
      serializeParameter(
        {
          name: 'q',
          in: 'querystring',
          serializationMime: 'application/x-www-form-urlencoded',
        },
        { term: 'a', tags: ['x', 'y'], filter: { status: 'on' } },
      ),
    ).toEqual([
      { name: 'term', value: 'a' },
      { name: 'tags', value: 'x' },
      { name: 'tags', value: 'y' },
      { name: 'filter[status]', value: 'on' },
    ]);
  });

  it('splits the text of a urlencoded querystring into its fields', () => {
    expect(
      serializeParameter(
        {
          name: 'q',
          in: 'querystring',
          serializationMime: 'application/x-www-form-urlencoded; charset=utf-8',
        },
        'term=a+b&tags=x%26y&tags=100%&flag',
      ),
    ).toEqual([
      { name: 'term', value: 'a b' },
      { name: 'tags', value: 'x&y' },
      { name: 'tags', value: '100%' },
      { name: 'flag', value: '' },
    ]);
  });

  it.each([
    ['a JSON object', 'application/json', { a: 1 }, [{ name: '', value: '{"a":1}' }]],
    ['text', 'application/jsonpath', '$.a[1:1]', [{ name: '', value: '$.a[1:1]' }]],
    ['empty text', 'text/plain', '', []],
  ])(
    'sends a querystring of another media type whole, without a name: %s',
    (_, serializationMime, value, pairs) => {
      expect(
        serializeParameter({ name: 'q', in: 'querystring', serializationMime }, value),
      ).toEqual(pairs);
    },
  );

  it.each(['query', 'header', 'cookie'] as const)(
    'form-encodes an object of a urlencoded content %s parameter into one value',
    (location) => {
      const param = {
        name: 'filter',
        in: location,
        serializationMime: 'application/x-www-form-urlencoded',
      };

      expect(serializeParameter(param, { status: 'open', q: 'a&b' })).toEqual([
        { name: 'filter', value: 'status=open&q=a%26b' },
      ]);
    },
  );

  it('sends other media types as text, and objects as JSON', () => {
    const param = { name: 'p', in: 'query', serializationMime: 'text/plain' } as const;

    expect(serializeParameter(param, 'a b')).toEqual([{ name: 'p', value: 'a b' }]);
    expect(serializeParameter(param, { a: 1 })).toEqual([{ name: 'p', value: '{"a":1}' }]);
  });

  it('renders structured items as JSON', () => {
    const point = { x: 1 };

    expect(serializeParameter({ name: 'p', in: 'query' }, [point])).toEqual([
      { name: 'p', value: '{"x":1}' },
    ]);
    expect(
      serializeParameter({ name: 'f', in: 'query', style: 'deepObject' }, { at: [point] }),
    ).toEqual([{ name: 'f[at]', value: '[{"x":1}]' }]);
  });

  it('writes nested deepObject members as nested brackets', () => {
    const value = {
      decibel: 80,
      category: { genre: 'rock', mood: { name: 'calm', since: null }, tags: ['a'] },
    };

    expect(serializeParameter({ name: 'meta', in: 'query', style: 'deepObject' }, value)).toEqual([
      { name: 'meta[decibel]', value: '80' },
      { name: 'meta[category][genre]', value: 'rock' },
      { name: 'meta[category][mood][name]', value: 'calm' },
      { name: 'meta[category][tags]', value: '["a"]' },
    ]);
  });

  it('keeps a nested deepObject member with nothing to expand as JSON', () => {
    expect(
      serializeParameter(
        { name: 'meta', in: 'query', style: 'deepObject' },
        { empty: {}, unset: { a: null } },
      ),
    ).toEqual([
      { name: 'meta[empty]', value: '{}' },
      { name: 'meta[unset]', value: '{"a":null}' },
    ]);
  });

  it('returns no pairs for null and undefined', () => {
    expect(serializeParameter({ name: 'x', in: 'query' }, null)).toEqual([]);
    expect(serializeParameter({ name: 'x', in: 'query' }, undefined)).toEqual([]);
  });
});

describe('fromSerializedParameter', () => {
  it.each([
    ['form', true, 'color=blue', [['color', 'blue']]],
    [
      'form',
      true,
      'color=blue&color=dark%20red',
      [
        ['color', 'blue'],
        ['color', 'dark red'],
      ],
    ],
    [
      'form',
      true,
      'R=100&G=200',
      [
        ['R', '100'],
        ['G', '200'],
      ],
    ],
    ['form', false, 'color=blue,black', [['color', 'blue,black']]],
    ['form', false, 'color=R,100,G,200', [['color', 'R,100,G,200']]],
    ['spaceDelimited', false, 'color=blue%20black', [['color', 'blue black']]],
    ['pipeDelimited', false, 'color=blue%7Cblack', [['color', 'blue|black']]],
    [
      'deepObject',
      true,
      'color%5BR%5D=100&color%5Bmix%5D%5BG%5D=200',
      [
        ['color[R]', '100'],
        ['color[mix][G]', '200'],
      ],
    ],
  ])(
    'reads a query value that is written back decoded, style %s, explode %s: %s',
    (style, explode, text, pairs) => {
      const param = color(style, explode);

      expect(
        serializeParameter(param, fromSerializedParameter(param, text, undefined, 'object')),
      ).toEqual(pairs.map(([name, value]) => ({ name, value })));
    },
  );

  it.each([
    ['simple', false, 'blue,dark%20red', 'blue,dark red'],
    ['simple', true, 'R=100,G=200', 'R=100,G=200'],
    ['label', false, '.blue', '.blue'],
    ['label', true, '.R=100.G=200', '.R=100.G=200'],
    ['matrix', false, ';color=blue,black', ';color=blue,black'],
    ['matrix', true, ';color=blue;color=black', ';color=blue;color=black'],
  ])(
    'reads a path value without the prefix that its style adds, style %s, explode %s: %s',
    (style, explode, text, expected) => {
      const param = color(style, explode, 'path');

      expect(parameterValue(param, fromSerializedParameter(param, text, undefined, 'object'))).toBe(
        expected,
      );
    },
  );

  it.each(['R=100; G=200', 'R=100&G=200'])('reads the members of a cookie object: %s', (text) => {
    expect(
      fromSerializedParameter({ name: 'prefs', in: 'cookie' }, text, undefined, 'object'),
    ).toEqual({
      R: '100',
      G: '200',
    });
  });

  it('keeps every value of a repeated member', () => {
    expect(
      fromSerializedParameter(
        { name: 'filter', in: 'query' },
        'tag=a&tag=b&tag=c&page=1',
        undefined,
        'object',
      ),
    ).toEqual({ tag: ['a', 'b', 'c'], page: '1' });
  });

  it('reads a scalar as one value even with separators in it', () => {
    expect(
      fromSerializedParameter({ name: 'q', in: 'query' }, 'q=a&b=c', undefined, 'string'),
    ).toBe('a&b=c');
  });

  it('reads one value of an exploded array as a list, and a joined array as its text', () => {
    expect(fromSerializedParameter(color('form', true), 'color=blue', undefined, 'array')).toEqual([
      'blue',
    ]);
    expect(
      fromSerializedParameter(color('form', false), 'color=blue,black', undefined, 'array'),
    ).toBe('blue,black');
  });

  it('reads the members of a deepObject also when the schema declares no object', () => {
    const param = color('deepObject', true);

    expect(
      fromSerializedParameter(param, 'color%5BR%5D=100&color[G]=200', undefined, 'string'),
    ).toEqual({
      R: '100',
      G: '200',
    });
    expect(fromSerializedParameter(param, 'R=100', undefined, 'string')).toEqual({ R: '100' });
  });

  it('reads a path value without the prefix of its style from dataValue', () => {
    const param = color('matrix', true, 'path');
    const members = { R: 100, G: 200 };

    expect(fromSerializedParameter(param, ';R=100;G=200', members, 'object')).toEqual(members);
    expect(fromSerializedParameter(param, 'dark%20red', undefined, 'string')).toBe('dark red');
  });

  it('takes the text as the value when it names nothing', () => {
    expect(fromSerializedParameter({ name: 'q', in: 'query' }, 'a%26b', undefined, 'object')).toBe(
      'a&b',
    );
    expect(fromSerializedParameter({ name: 'q', in: 'query' }, '', undefined, 'object')).toBe('');
  });
});

describe('parameterValue', () => {
  it('joins the values of several pairs with commas', () => {
    expect(parameterValue({ name: 'c', in: 'cookie' }, ['a', 'b'])).toBe('a,b');
  });

  it('keeps the member names when the pairs are named after object members', () => {
    expect(parameterValue({ name: 'prefs', in: 'cookie' }, { R: 100, G: 200 })).toBe(
      'R=100; G=200',
    );
    expect(parameterValue({ name: 'color', in: 'query' }, { R: 100, G: 200 })).toBe('R=100&G=200');
    expect(
      parameterValue(
        { name: 'q', in: 'querystring', serializationMime: 'application/x-www-form-urlencoded' },
        { term: 'a', filter: { status: 'on' } },
      ),
    ).toBe('term=a&filter[status]=on');
  });
});

describe('formatParameterExample', () => {
  it('joins query pairs as a query string and cookie pairs as a Cookie header', () => {
    expect(formatParameterExample({ name: 'color', in: 'query' }, ['blue', 'black'])).toBe(
      'color=blue&color=black',
    );
    expect(formatParameterExample({ name: 'color', in: 'cookie' }, ['blue', 'black'])).toBe(
      'color=blue; color=black',
    );
  });

  it('shows a whole querystring without the parameter name', () => {
    const param = { name: 'q', in: 'querystring', serializationMime: 'application/json' } as const;

    expect(formatParameterExample(param, { a: 1 })).toBe('{"a":1}');
  });

  it('gives the bare value for path and header parameters', () => {
    expect(formatParameterExample({ name: 'id', in: 'path', style: 'label' }, [1, 2])).toBe('.1,2');
    expect(formatParameterExample({ name: 'X-Id', in: 'header' }, 'abc')).toBe('abc');
  });
});
