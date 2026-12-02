import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

import type { ReactNode, MouseEvent } from 'react';
import { buildApiDocsRouteIndex } from '../../utils/routing.js';
import { makeLinkItem } from '../../utils/__tests__/routing.utils.js';
import { useHashLinkRedirect } from '../useHashLinkRedirect.js';

const { navigateSpy } = vi.hoisted(() => ({ navigateSpy: vi.fn() }));
vi.mock('react-router', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, useNavigate: () => navigateSpy };
});

const ITEMS = [
  makeLinkItem('/docs/pets', 'Pets'),
  makeLinkItem('/docs/section/pagination', 'Pagination', null),
  makeLinkItem('/docs/customers/getcustomer', 'Get customer'),
];

function renderHandler() {
  const routeIndex = buildApiDocsRouteIndex(ITEMS);
  const { result } = renderHook(() => useHashLinkRedirect('/docs', routeIndex), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={['/docs/pets']}>{children}</MemoryRouter>
    ),
  });
  window.history.replaceState({}, '', '/docs/pets');

  const click = (href: string, init: Partial<MouseEvent<HTMLElement>> = {}) => {
    const anchor = document.createElement('a');
    anchor.setAttribute('href', href);
    let defaultPrevented = false;
    const event = {
      button: 0,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      target: anchor,
      preventDefault: () => {
        defaultPrevented = true;
      },
      ...init,
    } as unknown as MouseEvent<HTMLElement>;
    result.current(event);
    return { defaultPrevented };
  };

  return { click };
}

describe('useHashLinkRedirect', () => {
  beforeEach(() => {
    navigateSpy.mockClear();
    window.history.replaceState({}, '', '/docs/pets');
  });

  it('routes a `#section/…` link to the section route and prevents default', () => {
    const { click } = renderHandler();
    const { defaultPrevented } = click('/docs/pets#section/pagination');

    expect(defaultPrevented).toBe(true);
    expect(navigateSpy).toHaveBeenCalledWith('/docs/section/pagination');
  });

  it('resolves a bare relative `#section/…` href', () => {
    const { click } = renderHandler();
    const { defaultPrevented } = click('#section/pagination');

    expect(defaultPrevented).toBe(true);
    expect(navigateSpy).toHaveBeenCalledWith('/docs/section/pagination');
  });

  it('resolves a legacy `#operation/…` link', () => {
    const { click } = renderHandler();
    const { defaultPrevented } = click('/docs/pets#operation/getCustomer');

    expect(defaultPrevented).toBe(true);
    expect(navigateSpy).toHaveBeenCalledWith('/docs/customers/getcustomer');
  });

  it('rewrites a same-page legacy hash with a suffix instead of leaving it to the browser', () => {
    const { click } = renderHandler();
    const { defaultPrevented } = click('/docs/pets#operation/pets/responses');

    expect(defaultPrevented).toBe(true);
    expect(navigateSpy).toHaveBeenCalledWith('/docs/pets#pets/responses');
  });

  it('leaves anchors that resolve to no route to the browser', () => {
    const { click } = renderHandler();
    const { defaultPrevented } = click('/docs/pets#pets/getpet/request');

    expect(defaultPrevented).toBe(false);
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('ignores modified clicks (open-in-new-tab)', () => {
    const { click } = renderHandler();
    const { defaultPrevented } = click('/docs/pets#section/pagination', { metaKey: true });

    expect(defaultPrevented).toBe(false);
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('ignores cross-origin anchors', () => {
    const { click } = renderHandler();
    const { defaultPrevented } = click('https://example.com/x#section/pagination');

    expect(defaultPrevented).toBe(false);
    expect(navigateSpy).not.toHaveBeenCalled();
  });
});
