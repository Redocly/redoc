import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { ViewNested } from '../ViewNested.js';

afterEach(() => {
  cleanup();
});

describe('ViewNested', () => {
  it('swaps the visible label between expand and collapse text', () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <ViewNested
        expanded={false}
        expandText="Show return type"
        collapseText="Hide return type"
        onClick={onClick}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Show return type', expanded: false }));
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(
      <ViewNested
        expanded
        expandText="Show return type"
        collapseText="Hide return type"
        onClick={onClick}
      >
        <div>nested content</div>
      </ViewNested>,
    );

    expect(
      screen.getByRole('button', { name: 'Hide return type', expanded: true }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show return type' })).not.toBeInTheDocument();
    expect(screen.getByText('nested content')).toBeInTheDocument();
  });
});
