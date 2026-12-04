import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { ViewNested } from '../ViewNested.js';

afterEach(() => {
  cleanup();
});

describe('ViewNested', () => {
  it('exposes aria-expanded and keeps the same accessible name', () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <ViewNested expanded={false} expandText="Show arguments" onClick={onClick} />,
    );

    const button = screen.getByRole('button', { name: 'Show arguments' });
    expect(button).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(
      <ViewNested expanded expandText="Show arguments" onClick={onClick}>
        <div>nested content</div>
      </ViewNested>,
    );

    const expandedButton = screen.getByRole('button', { name: 'Show arguments' });
    expect(expandedButton).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('nested content')).toBeInTheDocument();
  });
});
