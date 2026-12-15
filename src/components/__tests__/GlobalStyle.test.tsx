import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ServerStyleSheet } from 'styled-components';

import { GlobalStyle } from '../GlobalStyle.js';

describe('GlobalStyle', () => {
  it('turns off font ligatures in code elements', () => {
    const sheet = new ServerStyleSheet();
    try {
      renderToStaticMarkup(sheet.collectStyles(createElement(GlobalStyle)));
      expect(sheet.getStyleTags()).toMatch(
        /:is\(code, kbd, samp, pre\)\{[^}]*font-variant-ligatures:none;/,
      );
    } finally {
      sheet.seal();
    }
  });
});
