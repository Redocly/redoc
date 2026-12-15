import { describe, expect, it } from 'vitest';

import { highlight } from '../useCodeHighlight.js';
import { DEFAULT_LANGUAGES, getSyntaxHighlightLang } from '../../utils/languages.js';
import { langFromMime } from '../../utils/media-type.js';

const languageOf = (html: string) => html.match(/data-language="([^"]+)"/)?.[1];

describe('highlight', () => {
  it('escapes source that would otherwise run as HTML', () => {
    const html = highlight('<img src=x onerror=alert(1)>', 'html');

    expect(html.replace(/<\/?(?:code|span)[^>]*>/g, '')).toBe('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img');
  });

  it('escapes source of an unknown language instead of passing it through raw', () => {
    const html = highlight('<script>alert(1)</script>', 'brainfuck');

    expect(languageOf(html)).toBe('plaintext');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it.each(
    [...DEFAULT_LANGUAGES.map((language) => language.label), 'C#+Newtonsoft', 'Java8+Apache']
      .map(getSyntaxHighlightLang)
      .filter((lang) => lang !== 'r'),
  )('has a grammar for the %s code-sample language', (lang) => {
    expect(languageOf(highlight('x', lang))).not.toBe('plaintext');
  });

  it.each([
    'application/json',
    'application/xml',
    'application/json-seq',
    'application/jsonl',
    'application/x-ndjson',
    'multipart/mixed',
    'text/event-stream',
    'application/yaml',
    'application/x-yaml',
  ])('has a grammar for the %s media type', (mediaType) => {
    expect(languageOf(highlight('x', langFromMime(mediaType)))).not.toBe('plaintext');
    expect(languageOf(highlight('x', mediaType))).not.toBe('plaintext');
  });

  it('highlights a curl sample as shell', () => {
    const html = highlight(
      "curl -i -X GET \\\n  -u <username>:<password> \\\n  'http://example.com/x'",
      'curl',
    );

    expect(languageOf(html)).toBe('shell');
    expect(html).toContain('th-command');
    expect(html).toContain('th-string');
    expect(html).toContain('&lt;username&gt;');
  });

  it('colors JSON keys as properties and values as strings', () => {
    const html = highlight('{"id": "abc", "count": 1}', 'json');

    expect(html).toContain(
      '<span class="th-token th-property" style="color: var(--code-block-tokens-property-string-color)">&quot;id&quot;</span>',
    );
    expect(html).toContain(
      '<span class="th-token th-string" style="color: var(--code-block-tokens-string-color)">&quot;abc&quot;</span>',
    );
    expect(html).toContain('th-number');
  });

  it('colors YAML keys as tags', () => {
    const html = highlight('id: abc', 'yaml');

    expect(html).toContain('style="color: var(--code-block-tokens-tag-color)">id</span>');
    expect(html).not.toContain('--code-block-tokens-property-string-color');
  });

  it.each([
    ['c', 'int main(void) { return puts("hi"); } // done'],
    ['cpp', 'class A { public: const char* s = "hi"; }; /* note */'],
    ['csharp', 'public class A { string s = "hi"; } // note'],
    ['elixir', 'defmodule A do\n  def f, do: "hi" # note\nend'],
    ['go', 'func main() { fmt.Println("hi") } // note'],
    ['graphql', 'query A { user(name: "hi") { id } } # note'],
    ['java', 'public class A { String s = "hi"; } // note'],
    ['kotlin', 'fun main() { val s = "hi" } // note'],
    ['objective-c', '@interface A : NSObject\nNSString *s = @"hi"; // note\n@end'],
    ['perl', 'sub f { my $s = "hi"; return $s; } # note'],
    ['php', '<?php function f() { return "hi"; } // note ?>'],
    ['ruby', 'def f\n  "hi" # note\nend'],
    ['scala', 'object A { val s = "hi" } // note'],
    ['swift', 'func f() -> String { return "hi" } // note'],
    ['python', 'def f():\n    return "hi"  # note'],
    ['javascript', 'const s = "hi"; // note'],
  ])('highlights %s keywords, strings and comments', (language, source) => {
    const html = highlight(source, language);

    expect(html).toContain('th-keyword');
    expect(html).toContain('th-string');
    expect(html).toContain('th-comment');
  });

  it('colors PowerShell comments, cmdlets, parameters, variables and operators', () => {
    const html = highlight(
      [
        '# A comment "With Quotes" in it',
        '$items = Invoke-RestMethod -Header @{Hello = 3} -Uri https://example.com/my-items#top',
        'if ($items.Count -gt 0 -and $true) { return [string]::Join(",", $items) }',
      ].join('\n'),
      'PowerShell',
    );
    const tokens = (name: string) =>
      Array.from(html.matchAll(new RegExp(`th-${name}"[^>]*>([^<]*)<`, 'g')), (match) => match[1]);

    expect(languageOf(html)).toBe('powershell');
    expect(tokens('comment')).toEqual(['# A comment &quot;With Quotes&quot; in it']);
    expect(tokens('function')).toEqual(['Invoke-RestMethod', 'Join']);
    expect(tokens('attr')).toEqual(['-Header', '-Uri']);
    expect(tokens('operator')).toEqual(['-gt', '-and']);
    expect(tokens('variable')).toEqual(['$items', '$items', '$items']);
    expect(tokens('literal')).toEqual(['$true']);
    expect(tokens('keyword')).toEqual(['if', 'return']);
    expect(tokens('type')).toEqual(['[string]']);
    expect(tokens('string')).toEqual(['&quot;,&quot;']);
  });

  it.each([
    ['a block comment', '<# one\n"two" #>', 'comment'],
    ['a here-string', '@"\nsay "hi" # no comment\n"@', 'string'],
    ['a quote escaped with a backtick', '"say `"hi`" # no comment"', 'string'],
    ['a doubled single quote', "'it''s # no comment'", 'string'],
    ['an unclosed block comment', '<# one\n"two"', 'comment'],
    ['an unclosed here-string', '@"\n# no comment', 'string'],
  ])('reads %s in PowerShell as one token per line', (_case, source, token) => {
    const html = highlight(source, 'pwsh');

    expect(html.match(/th-token th-\w+/g)).toEqual(
      source.split('\n').map(() => `th-token th-${token}`),
    );
  });

  it('leaves keywords and hyphenated folders inside unquoted PowerShell paths uncolored', () => {
    const html = highlight(
      'Get-Item C:\\my-dir\\data\\in\nGet-Content ./data/in\nforeach ($x in $y) {}',
      'pwsh',
    );

    expect(Array.from(html.matchAll(/th-keyword"[^>]*>([^<]*)</g), (match) => match[1])).toEqual([
      'foreach',
      'in',
    ]);
    expect(Array.from(html.matchAll(/th-function"[^>]*>([^<]*)</g), (match) => match[1])).toEqual([
      'Get-Item',
      'Get-Content',
    ]);
  });

  it('ends an empty PowerShell here-string at its closing line and starts a comment after a quote or bracket', () => {
    const html = highlight(`$a = @"\n"@\n$b = "x"#one\n[int]#two\n$c = @'\n'@\n$d = 1`, 'pwsh');
    const tokens = (name: string) =>
      Array.from(html.matchAll(new RegExp(`th-${name}"[^>]*>([^<]*)<`, 'g')), (match) => match[1]);

    expect(tokens('string')).toEqual(['@&quot;', '&quot;@', '&quot;x&quot;', '@&#39;', '&#39;@']);
    expect(tokens('comment')).toEqual(['#one', '#two']);
    expect(tokens('variable')).toEqual(['$a', '$b', '$c', '$d']);
  });

  it.each([
    ['`${`', '${a ', 40_000],
    ['`<#`', '<#a', 100_000],
    ['`@"`', '@"\na', 50_000],
    ["`@'`", "@'\na", 50_000],
  ])('scans a long run of unclosed PowerShell %s in linear time', (_opener, unit, count) => {
    const start = performance.now();
    highlight(unit.repeat(count), 'pwsh');

    expect(performance.now() - start).toBeLessThan(1000);
  });

  it('reads a `#` inside an Elixir sigil as part of the string, not a comment', () => {
    const html = highlight('Regex.match?(~r/#\\d+/i, s) # note', 'Elixir');
    const tokens = (name: string) =>
      Array.from(html.matchAll(new RegExp(`th-${name}"[^>]*>([^<]*)<`, 'g')), (match) => match[1]);

    expect(languageOf(html)).toBe('elixir');
    expect(tokens('string')).toEqual(['~r/#\\d+/i']);
    expect(tokens('comment')).toEqual(['# note']);
  });

  it('reads an escaped closing delimiter as part of an Elixir sigil', () => {
    const html = highlight('~s(a\\) # b) # note', 'elixir');
    const tokens = (name: string) =>
      Array.from(html.matchAll(new RegExp(`th-${name}"[^>]*>([^<]*)<`, 'g')), (match) => match[1]);

    expect(tokens('string')).toEqual(['~s(a\\) # b)']);
    expect(tokens('comment')).toEqual(['# note']);
  });

  it('maps aliases onto the grammars that carry them', () => {
    expect(languageOf(highlight('x', 'ex'))).toBe('elixir');
    expect(languageOf(highlight('x', 'exs'))).toBe('elixir');
    expect(languageOf(highlight('$a', 'ps'))).toBe('powershell');
    expect(languageOf(highlight('$a', 'ps1'))).toBe('powershell');
    expect(languageOf(highlight('int a;', 'c++'))).toBe('c');
    expect(languageOf(highlight('var a = 1;', 'C#'))).toBe('csharp');
    expect(languageOf(highlight('var a = 1;', 'C#+Newtonsoft'))).toBe('csharp');
    expect(languageOf(highlight('int a;', 'Java8+Apache'))).toBe('java');
    expect(languageOf(highlight('const a = 1;', 'Node.js'))).toBe('js');
    expect(languageOf(highlight('id a;', 'objectivec'))).toBe('objective-c');
    expect(languageOf(highlight('<a href="x"/>', 'xml'))).toBe('html');
    expect(languageOf(highlight('--boundary', 'multipart-mixed'))).toBe('http');
    expect(languageOf(highlight('data: 1', 'sse'))).toBe('yaml');
    expect(languageOf(highlight('{}', 'ndjson'))).toBe('json');
    expect(languageOf(highlight('x', 'clike'))).toBe('plaintext');
    expect(languageOf(highlight('x', undefined))).toBe('plaintext');
  });

  it('renders a CRLF line break as one line break, not two', () => {
    const html = highlight(
      '--frame\r\nContent-Type: text/plain\r\n\r\nhi\r\n--frame--',
      'multipart-mixed',
    );

    expect(html).not.toContain('\r');
    expect(html.match(/<span class="th-line line"/g)).toHaveLength(5);
  });

  it('numbers lines from `startLineNumber` only when asked', () => {
    const numbered = highlight('one\ntwo', 'text', { startLineNumber: 10, withLineNumbers: true });
    expect(numbered).toContain('data-line-number="10"');
    expect(numbered).toContain('data-line-number="11"');

    const plain = highlight('one\ntwo\n', 'text');
    expect(plain.match(/<span class="th-line line"/g)).toHaveLength(2);
    expect(plain).not.toContain('data-line-number');
  });

  it('never emits legacy `token` classes', () => {
    expect(highlight('const a = {"b": 1};', 'javascript')).not.toContain('class="token');
  });
});
