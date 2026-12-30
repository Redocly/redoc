import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import type { SecurityRequirements } from '../types.js';

import { SecurityModal } from '../SecurityModal.js';

const requirements: SecurityRequirements = [
  { schemes: [{ name: 'bearerToken', type: 'http' }] },
  {
    schemes: [
      { name: 'apiKeyHeader', type: 'httpApiKey' },
      { name: 'basicAuth', type: 'http' },
    ],
  },
];

const oauth = {
  name: 'oauth',
  type: 'oauth2',
  flows: {
    clientCredentials: {
      tokenUrl: 'https://auth.example.com/token',
      scopes: { read: 'Read items', write: 'Write items', admin: 'Manage items' },
    },
  },
};

afterEach(() => {
  cleanup();
});

describe('SecurityModal', () => {
  it('shows one tab per alternative and joins the schemes of a requirement with "and"', () => {
    render(<SecurityModal requirements={requirements} onClose={vi.fn()} />);

    expect(screen.getByText('bearerToken', { selector: 'p' })).toBeInTheDocument();
    expect(screen.queryByText('and')).toBeNull();

    fireEvent.click(screen.getByText('apiKeyHeader and basicAuth'));

    expect(screen.getByText('apiKeyHeader', { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByText('basicAuth', { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByText('and')).toBeInTheDocument();
    expect(screen.queryByText('bearerToken', { selector: 'p' })).toBeNull();
  });

  it('shows alternatives with single scopes of the same scheme in one tab, as any one of them', () => {
    render(
      <SecurityModal
        requirements={[
          { schemes: [{ ...oauth, scopes: ['read'] }] },
          { schemes: [{ name: 'apiKeyHeader', type: 'httpApiKey' }] },
          { schemes: [{ ...oauth, scopes: ['write'] }] },
        ]}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'oauth',
      'apiKeyHeader',
    ]);
    expect(screen.getByText('Required scopes (any one of)')).toBeInTheDocument();
    expect(screen.getByText('Read items')).toBeInTheDocument();
    expect(screen.getByText('Write items')).toBeInTheDocument();
  });

  it('does not list a scope of another alternative under the other scopes', () => {
    render(
      <SecurityModal
        requirements={[
          { schemes: [{ ...oauth, scopes: ['read'] }] },
          { schemes: [{ ...oauth, scopes: ['write'] }] },
        ]}
        onClose={vi.fn()}
      />,
    );

    expect(screen.queryByRole('tab')).toBeNull();
    const otherScopes = screen.getByRole('button', { name: 'Show other scopes' }).parentElement;
    expect(otherScopes).toHaveTextContent('Manage items');
    expect(otherScopes).not.toHaveTextContent('Read items');
    expect(otherScopes).not.toHaveTextContent('Write items');
  });

  it('does not list a scope of another combination under the other scopes', () => {
    const apiKey = { name: 'apiKeyHeader', type: 'httpApiKey' };
    render(
      <SecurityModal
        requirements={[
          { schemes: [{ ...oauth, scopes: ['read'] }, apiKey] },
          { schemes: [{ ...oauth, scopes: ['write'] }, apiKey] },
        ]}
        onClose={vi.fn()}
      />,
    );

    const otherScopes = screen.getByRole('button', { name: 'Show other scopes' }).parentElement;
    expect(otherScopes).toHaveTextContent('Manage items');
    expect(otherScopes).not.toHaveTextContent('Write items');
  });

  it('keeps a tab for each of two different schemes with the same name', () => {
    const inlineScheme = (tokenUrl: string, scope: string) => ({
      name: 'oauth2',
      type: 'oauth2',
      scopes: [scope],
      flows: { clientCredentials: { tokenUrl, scopes: { [scope]: `Allows ${scope}` } } },
    });
    render(
      <SecurityModal
        requirements={[
          { schemes: [inlineScheme('https://one.example.com/token', 'read')] },
          { schemes: [inlineScheme('https://two.example.com/token', 'write')] },
        ]}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText('https://one.example.com/token')).toBeInTheDocument();

    fireEvent.click(screen.getByText('oauth2 (2)'));

    expect(screen.getByText('https://two.example.com/token')).toBeInTheDocument();
    expect(screen.getByText('Allows write')).toBeInTheDocument();
  });

  it('separates alternatives with "or" when one of them needs several scopes', () => {
    render(
      <SecurityModal
        requirements={[
          { schemes: [{ ...oauth, scopes: ['read', 'write'] }] },
          { schemes: [{ ...oauth, scopes: ['admin'] }] },
        ]}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getAllByText('Required scopes')).toHaveLength(2);
    expect(screen.getByText('or')).toBeInTheDocument();
    expect(screen.queryByText('Required scopes (any one of)')).toBeNull();
  });

  it('numbers the tabs of combinations with the same schemes', () => {
    const apiKey = { name: 'apiKeyHeader', type: 'httpApiKey' };
    render(
      <SecurityModal
        requirements={[
          { schemes: [{ ...oauth, scopes: ['read'] }, apiKey] },
          { schemes: [{ ...oauth, scopes: ['write'] }, apiKey] },
        ]}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'oauth and apiKeyHeader (1)',
      'oauth and apiKeyHeader (2)',
    ]);
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    render(<SecurityModal requirements={requirements} onClose={onClose} />);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
