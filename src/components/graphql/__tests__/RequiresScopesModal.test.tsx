import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import type { ReactNode } from 'react';

import { RequiresScopesModal } from '../RequiresScopesModal.js';

vi.mock('../../../hooks/useModalDismiss.js', () => ({ useModalDismiss: vi.fn() }));
vi.mock('../../../hooks/useTranslate.js', () => ({
  useSpecTranslate: () => (_key: string, fallback: string) => fallback,
}));
vi.mock('@redocly/theme/components/Button/Button', () => ({
  Button: ({
    children,
    icon,
    ...props
  }: { children?: ReactNode; icon?: ReactNode } & Record<string, unknown>) => (
    <button {...props}>{children ?? icon}</button>
  ),
}));
vi.mock('@redocly/theme/icons/CloseIcon/CloseIcon', () => ({ CloseIcon: () => <span /> }));
vi.mock('@redocly/theme/icons/SecurityIcon/SecurityIcon', () => ({ SecurityIcon: () => <span /> }));

afterEach(() => {
  cleanup();
});

describe('RequiresScopesModal', () => {
  it('separates parent scopes with "and" and alternative field scopes with "or"', () => {
    render(
      <RequiresScopesModal
        scopes={[['read:user'], ['admin']]}
        parentScopes={[['read:org']]}
        onClose={vi.fn()}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: 'Required scopes' });
    expect(dialog).toHaveTextContent('Object scopesread:organd Field scopesread:useror admin');
  });
});
