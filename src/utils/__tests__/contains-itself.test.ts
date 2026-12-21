import { describe, expect, it } from 'vitest';

import { containsItself } from '../contains-itself.js';

describe('containsItself', () => {
  it('is true for an object that contains itself directly, through others or in an array', () => {
    const direct: Record<string, unknown> = {};
    direct.self = direct;
    const tree: Record<string, unknown> = { type: 'object' };
    tree.properties = { children: { type: 'array', anyOf: [{ items: tree }] } };

    expect(containsItself(direct)).toBe(true);
    expect(containsItself(tree)).toBe(true);
    expect(containsItself({ schemas: { tree } })).toBe(true);
  });

  it('is false for an object that only repeats at several places', () => {
    const address = { type: 'object', properties: { city: { type: 'string' } } };
    const order = { properties: { billing: address, shipping: address, all: [address, address] } };

    expect(containsItself(order)).toBe(false);
  });

  it('is false for a cycle through an extension', () => {
    const schema: Record<string, unknown> = { type: 'object' };
    schema.properties = { child: { type: 'object', 'x-parent': schema } };

    expect(containsItself(schema)).toBe(false);
  });

  it('is false for a cycle through an extension of a property named properties', () => {
    const schema: Record<string, unknown> = { type: 'object' };
    schema.properties = { properties: { type: 'object', 'x-parent': schema } };

    expect(containsItself(schema)).toBe(false);
  });

  it('is true for a cycle through a property whose name starts with x-', () => {
    const schema: Record<string, unknown> = { type: 'object' };
    schema.properties = { 'x-parent': schema };

    expect(containsItself(schema)).toBe(true);
  });

  it.each(['syntax = "proto3";', true, false, undefined])('is false for %j', (value) => {
    expect(containsItself(value)).toBe(false);
  });

  it('is false for a recursive $ref', () => {
    expect(
      containsItself({ Node: { properties: { child: { $ref: '#/components/schemas/Node' } } } }),
    ).toBe(false);
  });

  it('answers for a chain deeper than the call stack', () => {
    const root: Record<string, unknown> = {};
    let last = root;
    for (let i = 0; i < 100_000; i++) last = last.next = {} as Record<string, unknown>;

    expect(containsItself(root)).toBe(false);
  });
});
