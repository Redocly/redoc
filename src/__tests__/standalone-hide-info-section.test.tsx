import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import type { RawApiDocsOptions } from '../types/options.js';
import type { ApiItem } from '../types/store.js';

import RedoclyApiDocsStandalone from '../RedoclyApiDocsStandalone.js';
import { buildItems } from '../adapters/build.js';
import { markdocParser } from '../components/markdoc/markdocParser.js';

const OPTIONS = { specType: 'openapi' } as RawApiDocsOptions;

async function renderMenu(
  hideInfoSection: boolean,
  order: (items: ApiItem[]) => ApiItem[] = (items) => items,
): Promise<HTMLElement> {
  const { items, store } = await buildItems({
    type: 'openapi',
    document: {
      openapi: '3.1.0',
      info: { title: 'Zanzibar Cafe', version: '1.0' },
      tags: [{ name: 'Orders' }],
      paths: { '/orders': { get: { tags: ['Orders'], summary: 'List orders', responses: {} } } },
    },
    basePath: '/',
    options: OPTIONS,
    markdownParser: markdocParser,
  });
  let container!: HTMLElement;
  await act(async () => {
    ({ container } = render(
      <RedoclyApiDocsStandalone
        items={order(items)}
        store={store}
        basePath="/"
        options={{ ...OPTIONS, hideInfoSection }}
        telemetryConfig={{ disabled: true }}
      />,
    ));
  });
  return container.querySelector('.menu-content') as HTMLElement;
}

afterEach(() => {
  cleanup();
});

describe('standalone side menu with hideInfoSection', () => {
  it('lists the API title only when the overview is shown', async () => {
    expect(await renderMenu(false)).toHaveTextContent('Zanzibar Cafe');
    cleanup();

    const menu = await renderMenu(true);
    expect(menu).not.toHaveTextContent('Zanzibar Cafe');
    expect(menu).toHaveTextContent('Orders');
  });

  it('leaves out the overview by its link, also when it is not the first item', async () => {
    const menu = await renderMenu(true, ([overview, ...rest]) => [...rest, overview]);

    expect(menu).not.toHaveTextContent('Zanzibar Cafe');
    expect(menu).toHaveTextContent('Orders');
  });
});
