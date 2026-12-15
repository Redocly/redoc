import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';

import type { useCopySpecSlice } from '../../../hooks/useCopySpecSlice.js';
import type { RawApiDocsOptions } from '../../../types/options.js';

import { ClipboardService } from '@redocly/theme/core/utils/clipboard-service';
import { globalStoreAtom } from '../../../jotai/store.js';
import { normalizeOptions } from '../../../options/normalizeOptions.js';
import { PageActions } from '../PageActions.js';

type CopySpecSlice = ReturnType<typeof useCopySpecSlice>;

const sliceMock = vi.hoisted(() => ({ current: null as CopySpecSlice }));

vi.mock('../../../hooks/useCopySpecSlice.js', () => ({
  useCopySpecSlice: () => sliceMock.current,
}));

function makeSlice(
  overrides: Partial<NonNullable<CopySpecSlice>> = {},
): NonNullable<CopySpecSlice> {
  return {
    getText: async () => 'openapi: 3.1.0\n',
    contentKind: 'yaml',
    scope: { kind: 'document' },
    specUrl: 'https://api.example.com/openapi.yaml',
    ...overrides,
  };
}

function renderPageActions(slice: CopySpecSlice, navigation?: RawApiDocsOptions['navigation']) {
  sliceMock.current = slice;
  const store = createStore();
  store.set(globalStoreAtom, {
    items: [],
    store: { schemaStore: {}, exampleStore: {}, securitySchemeStore: {} },
    options: normalizeOptions({
      specType: 'openapi',
      downloadUrls: [],
      metadata: {},
      basePath: '',
      navigation,
    }),
  });

  return render(
    <JotaiProvider store={store}>
      <PageActions pageSlug="pets" />
    </JotaiProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PageActions', () => {
  it('renders nothing when no slice is available', () => {
    renderPageActions(null);

    expect(screen.queryByTestId('page-actions')).not.toBeInTheDocument();
  });

  it('copies the slice text on the primary button click', async () => {
    const copy = vi.spyOn(ClipboardService, 'copyCustom').mockImplementation(() => {});
    renderPageActions(makeSlice({ getText: async () => 'sliced: yaml\n' }));

    fireEvent.click(screen.getByRole('button', { name: /Copy/ }));

    await waitFor(() => expect(copy).toHaveBeenCalledWith('sliced: yaml\n'));
  });

  it('wraps a partial slice with the title, the target and the full-spec link when copying', async () => {
    const copy = vi.spyOn(ClipboardService, 'copyCustom').mockImplementation(() => {});
    renderPageActions(
      makeSlice({
        getText: async () => 'sliced: yaml\n',
        scope: { kind: 'operation', pathName: '/pets', httpVerb: 'get', source: 'paths' },
        target: 'GET /pets',
        title: 'List pets',
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /Copy/ }));

    await waitFor(() =>
      expect(copy).toHaveBeenCalledWith(
        '# List pets\n\n`GET /pets`\n\n' +
          '> This is a subset of the full specification, limited to the `GET /pets` operation.\n' +
          '>\n> You can find the full specification here: https://api.example.com/openapi.yaml\n\n' +
          '```yaml\nsliced: yaml\n```\n',
      ),
    );
  });

  it('opens a tab synchronously and navigates it to the inline link', async () => {
    const fakeTab = { location: { href: '' }, close: vi.fn() };
    const open = vi.spyOn(window, 'open').mockReturnValue(fakeTab as unknown as Window);
    renderPageActions(makeSlice());

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    const claudeItem = await screen.findByText('Open in Claude');
    fireEvent.click(claudeItem);

    await waitFor(() => expect(fakeTab.location.href).toContain('https://claude.ai/new?q='));
    expect(open).toHaveBeenCalledWith('', '_blank');
    expect(new URL(fakeTab.location.href).searchParams.get('q')).toContain('openapi: 3.1.0');
  });

  it('renders only the copy button when no spec url exists', () => {
    renderPageActions(makeSlice({ specUrl: undefined }));

    expect(screen.getByRole('button', { name: /Copy/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'More actions' })).not.toBeInTheDocument();
  });

  it.each([
    ['hide is set', { hide: true }],
    ['no listed action is available', { items: ['view' as const] }],
    ['the list is empty', { items: [] }],
  ])('renders nothing when %s', (_, actions) => {
    renderPageActions(makeSlice(), { actions });

    expect(screen.queryByTestId('page-actions')).not.toBeInTheDocument();
  });

  it('shows only the listed actions, in the listed order, the first as the button', async () => {
    const fakeTab = { location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(fakeTab as unknown as Window);
    renderPageActions(makeSlice(), { actions: { items: ['claude', 'copy'] } });

    fireEvent.click(screen.getByRole('button', { name: 'Open in Claude' }));
    await waitFor(() => expect(fakeTab.location.href).toContain('https://claude.ai/new?q='));

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(await screen.findByText('Copy for LLM')).toBeInTheDocument();
    expect(screen.queryByText('Open in ChatGPT')).not.toBeInTheDocument();
  });

  it('keeps the icon of the button when a copy runs from the menu', async () => {
    const copy = vi.spyOn(ClipboardService, 'copyCustom').mockImplementation(() => {});
    renderPageActions(makeSlice(), { actions: { items: ['claude', 'copy'] } });

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(await screen.findByText('Copy for LLM'));

    await waitFor(() => expect(copy).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText('Copy for LLM')).not.toBeInTheDocument());
    expect(
      screen
        .getByRole('button', { name: 'Open in Claude' })
        .querySelector('[data-component-name="icons/CheckmarkFilledIcon/CheckmarkFilledIcon"]'),
    ).toBeNull();
  });

  it('renders one listed action without the dropdown', () => {
    renderPageActions(makeSlice(), { actions: { items: ['chatgpt'] } });

    expect(screen.getByRole('button', { name: 'Open in ChatGPT' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'More actions' })).not.toBeInTheDocument();
  });

  it('navigates to the fetch prompt when the slice is oversized', async () => {
    const fakeTab = { location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(fakeTab as unknown as Window);
    renderPageActions(makeSlice({ getText: async () => 'a: b\n'.repeat(2000) }));

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(await screen.findByText('Open in Claude'));

    await waitFor(() =>
      expect(new URL(fakeTab.location.href, 'https://x.invalid').searchParams.get('q')).toContain(
        'Read https://api.example.com/openapi.yaml',
      ),
    );
  });

  it('closes the pre-opened tab when producing the slice fails', async () => {
    const fakeTab = { location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(fakeTab as unknown as Window);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderPageActions(
      makeSlice({
        getText: async () => {
          throw new Error('boom');
        },
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(await screen.findByText('Open in Claude'));

    await waitFor(() => expect(fakeTab.close).toHaveBeenCalled());
    expect(fakeTab.location.href).toBe('');
  });
});
