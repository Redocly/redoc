import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import { SchemaExternalDocs } from '../SchemaExternalDocs.js';

const url = 'https://example.com/docs';

describe('SchemaExternalDocs', () => {
  it('links to the url in a new tab, with the description as the label', () => {
    render(<SchemaExternalDocs externalDocs={{ url, description: 'Schema docs' }} />);

    const link = screen.getByRole('link', { name: 'Schema docs' });
    expect(link).toHaveAttribute('href', url);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('uses a default label when the description is empty', () => {
    render(<SchemaExternalDocs externalDocs={{ url, description: '' }} />);

    expect(screen.getByRole('link', { name: 'Find more info here' })).toHaveAttribute('href', url);
  });

  it.each([undefined, { url: '', description: 'Schema docs' }])(
    'renders nothing without a url (%j)',
    (externalDocs) => {
      const { container } = render(<SchemaExternalDocs externalDocs={externalDocs} />);

      expect(container).toBeEmptyDOMElement();
    },
  );
});
