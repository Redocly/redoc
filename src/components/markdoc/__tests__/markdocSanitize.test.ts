import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

import type { ReactElement } from 'react';

import { createMarkdocAdapter } from '../markdocAdapter.js';

// Runs in Node, where server rendering happens: no browser DOM is available.
function renderDescription(source: string, sanitize: boolean): string {
  const adapter = createMarkdocAdapter(undefined, { sanitize });
  return renderToStaticMarkup(adapter.render(adapter.parse(source)) as ReactElement);
}

describe('sanitize: true in server rendering', () => {
  it.each([
    ['a script element', 'Text <script>alert(1)</script>', /<script|alert/i],
    ['a javascript: link', 'Text <a href="javascript:alert(1)">link</a>', /javascript:|href/i],
    [
      'a javascript: link with a leading separator',
      "Text <a href='\u2028javascript:alert(1)'>link</a>",
      /javascript:|href/i,
    ],
    [
      'an iframe with srcdoc',
      'Text <iframe srcdoc="<script>alert(1)</script>"></iframe>',
      /iframe|alert/i,
    ],
    [
      'a javascript: link in SVG',
      'Text <svg><a xlink:href="javascript:alert(1)">x</a></svg>',
      /javascript:/i,
    ],
    [
      'a data: link',
      'Text <a href="data:text/html,<script>alert(1)</script>">link</a>',
      /data:|href/i,
    ],
    [
      'a javascript: image source',
      'Text <img src="javascript:alert(1)" alt="logo">',
      /javascript:/i,
    ],
    [
      'a form action',
      'Text <form action="javascript:alert(1)"><button>Go</button></form>',
      /javascript:/i,
    ],
    [
      'a form name that replaces a document method',
      'Text <form name="getElementById"><button>Go</button></form>',
      /getElementById/,
    ],
    [
      'an image name that replaces a document property',
      'Text <img name="cookie" alt="logo">',
      /cookie/,
    ],
    [
      'an image tag name, which the HTML parser reads as img',
      'Text <image name="cookie" alt="logo"></image>',
      /cookie/,
    ],
    [
      'a style element and its CSS',
      'Text <style>body { background-color: blue }</style>',
      /<style|background-color/i,
    ],
    [
      'a style element in SVG',
      'Text <svg><style>body { background-color: blue }</style></svg>',
      /<style|background-color/i,
    ],
  ])('removes %s', (_case, source, unsafe) => {
    const html = renderDescription(source, true);

    expect(html).not.toMatch(unsafe);
    expect(html).toContain('Text');
  });

  it('keeps the text of a removed element unless its content is unsafe too', () => {
    const html = renderDescription(
      '<custom-badge>Beta</custom-badge> <noscript>hidden</noscript>',
      true,
    );

    expect(html).toContain('Beta');
    expect(html).not.toMatch(/custom-badge|hidden/);
  });

  it('keeps safe HTML', () => {
    const source = [
      '<div class="note" style="color: red" data-kind="tip" aria-label="Tip" title="Tip: read">',
      '<b>Bold</b> <a href="https://example.com/docs">docs</a> <a href="#section/auth">auth</a> <a name="legacy">old</a>',
      '<a href="/openapi.yaml" download>spec</a> <table><tr><td nowrap>cell</td></tr></table>',
      '<img src="data:image/png;base64,AAAA" alt="logo" width="10">',
      '<svg viewBox="0 0 10 10"><filter id="f"><feMerge></feMerge></filter><circle cx="5" cy="5" r="4" fill="red"></circle></svg>',
      '<details open><summary>More</summary>Hidden text</details>',
      '<input type="checkbox" name="agree" checked value="yes">',
      '</div>',
    ].join('\n');

    expect(renderDescription(source, true)).toBe(renderDescription(source, false));
  });

  it('sanitizes ASTs that were parsed without sanitize enabled', () => {
    const unsanitized = createMarkdocAdapter(undefined, { sanitize: false });
    const sanitized = createMarkdocAdapter(undefined, { sanitize: true });
    const ast = unsanitized.parse(
      'Text <iframe srcdoc="<script>alert(1)</script>"></iframe> <a href="javascript:alert(1)">link</a>',
    );

    const html = renderToStaticMarkup(sanitized.render(ast) as ReactElement);

    expect(html).not.toMatch(/iframe|javascript:|href/i);
    expect(html).toContain('Text');
    expect(html).toContain('link');
  });

  it.each([
    ['created without options', undefined, { sanitize: true }],
    ['created with sanitize: true', { sanitize: true }, { sanitize: false }],
  ])(
    'sanitizes when either the adapter options or the render options enable it: %s',
    (_, adapterOptions, renderOptions) => {
      const adapter = createMarkdocAdapter(undefined, adapterOptions);
      const ast = adapter.parse('Text <iframe srcdoc="<script>alert(1)</script>"></iframe>');

      const html = renderToStaticMarkup(adapter.render(ast, renderOptions) as ReactElement);

      expect(html).not.toMatch(/iframe|alert/i);
      expect(html).toContain('Text');
    },
  );
});
