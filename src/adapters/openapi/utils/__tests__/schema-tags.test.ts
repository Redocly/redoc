import { describe, it, expect } from 'vitest';

import type { OpenAPIDefinition } from '../../../../types/openapi.js';

import { indexSchemaNamesByTag } from '../schema-tags.js';

function documentWithSchemas(schemas: Record<string, unknown>): OpenAPIDefinition {
  return {
    openapi: '3.0.0',
    info: { title: 'T', version: '1' },
    components: { schemas },
  } as unknown as OpenAPIDefinition;
}

describe('indexSchemaNamesByTag', () => {
  const doc = documentWithSchemas({
    Alpha: { type: 'string' },
    Beta: { type: 'object', 'x-tags': ['Other'] },
    Gamma: { type: 'number', 'x-tags': ['Schemas', 'Other'] },
  });

  it('puts untagged schemas into schemaDefinitionsTagName and lists x-tagged schemas under matching tags', () => {
    expect(indexSchemaNamesByTag(doc, 'Schemas')).toEqual(
      new Map([
        ['Schemas', ['Alpha', 'Gamma']],
        ['Other', ['Beta', 'Gamma']],
      ]),
    );
  });

  it('when schemaDefinitionsTagName is unset, only explicit x-tags assign schemas to tags', () => {
    expect(indexSchemaNamesByTag(doc, undefined).get('Schemas')).toEqual(['Gamma']);
  });

  it('lists a schema once under a tag that its x-tags repeats', () => {
    const document = documentWithSchemas({ Twice: { 'x-tags': ['Pets', 'Pets'] } });

    expect(indexSchemaNamesByTag(document, undefined)).toEqual(new Map([['Pets', ['Twice']]]));
  });

  it('puts a schema with an empty x-tags into schemaDefinitionsTagName', () => {
    const document = documentWithSchemas({
      Empty: { type: 'object', 'x-tags': [] },
      Tagged: { type: 'object', 'x-tags': ['Other'] },
    });

    expect(indexSchemaNamesByTag(document, 'Schemas').get('Schemas')).toEqual(['Empty']);
  });

  it('skips schemas that are not objects, non-string tags, and treats an x-tags that is not a list as absent', () => {
    const document = documentWithSchemas({
      Missing: null,
      Text: 'not a schema',
      Loose: { type: 'object', 'x-tags': 'Other' },
      Numbered: { type: 'object', 'x-tags': [42] },
    });

    expect(indexSchemaNamesByTag(document, 'Schemas')).toEqual(new Map([['Schemas', ['Loose']]]));
  });
});
