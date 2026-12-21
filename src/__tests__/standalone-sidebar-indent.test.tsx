import { expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { ServerStyleSheet } from 'styled-components';

import type { RawApiDocsOptions } from '../types/options.js';

import RedoclyApiDocsStandalone from '../RedoclyApiDocsStandalone.js';

it('indents each sidebar level by 12px, from a root rule that a site can override', () => {
  const sheet = new ServerStyleSheet();
  try {
    renderToString(
      sheet.collectStyles(
        createElement(
          MemoryRouter,
          null,
          createElement(RedoclyApiDocsStandalone, {
            items: [],
            store: { schemaStore: {}, exampleStore: {}, securitySchemeStore: {} },
            basePath: '/',
            options: { specType: 'openapi' } as RawApiDocsOptions,
            telemetryConfig: { disabled: true },
          }),
        ),
      ),
    );
    const rules = sheet
      .getStyleTags()
      .split('}')
      .filter((rule) => rule.includes('--menu-item-nested-offset:'));
    const [selector, declarations] = rules[rules.length - 1].split('{');
    const values = declarations.match(/--menu-item-nested-offset:[^;]+/g) ?? [];

    expect(selector.trim()).toMatch(/(?:^|[\s>])(?::where\(:root\)|:root)$/);
    expect(values[values.length - 1]).toBe('--menu-item-nested-offset:var(--spacing-sm)');
  } finally {
    sheet.seal();
  }
});
