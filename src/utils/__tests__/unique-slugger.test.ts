import { describe, expect, it } from 'vitest';

import { createUniqueSlugger } from '../unique-slugger.js';

describe('createUniqueSlugger', () => {
  it('suffixes names that slugify alike, the first one keeping the plain slug', () => {
    const slugger = createUniqueSlugger();

    expect(['Pets', 'pets', 'PETS'].map((name) => slugger(name, '/api'))).toEqual([
      '/api/pets',
      '/api/pets-1',
      '/api/pets-2',
    ]);
  });

  it('drops the "/" at the end of a name that has no Latin letters', () => {
    expect(createUniqueSlugger()('日本/', '/api')).toBe('/api/日本');
  });

  it('keeps the plain slug for a known name without the "/" that the other name dropped', () => {
    const names = ['日本/', '日本'];
    const slugger = createUniqueSlugger(names);

    expect(names.map((name) => slugger(name, '/api'))).toEqual(['/api/日本-1', '/api/日本']);
  });

  it('skips a suffix that is the plain slug of a known name slugged later', () => {
    const names = ['Pets', 'pets', 'Pets 1'];
    const slugger = createUniqueSlugger(names);

    expect(names.map((name) => slugger(name, '/api'))).toEqual([
      '/api/pets',
      '/api/pets-2',
      '/api/pets-1',
    ]);
  });

  it('replaces # with _ in a name slugify cannot transliterate', () => {
    expect(createUniqueSlugger()('日本#語', '/api')).toBe('/api/日本_語');
  });

  it('encodes backslashes in slugs', () => {
    const names = ['\\', '\\ '];
    const slugger = createUniqueSlugger(names);

    expect(names.map((name) => slugger(name, '/api'))).toEqual(['/api/%5C', '/api/%5C-1']);
  });

  it('returns the same slug for a repeated name and key', () => {
    const slugger = createUniqueSlugger();

    expect(slugger('Pets', '/api')).toBe(slugger('Pets', '/api'));
  });
});
