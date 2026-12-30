import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';

import { globalStoreAtom } from '../../../jotai/store.js';
import { normalizeOptions } from '../../../options/normalizeOptions.js';
import { RequiredScopes } from '../RequiredScopes.js';

function createGlobalStore() {
  const store = createStore();
  store.set(globalStoreAtom, {
    items: [],
    store: { schemaStore: {}, exampleStore: {}, securitySchemeStore: {} },
    options: normalizeOptions({
      specType: 'openapi',
      downloadUrls: [],
      metadata: {},
      basePath: '',
    }),
  });
  return store;
}

function renderScopes(scopes: string[]) {
  return render(
    <JotaiProvider store={createGlobalStore()}>
      <RequiredScopes scopes={scopes} />
    </JotaiProvider>,
  );
}

describe('RequiredScopes', () => {
  it('renders all scopes inline when there are 4 or fewer', () => {
    renderScopes(['read', 'write', 'admin', 'audit']);
    expect(screen.getByText('read')).toBeInTheDocument();
    expect(screen.getByText('audit')).toBeInTheDocument();
    expect(screen.queryByText(/^\+\d+$/)).not.toBeInTheDocument();
  });

  it('caps at 4 inline scopes and shows a +N overflow chip for the rest', () => {
    renderScopes(['s1', 's2', 's3', 's4', 's5', 's6']);

    expect(screen.getByText('s1')).toBeInTheDocument();
    expect(screen.getByText('s4')).toBeInTheDocument();
    // hidden scopes are not rendered inline (only inside the overflow tooltip)
    expect(screen.queryByText('s5')).not.toBeInTheDocument();

    expect(screen.getByText('+2')).toBeInTheDocument();
    expect(screen.getByText('Show 2 more scopes')).toBeInTheDocument();
  });

  describe('overflow chip tooltip', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    function hoverAndClickOverflowChip() {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      renderScopes(['s1', 's2', 's3', 's4', 's5']);
      const chip = screen.getByText('+1');
      fireEvent.mouseEnter(chip);
      return chip;
    }

    it('still opens when the chip is clicked before the tooltip shows', async () => {
      const chip = hoverAndClickOverflowChip();
      fireEvent.click(chip);
      act(() => {
        vi.advanceTimersByTime(400);
      });

      expect(await screen.findByText(/s5/)).toBeInTheDocument();
    });

    it('marks the hidden scopes translate="no", and not the label of the chip', async () => {
      hoverAndClickOverflowChip();
      act(() => {
        vi.advanceTimersByTime(400);
      });

      expect((await screen.findByText('s5')).closest('[translate="no"]')).not.toBeNull();
      expect(screen.getByText('Show 1 more scopes').closest('[translate]')).toBeNull();
    });

    it('stays open when the chip is clicked', async () => {
      const chip = hoverAndClickOverflowChip();
      act(() => {
        vi.advanceTimersByTime(400);
      });
      await screen.findByText(/s5/);

      fireEvent.click(chip);

      expect(screen.getByText(/s5/)).toBeInTheDocument();
    });
  });

  it('marks every copy of a truncated scope translate="no"', async () => {
    const scope = 'https://www.example.com/auth/calendar.readonly';
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderScopes([scope]);
    fireEvent.mouseEnter(screen.getByText(/\.\.\.$/));
    act(() => {
      vi.advanceTimersByTime(400);
    });
    vi.useRealTimers();

    const copies = await screen.findAllByText(scope);
    expect(copies).toHaveLength(2);
    for (const copy of [screen.getByText(/\.\.\.$/), ...copies]) {
      expect(copy.closest('[translate="no"]')).not.toBeNull();
    }
  });

  it('renders nothing when there are no scopes', () => {
    const { container } = renderScopes([]);
    expect(container).toBeEmptyDOMElement();
  });
});
