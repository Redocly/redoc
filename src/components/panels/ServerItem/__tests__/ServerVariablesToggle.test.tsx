import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { ServerVariablesToggle } from '../ServerVariablesToggle.js';

afterEach(() => {
  cleanup();
});

describe('ServerVariablesToggle', () => {
  it('exposes aria-expanded and keeps the same accessible name', () => {
    render(
      <ServerVariablesToggle showText="Show 2 variables">
        <div>variables content</div>
      </ServerVariablesToggle>,
    );

    const button = screen.getByRole('button', { name: 'Show 2 variables' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('variables content')).not.toBeInTheDocument();

    fireEvent.click(button);
    expect(screen.getByRole('button', { name: 'Show 2 variables' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByText('variables content')).toBeInTheDocument();

    fireEvent.click(button);
    expect(screen.getByRole('button', { name: 'Show 2 variables' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });
});
