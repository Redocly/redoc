import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode, useState } from 'react';
import '@testing-library/jest-dom/vitest';

import { Modal } from '../Modal.js';

function Host() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      {open && (
        <Modal icon={null} title="Details" onClose={() => setOpen(false)}>
          <p>Body</p>
        </Modal>
      )}
    </>
  );
}

afterEach(() => {
  cleanup();
});

describe('Modal', () => {
  it('returns focus to the opener after Escape, also under StrictMode', () => {
    render(
      <StrictMode>
        <Host />
      </StrictMode>,
    );
    const opener = screen.getByRole('button', { name: 'Open' });
    opener.focus();
    fireEvent.click(opener);
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  });

  it('renders into document.body, outside the opener tree, so a transformed ancestor cannot trap the overlay', () => {
    const { container } = render(<Host />);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));

    const dialog = screen.getByRole('dialog');
    expect(container.contains(dialog)).toBe(false);
    expect(document.body.contains(dialog)).toBe(true);
  });

  it('locks page scroll while open and restores it on close', () => {
    document.body.style.overflow = 'scroll';
    render(<Host />);

    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(document.body.style.overflow).toBe('hidden');

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(document.body.style.overflow).toBe('scroll');
    document.body.style.overflow = '';
  });
});
