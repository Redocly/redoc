import { describe, expect, it } from 'vitest';

import { isStatusCode, sortedStatusCodes } from '../status-code.js';

describe('isStatusCode', () => {
  it('accepts numeric codes, `default`, and Nxx wildcards', () => {
    expect(isStatusCode('200')).toBe(true);
    expect(isStatusCode('404')).toBe(true);
    expect(isStatusCode('default')).toBe(true);
    expect(isStatusCode('2XX')).toBe(true);
    expect(isStatusCode('5xx')).toBe(true);
  });

  it('rejects vendor extensions, marker keys, and other non-status keys', () => {
    expect(isStatusCode('x-mock')).toBe(false);
    expect(isStatusCode('summary')).toBe(false);
    expect(isStatusCode('')).toBe(false);
  });
});

describe('sortedStatusCodes', () => {
  it('puts each range after the specific codes of its class and `default` last', () => {
    const responses = {
      default: {},
      '4XX': {},
      '2XX': {},
      'x-extension': {},
      '403': {},
      '201': {},
      '200': {},
      '5xx': {},
    };
    expect(sortedStatusCodes(responses)).toEqual([
      '200',
      '201',
      '2XX',
      '403',
      '4XX',
      '5xx',
      'default',
    ]);
  });
});
