import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { ServerVariablesToggle } from '../ServerVariablesToggle.js';

afterEach(() => {
  cleanup();
});

describe('ServerVariablesToggle', () => {
  it('swaps the visible label between show and hide text', () => {
    render(
      <ServerVariablesToggle showText="Show 2 variables" hideText="Hide 2 variables">
        <div>variables content</div>
      </ServerVariablesToggle>,
    );

    const button = screen.getByRole('button', { name: 'Show 2 variables', expanded: false });
    expect(screen.queryByText('variables content')).not.toBeInTheDocument();

    fireEvent.click(button);
    expect(
      screen.getByRole('button', { name: 'Hide 2 variables', expanded: true }),
    ).toBeInTheDocument();
    expect(screen.getByText('variables content')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Hide 2 variables' }));
    expect(screen.getByRole('button', { name: 'Show 2 variables' })).toBeInTheDocument();
    expect(screen.queryByText('variables content')).not.toBeInTheDocument();
  });
});
