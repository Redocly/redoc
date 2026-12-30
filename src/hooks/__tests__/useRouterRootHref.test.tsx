import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { MemoryRouter } from 'react-router';

import type { ReactNode } from 'react';
import type { MarkdownAdapter } from '../../contexts/markdownAdapter.js';

import { RedoclyApiDocsComponent } from '../../RedoclyApiDocs.js';
import { routerRootHrefAtom } from '../useRouterRootHref.js';

vi.mock('../../pages/EntryPage.js', () => ({ EntryPage: () => null }));

const markdownAdapter: MarkdownAdapter = {
  parse: (source) => source,
  render: () => null as ReactNode,
};

afterEach(cleanup);

describe('routerRootHrefAtom', () => {
  it.each([
    { basename: '/', url: '/docs', rootHref: '' },
    { basename: '/prefix', url: '/prefix/docs', rootHref: '/prefix' },
  ])('holds $rootHref under the router basename $basename', ({ basename, url, rootHref }) => {
    const store = createStore();
    store.set(routerRootHrefAtom, 'unset');

    render(
      <Provider store={store}>
        <MemoryRouter basename={basename} initialEntries={[url]}>
          <RedoclyApiDocsComponent items={[]} basePath="/docs" markdownAdapter={markdownAdapter} />
        </MemoryRouter>
      </Provider>,
    );

    expect(store.get(routerRootHrefAtom)).toBe(rootHref);
  });
});
