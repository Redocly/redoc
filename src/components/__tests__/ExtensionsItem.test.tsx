import { it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';

import type { ExtensionsNode } from '../../types/content.js';

import { nodeTypes } from '../../types/common.js';

import { ExtensionsItem } from '../ExtensionsItem.js';

const node = (extensions: Record<string, unknown>): ExtensionsNode => ({
  nodeType: nodeTypes.EXTENSIONS,
  extensions,
});

it('shows the extensions under an Extensions label', () => {
  render(<ExtensionsItem node={node({ 'x-team': 'pets' })} />);

  expect(screen.getByText('Extensions')).toBeInTheDocument();
  expect(screen.getByText('team')).toBeInTheDocument();
});

it('renders nothing when there are no extensions', () => {
  const { container } = render(<ExtensionsItem node={node({})} />);

  expect(container).toBeEmptyDOMElement();
});
