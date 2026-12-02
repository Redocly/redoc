import { describe, expect, it, vi } from 'vitest';

import type * as PlainTextModule from '../isPlainText.js';

import { extractFullText } from '../markdoc.js';
import { hasStrippedSyntax } from '../isPlainText.js';

const TOKENS = [
  'word',
  'Plain',
  'x',
  '42',
  ' ',
  '  ',
  '\t',
  '\n',
  '\r\n',
  '\n\n',
  ' ',
  ' ',
  '-',
  '--',
  '---',
  ' - ',
  '+',
  '*',
  '**',
  '1.',
  '2)',
  '#',
  '## ',
  '>',
  '> ',
  '`',
  '```',
  '\\',
  '\\*',
  '[',
  ']',
  '(',
  ')',
  '[a](b)',
  '![i](u)',
  '<br>',
  '<p>',
  '</p>',
  '<b>',
  '<span class="s">',
  '<custom>',
  '{%',
  '%}',
  '{% badge text="beta" /%}',
  '{% if $x %}',
  '_',
  '~',
  '|',
  ':',
  '.',
  ',',
  '!',
  'é',
  'Σ',
];

function generatedStrings(count: number): string[] {
  let seed = 7;
  const next = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return seed / 2 ** 32;
  };
  return Array.from({ length: count }, () =>
    Array.from({ length: 1 + Math.floor(next() * 12) }, () =>
      next() < 0.5
        ? TOKENS[Math.floor(next() * 4)] + TOKENS[4]
        : TOKENS[Math.floor(next() * TOKENS.length)],
    ).join(''),
  );
}

const EDGE_CASES = [
  '',
  '   ',
  'Plain words, nothing else.',
  'Intro\n---\nmore',
  'Intro\n  - - -\nmore',
  'a -- b',
  '3 apples',
  'Items:\n1. one\n2) two',
  'a\r- b',
  'a + b',
  '\t# Heading',
  'x * y',
  'a\\b',
  'x > y',
  'a < b',
  'See [the guide](https://example.com)',
  'Use `code` here',
  '**bold** and *em*',
  'Line one\n\nLine two',
  '{% badge text="beta" /%} text',
];

async function slowPathExtractFullText(): Promise<typeof extractFullText> {
  vi.resetModules();
  vi.doMock('../isPlainText.js', async (importOriginal) => ({
    ...(await importOriginal<typeof PlainTextModule>()),
    hasStrippedSyntax: () => true,
  }));
  const slow = (await import('../markdoc.js')).extractFullText;
  vi.doUnmock('../isPlainText.js');
  vi.resetModules();
  return slow;
}

describe('the plain-text fast path of a description string', () => {
  it('gives the text of the full strip for edge cases and 2,000 generated strings', async () => {
    const slow = await slowPathExtractFullText();
    const inputs = [...EDGE_CASES, ...generatedStrings(2_000)];
    const differing = inputs.filter((input) => extractFullText(input) !== slow(input));
    const fastPath = inputs.filter((input) => !hasStrippedSyntax(input));
    const stripped = inputs.filter((input) => slow(input) !== input.replace(/\s+/g, ' ').trim());

    expect(differing).toEqual([]);
    expect(fastPath.length).toBeGreaterThan(200);
    expect(stripped.length).toBeGreaterThan(500);
  });

  it('takes the full strip for a thematic break that the plain-text check of the adapters accepts', () => {
    expect(hasStrippedSyntax('Intro\n---\nmore')).toBe(true);
    expect(extractFullText('Intro\n---\nmore')).toBe('Intro more');
  });

  it('takes the fast path for a string without syntax and normalizes its whitespace', () => {
    expect(hasStrippedSyntax('Plain words,\n  nothing else. ')).toBe(false);
    expect(extractFullText('Plain words,\n  nothing else. ')).toBe('Plain words, nothing else.');
  });
});
