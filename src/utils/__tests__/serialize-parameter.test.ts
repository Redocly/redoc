import { describe, it, expect } from 'vitest';

import type { SerializableParameter } from '../serialize-parameter.js';

import {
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
      { name: 'tags', value: 'x,y' },
      { name: 'filter[status]', value: 'on' },
    ]);
  });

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
      serializeParameter({ name: 'f', in: 'query', style: 'deepObject' }, { at: point }),
    ).toEqual([{ name: 'f[at]', value: '{"x":1}' }]);
  });

  it('returns no pairs for null and undefined', () => {
    expect(serializeParameter({ name: 'x', in: 'query' }, null)).toEqual([]);
    expect(serializeParameter({ name: 'x', in: 'query' }, undefined)).toEqual([]);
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

  it('gives the bare value for path and header parameters', () => {
    expect(formatParameterExample({ name: 'id', in: 'path', style: 'label' }, [1, 2])).toBe('.1,2');
    expect(formatParameterExample({ name: 'X-Id', in: 'header' }, 'abc')).toBe('abc');
  });
});
