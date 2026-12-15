import { it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

import type { MarkdownAdapter } from '../../../contexts/markdownAdapter.js';

import { MarkdownAdapterProvider } from '../../../contexts/markdownAdapter.js';
import { VendorExtensions } from '../VendorExtensions.js';

function renderWithAdapter(extensions: Record<string, unknown>): MarkdownAdapter {
  const adapter: MarkdownAdapter = {
    parse: vi.fn((value) => value),
    render: vi.fn((value) => <span data-testid="markdown">{String(value)}</span>),
  };
  render(
    <MarkdownAdapterProvider value={adapter}>
      <VendorExtensions extensions={extensions} />
    </MarkdownAdapterProvider>,
  );
  return adapter;
}

it('renders the description of an object extension as Markdown', () => {
  const adapter = renderWithAdapter({ 'x-note': { description: '<p>HTML</p>' } });

  expect(adapter.parse).toHaveBeenCalledWith('<p>HTML</p>');
  expect(screen.getByTestId('markdown')).toHaveTextContent('<p>HTML</p>');
  expect(screen.getByText('description')).toBeInTheDocument();
});

it('shows each other key of an object extension as a key and a value', () => {
  renderWithAdapter({ 'x-note': { description: 'Text', level: 2, tags: ['a'] } });

  expect(screen.getByText('note')).toBeInTheDocument();
  expect(screen.getByText('level')).toBeInTheDocument();
  expect(screen.getByText('2')).toBeInTheDocument();
  expect(screen.getByText('tags')).toBeInTheDocument();
  expect(screen.getByText('["a"]')).toBeInTheDocument();
});

it('renders each item of a description list as Markdown', () => {
  const adapter = renderWithAdapter({ 'x-note': { description: ['<p>One</p>', '**Two**'] } });

  expect(adapter.parse).toHaveBeenCalledWith('<p>One</p>');
  expect(adapter.parse).toHaveBeenCalledWith('**Two**');
  expect(screen.getAllByTestId('markdown').map((node) => node.textContent)).toEqual([
    '<p>One</p>',
    '**Two**',
  ]);
});

it.each([
  ['a string extension', { 'x-note': '**text**' }, '**text**'],
  ['an array extension', { 'x-note': ['a'] }, '["a"]'],
  [
    'a description list with a value that is not text',
    { 'x-note': { description: ['a', 1] } },
    '["a",1]',
  ],
  ['a description that is a number', { 'x-note': { description: 1 } }, '1'],
])('shows %s as text, not as Markdown', (_, extensions, expected) => {
  const adapter = renderWithAdapter(extensions);

  expect(screen.getByText(expected)).toBeInTheDocument();
  expect(adapter.parse).not.toHaveBeenCalled();
});

it('renders a description that the build parsed, alone or in a list', () => {
  const parsed = { $$mdtype: 'Node', type: 'document', children: [] };
  const adapter = renderWithAdapter({
    'x-note': { description: parsed },
    'x-notes': { description: [parsed, 'Plain'] },
  });

  expect(adapter.parse).toHaveBeenCalledTimes(3);
  expect(adapter.parse).toHaveBeenCalledWith(parsed);
  expect(adapter.parse).toHaveBeenCalledWith('Plain');
});

it('shows an object without a description as one line of JSON', () => {
  renderWithAdapter({ 'x-level': { level: 2 } });

  expect(screen.getByText('{"level":2}')).toBeInTheDocument();
});
