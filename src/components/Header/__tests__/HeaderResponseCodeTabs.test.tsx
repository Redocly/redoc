import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';

import type { ResponseExamplesPanelItem } from '../../../types/content.js';

import { panelKind } from '../../../types/common.js';
import { globalStoreAtom } from '../../../jotai/store.js';
import { itemStoreAtom, itemStoreFieldAtom } from '../../../jotai/itemStore.js';
import { normalizeOptions } from '../../../options/normalizeOptions.js';
import { ItemIdContext } from '../../../hooks/useDeepLinkSection.js';
import { ResponseExampleItem } from '../../panels/ExampleItem/ResponseExampleItem.js';
import { HeaderResponseCodeTabs } from '../HeaderResponseCodeTabs.js';

const ITEM_ID = 'pets/get-pet-by-id';
const CODES = ['200', '404', '500'];

afterEach(() => {
  window.location.hash = '';
});

function renderTabs(store = createStore()) {
  const utils = render(
    <JotaiProvider store={store}>
      <HeaderResponseCodeTabs codes={CODES} itemId={ITEM_ID} />
    </JotaiProvider>,
  );
  return { ...utils, store };
}

const RESPONSE_PANEL: ResponseExamplesPanelItem = {
  kind: panelKind.RESPONSE,
  examples: [],
  responseCodes: CODES.map((code) => ({
    code,
    mediaTypes: ['application/json'],
    mediaTypeContent: { 'application/json': { exampleIds: [`ex-${code}`] } },
  })),
};

function renderHeaderAndPanel(hash: string) {
  window.location.hash = hash;
  const store = createStore();
  store.set(globalStoreAtom, {
    items: [],
    store: {
      schemaStore: {},
      exampleStore: Object.fromEntries(
        CODES.map((code) => [
          `ex-${code}`,
          { id: `ex-${code}`, value: { status: `body-${code}` } },
        ]),
      ),
      securitySchemeStore: {},
    },
    options: normalizeOptions({
      specType: 'openapi',
      downloadUrls: [],
      metadata: {},
      basePath: '',
    }),
  });
  render(
    <JotaiProvider store={store}>
      <ItemIdContext.Provider value={ITEM_ID}>
        <div data-testid="header">
          <HeaderResponseCodeTabs codes={CODES} itemId={ITEM_ID} />
        </div>
        <div data-testid="panel">
          <ResponseExampleItem node={RESPONSE_PANEL} />
        </div>
      </ItemIdContext.Provider>
    </JotaiProvider>,
  );
  const header = within(screen.getByTestId('header'));
  const panel = within(screen.getByTestId('panel'));
  return { header, panel };
}

describe('HeaderResponseCodeTabs', () => {
  it('renders one tab per code inside a labelled tablist', () => {
    renderTabs();

    const tablist = screen.getByRole('tablist', { name: 'Response status' });
    expect(tablist).toHaveAttribute('data-response-codes-tablist');

    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual(CODES);
  });

  it('writes the clicked code to the item store', () => {
    const { store } = renderTabs();

    fireEvent.click(screen.getByRole('tab', { name: '500' }));

    expect(store.get(itemStoreFieldAtom({ itemId: ITEM_ID, key: 'activeResponseCode' }))).toBe(
      '500',
    );
  });

  it('keeps the stored code as the source of truth across clicks', () => {
    const store = createStore();
    store.set(itemStoreAtom(ITEM_ID), { activeResponseCode: '404' });
    renderTabs(store);

    fireEvent.click(screen.getByRole('tab', { name: '200' }));

    expect(store.get(itemStoreFieldAtom({ itemId: ITEM_ID, key: 'activeResponseCode' }))).toBe(
      '200',
    );
  });

  it('moves the selection and focus with the arrow, Home and End keys', () => {
    const { store } = renderTabs();
    const [okTab, notFoundTab, errorTab] = screen.getAllByRole('tab');
    const activeCode = () =>
      store.get(itemStoreFieldAtom({ itemId: ITEM_ID, key: 'activeResponseCode' }));

    expect(okTab).toHaveAttribute('aria-selected', 'true');
    expect(okTab).toHaveAttribute('tabindex', '0');
    expect(notFoundTab).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(okTab, { key: 'ArrowRight' });
    expect(activeCode()).toBe('404');
    expect(notFoundTab).toHaveFocus();

    fireEvent.keyDown(notFoundTab, { key: 'End' });
    expect(activeCode()).toBe('500');
    expect(errorTab).toHaveFocus();

    fireEvent.keyDown(errorTab, { key: 'ArrowRight' });
    expect(activeCode()).toBe('200');

    fireEvent.keyDown(okTab, { key: 'ArrowLeft' });
    expect(activeCode()).toBe('500');

    fireEvent.keyDown(errorTab, { key: 'Home' });
    expect(activeCode()).toBe('200');
  });
});

describe('response code tabs in the header and the response panel', () => {
  it('both select a c= deep-linked code on the first render', () => {
    const { header, panel } = renderHeaderAndPanel(`#${ITEM_ID}/response&c=404/body`);

    expect(header.getByRole('tab', { name: '404' })).toHaveAttribute('aria-selected', 'true');
    expect(panel.getByRole('tab', { name: '404' })).toHaveAttribute('aria-selected', 'true');
    expect(panel.getByText(/body-404/)).toBeInTheDocument();
  });

  it('follow a pick made in either of them', () => {
    const { header, panel } = renderHeaderAndPanel('');

    fireEvent.click(header.getByRole('tab', { name: '500' }));
    expect(panel.getByRole('tab', { name: '500' })).toHaveAttribute('aria-selected', 'true');
    expect(panel.getByText(/body-500/)).toBeInTheDocument();

    fireEvent.click(panel.getByRole('tab', { name: '404' }));
    expect(header.getByRole('tab', { name: '404' })).toHaveAttribute('aria-selected', 'true');
    expect(panel.getByText(/body-404/)).toBeInTheDocument();
  });

  it('render the same tablist markup', () => {
    const { header, panel } = renderHeaderAndPanel('');

    for (const scope of [header, panel]) {
      expect(scope.getByRole('tablist', { name: 'Response status' })).toBeInTheDocument();
      expect(scope.getAllByRole('tab').map((tab) => tab.getAttribute('aria-selected'))).toEqual([
        'true',
        'false',
        'false',
      ]);
    }
  });
});
