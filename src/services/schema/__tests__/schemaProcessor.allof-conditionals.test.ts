import { describe, it, expect } from 'vitest';

import type { Document, PropertyType, SwitcherType } from '../../../types/schema.js';

import { schemaProcessor } from '../schemaProcessor.js';

const doc = { openapi: '3.1.0', info: { title: '', version: '1.0' }, paths: {} } as Document;

function requireSwitcher(property: PropertyType | { switcher?: SwitcherType }): SwitcherType {
  if (!property.switcher) throw new Error('expected switcher');
  return property.switcher;
}

describe('schemaProcessor allOf with if/then/else', () => {
  it('keeps every if/then branch in allOf instead of overwriting earlier ones with the last', () => {
    const result = schemaProcessor(
      {
        type: 'object',
        properties: {
          street_address: { type: 'string' },
          country: { type: 'string', enum: ['US', 'CA'] },
        },
        allOf: [
          {
            if: { title: 'US', properties: { country: { const: 'US' } } },
            then: { properties: { zip: { type: 'string', pattern: '[0-9]{5}' } } },
          },
          {
            if: { title: 'Canada', properties: { country: { const: 'CA' } } },
            then: { properties: { postal: { type: 'string', pattern: '[A-Z][0-9][A-Z]' } } },
          },
        ],
      },
      doc,
    );

    const outer = requireSwitcher(result);
    expect(Object.keys(outer.options)).toEqual(['US', 'case 2']);

    const us = outer.options['US'];
    expect(us.properties?.zip.pattern).toBe('[0-9]{5}');
    expect(us.properties?.street_address.type).toBe('string');

    const nestedFromFallback = requireSwitcher(outer.options['case 2']);
    expect(Object.keys(nestedFromFallback.options)).toEqual(['Canada', 'case 2']);
    expect(nestedFromFallback.options['Canada'].properties?.postal.pattern).toBe('[A-Z][0-9][A-Z]');
    expect(nestedFromFallback.options['case 2'].properties?.postal).toBeUndefined();
  });

  it('does not leak else from an earlier allOf conditional into a later if/then without else', () => {
    const result = schemaProcessor(
      {
        type: 'object',
        properties: { kind: { type: 'string' } },
        allOf: [
          {
            if: { title: 'HasPhone', properties: { hasPhone: { const: true } } },
            then: { properties: { phone: { type: 'string' } } },
            else: { title: 'NoPhone', properties: { fallbackNote: { type: 'string' } } },
          },
          {
            if: { title: 'HasEmail', properties: { hasEmail: { const: true } } },
            then: { properties: { email: { type: 'string' } } },
          },
        ],
      },
      doc,
    );

    const outer = requireSwitcher(result);
    expect(Object.keys(outer.options)).toEqual(['HasPhone', 'NoPhone']);
    expect(outer.options['HasPhone'].properties?.phone.type).toBe('string');
    expect(outer.options['HasPhone'].properties?.fallbackNote).toBeUndefined();

    const noPhone = outer.options['NoPhone'];
    expect(noPhone.properties?.fallbackNote.type).toBe('string');
    const inner = requireSwitcher(noPhone);
    expect(Object.keys(inner.options)).toEqual(['HasEmail', 'case 2']);
    expect(inner.options['HasEmail'].properties?.email.type).toBe('string');
    expect(inner.options['HasEmail'].properties?.fallbackNote.type).toBe('string');
    expect(inner.options['case 2'].properties?.email).toBeUndefined();
  });

  it('supports conditional branches referenced via $ref inside allOf', () => {
    const customDoc = {
      ...doc,
      components: {
        schemas: {
          CondA: {
            if: { 'x-displayName': 'Alpha', properties: { a: { type: 'string' } } },
            then: { required: ['a'], properties: { alphaExtra: { type: 'string' } } },
          },
          CondB: {
            if: { 'x-displayName': 'Beta', properties: { b: { type: 'string' } } },
            then: { required: ['b'], properties: { betaExtra: { type: 'number' } } },
          },
        },
      },
    } as unknown as Document;

    const result = schemaProcessor(
      {
        type: 'object',
        properties: { base: { type: 'string' } },
        allOf: [
          { $ref: '#/components/schemas/CondA' },
          { $ref: '#/components/schemas/CondB' },
        ],
      },
      customDoc,
    );

    const outer = requireSwitcher(result);
    expect(Object.keys(outer.options)).toEqual(['Alpha', 'case 2']);
    const alpha = outer.options['Alpha'];
    expect(alpha.properties?.a.isRequired).toBe(true);
    expect(alpha.properties?.alphaExtra.type).toBe('string');

    const inner = requireSwitcher(alpha);
    expect(Object.keys(inner.options)).toEqual(['Beta', 'case 2']);
    expect(inner.options['Beta'].properties?.b.isRequired).toBe(true);
    expect(inner.options['Beta'].properties?.betaExtra.type).toBe('number');
  });

  it('supports nested allOf containing if/then branches', () => {
    const result = schemaProcessor(
      {
        type: 'object',
        properties: { id: { type: 'string' } },
        allOf: [
          {
            allOf: [
              {
                if: { title: 'First', properties: { x: { type: 'string' } } },
                then: { required: ['x'] },
              },
            ],
          },
          {
            if: { title: 'Second', properties: { y: { type: 'number' } } },
            then: { required: ['y'] },
          },
        ],
      },
      doc,
    );

    const outer = requireSwitcher(result);
    expect(Object.keys(outer.options)).toEqual(['First', 'case 2']);
    const inner = requireSwitcher(outer.options['First']);
    expect(Object.keys(inner.options)).toEqual(['Second', 'case 2']);
    expect(inner.options['Second'].properties?.x.isRequired).toBe(true);
    expect(inner.options['Second'].properties?.y.isRequired).toBe(true);
  });

  it('keeps an if/then/else branch when combined with oneOf in allOf or on the same schema', () => {
    const fromAllOf = schemaProcessor(
      {
        type: 'object',
        properties: { id: { type: 'string' } },
        allOf: [
          {
            oneOf: [
              { title: 'Personal', properties: { name: { type: 'string' } } },
              { title: 'Business', properties: { company: { type: 'string' } } },
            ],
          },
          {
            if: { title: 'TaxExempt', properties: { taxId: { type: 'string' } } },
            then: { required: ['taxId'] },
          },
        ],
      },
      doc,
    );

    const outer = requireSwitcher(fromAllOf);
    expect(Object.keys(outer.options)).toEqual(['Personal', 'Business']);
    const inner = requireSwitcher(outer.options['Personal']);
    expect(Object.keys(inner.options)).toEqual(['TaxExempt', 'case 2']);
    expect(inner.options['TaxExempt'].properties?.taxId.isRequired).toBe(true);

    const sameNode = schemaProcessor(
      {
        type: 'object',
        oneOf: [
          { title: 'Personal', properties: { name: { type: 'string' } } },
          { title: 'Business', properties: { company: { type: 'string' } } },
        ],
        if: { title: 'TaxExempt', properties: { taxId: { type: 'string' } } },
        then: { required: ['taxId'] },
      },
      doc,
    );
    expect(Object.keys(requireSwitcher(sameNode).options)).toEqual(['Personal', 'Business']);
    expect(Object.keys(requireSwitcher(requireSwitcher(sameNode).options['Business']).options)).toEqual([
      'TaxExempt',
      'case 2',
    ]);
  });

  it('keeps single if/then/else in allOf rendering through the conditional switcher', () => {
    const result = schemaProcessor(
      {
        type: 'object',
        required: ['a'],
        properties: { a: { type: 'string' } },
        allOf: [
          {
            if: { required: ['b'], properties: { b: { type: 'string' } } },
            then: { required: ['c'], properties: { c: { type: 'string' } } },
            else: { properties: { d: { type: 'string' } } },
          },
        ],
      },
      doc,
    );

    const sw = requireSwitcher(result);
    expect(Object.keys(sw.options)).toEqual(['case 1', 'case 2']);
    expect(Object.keys(sw.options['case 1'].properties ?? {}).sort()).toEqual(['a', 'b', 'c']);
    expect(Object.keys(sw.options['case 2'].properties ?? {}).sort()).toEqual(['a', 'd']);
  });

  it('handles a nested property schema whose allOf has multiple if/then branches', () => {
    const result = schemaProcessor(
      {
        type: 'object',
        properties: {
          config: {
            type: 'object',
            properties: { mode: { type: 'string' } },
            allOf: [
              {
                if: { title: 'ModeA', properties: { aOpt: { type: 'string' } } },
                then: { required: ['aOpt'] },
              },
              {
                if: { title: 'ModeB', properties: { bOpt: { type: 'string' } } },
                then: { required: ['bOpt'] },
              },
            ],
          },
        },
      },
      doc,
    );

    const config = result.properties?.config;
    if (!config) throw new Error('expected config property');
    const outer = requireSwitcher(config);
    expect(Object.keys(outer.options)).toEqual(['ModeA', 'case 2']);
    expect(Object.keys(requireSwitcher(outer.options['ModeA']).options)).toEqual([
      'ModeB',
      'case 2',
    ]);
  });

  it('does not alter an example or default object containing allOf and if/then keys', () => {
    const payload = {
      allOf: [
        { if: { a: 1 }, then: { b: 2 } },
        { if: { c: 3 }, then: { d: 4 } },
      ],
    };
    const result = schemaProcessor({ type: 'object', example: payload, default: payload }, doc);
    expect(result.example).toEqual(payload);
    expect(result.default).toEqual(JSON.stringify(payload));
  });

  it('keeps an if/then/else branch when combined with anyOf in allOf', () => {
    const result = schemaProcessor(
      {
        type: 'object',
        properties: { id: { type: 'string' } },
        allOf: [
          {
            anyOf: [
              { title: 'Sms', properties: { phone: { type: 'string' } } },
              { title: 'Push', properties: { token: { type: 'string' } } },
            ],
          },
          {
            if: { title: 'Verified', properties: { verified: { const: true } } },
            then: { required: ['verified'] },
          },
        ],
      },
      doc,
    );

    const outer = requireSwitcher(result);
    expect(Object.keys(outer.options)).toEqual(['Sms', 'Push']);
    expect(Object.keys(requireSwitcher(outer.options['Sms']).options)).toEqual([
      'Verified',
      'case 2',
    ]);
  });

  it('handles boolean false branches inside multi-conditional allOf', () => {
    const result = schemaProcessor(
      {
        type: 'object',
        properties: { kind: { type: 'string' } },
        allOf: [
          {
            if: { title: 'Allowed', properties: { a: { type: 'string' } } },
            then: { properties: { extra: { type: 'string' } } },
            else: false as unknown as Record<string, unknown>,
          },
          {
            if: { title: 'Flagged', properties: { flag: { const: true } } },
            then: { required: ['flag'] },
          },
        ],
      },
      doc,
    );

    const outer = requireSwitcher(result);
    expect(Object.keys(outer.options)).toEqual(['Allowed', 'no value allowed']);
    expect(Object.keys(requireSwitcher(outer.options['Allowed']).options)).toEqual([
      'Flagged',
      'case 2',
    ]);
  });

  it('preserves implicit and explicit discriminator variants alongside allOf conditionals', () => {
    const implicitDoc = {
      ...doc,
      components: {
        schemas: {
          Pet: {
            type: 'object',
            discriminator: { propertyName: 'petType' },
            properties: { petType: { type: 'string' } },
            allOf: [
              { if: { properties: { petType: { const: 'cat' } } }, then: { required: ['petType'] } },
              { if: { properties: { petType: { const: 'dog' } } }, then: { required: ['petType'] } },
            ],
          },
          Cat: {
            allOf: [
              { $ref: '#/components/schemas/Pet' },
              { type: 'object', properties: { meow: { type: 'boolean' } } },
            ],
          },
        },
      },
    } as unknown as Document;

    const implicit = schemaProcessor({ $ref: '#/components/schemas/Pet' }, implicitDoc, {
      rootJsonPointer: '#/components/schemas/Pet',
    });
    expect(requireSwitcher(implicit).type).toBe('discriminator');
    expect(Object.keys(requireSwitcher(implicit).options)).toEqual(['Cat']);

    const explicitDoc = {
      ...doc,
      components: {
        schemas: {
          Cat: { type: 'object', properties: { petType: { type: 'string' }, meow: { type: 'boolean' } } },
          Dog: { type: 'object', properties: { petType: { type: 'string' }, bark: { type: 'boolean' } } },
        },
      },
    } as unknown as Document;

    const explicit = schemaProcessor(
      {
        type: 'object',
        discriminator: {
          propertyName: 'petType',
          mapping: { cat: '#/components/schemas/Cat', dog: '#/components/schemas/Dog' },
        },
        oneOf: [{ $ref: '#/components/schemas/Cat' }, { $ref: '#/components/schemas/Dog' }],
        allOf: [
          { if: { properties: { tag: { type: 'string' } } }, then: { required: ['tag'] } },
        ],
      },
      explicitDoc,
    );
    expect(requireSwitcher(explicit).type).toBe('discriminator');
    expect(Object.keys(requireSwitcher(explicit).options)).toEqual(['cat', 'dog']);
  });
});
