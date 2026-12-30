import { useContext } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { Provider as JotaiProvider } from 'jotai';
import '@testing-library/jest-dom/vitest';

import type { ServerData } from '../../../../types/common.js';

import { nodeTypes } from '../../../../types/common.js';
import { DeepLinkSectionContext } from '../../../../hooks/useDeepLinkSection.js';
import { ServersSection } from '../ServersSection.js';

vi.mock('../../../Schema/SchemaView.js', () => ({
  SchemaView: ({ schema }: { schema: unknown }) => (
    <pre data-testid="variables" data-section={JSON.stringify(useContext(DeepLinkSectionContext))}>
      {JSON.stringify(schema)}
    </pre>
  ),
}));

function renderServers(servers: ServerData[]) {
  return render(
    <JotaiProvider>
      <ServersSection node={{ nodeType: nodeTypes.ITEM, variant: 'servers', servers }} />
    </JotaiProvider>,
  );
}

describe('ServersSection', () => {
  afterEach(() => {
    cleanup();
    window.location.hash = '';
  });

  it('shows the name as a heading and the URL with its placeholders', () => {
    renderServers([{ url: 'https://{region}.example.com', description: 'Regional' }]);

    expect(screen.getByRole('heading', { name: 'Regional' })).toBeInTheDocument();
    expect(screen.getByText('https://{region}.example.com')).toBeInTheDocument();
  });

  it.each([
    { server: { url: 'https://a.example.com', name: 'Main', description: 'Live data' }, count: 1 },
    { server: { url: 'https://a.example.com', description: 'Live data' }, count: 0 },
    { server: { url: 'https://a.example.com', name: 'Main' }, count: 0 },
  ])(
    'shows the description tooltip only next to a name with a description ($server)',
    ({ server, count }) => {
      renderServers([server]);

      expect(screen.queryAllByTestId('server-item-description-tooltip')).toHaveLength(count);
    },
  );

  it('shows only the URL for a server without a name and a description', () => {
    renderServers([{ url: 'https://api.example.com' }]);

    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.getByText('https://api.example.com')).toBeInTheDocument();
  });

  it('shows no toggle for a server without variables', () => {
    renderServers([{ url: 'https://api.example.com', description: 'Main', variables: {} }]);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('keeps the variables collapsed until the toggle is clicked', () => {
    renderServers([
      {
        url: 'https://{region}.example.com',
        description: 'Regional',
        variables: { region: { default: 'eu', enum: ['eu', 'us'], description: 'Region' } },
      },
    ]);

    const toggle = screen.getByRole('button', { name: 'Show 1 variable' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('variables')).not.toBeInTheDocument();

    fireEvent.click(toggle);

    expect(screen.getByRole('button', { name: 'Hide 1 variable' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(JSON.parse(screen.getByTestId('variables').textContent ?? '')).toEqual({
      type: 'object',
      properties: {
        region: { type: 'string', default: 'eu', enum: ['eu', 'us'], description: 'Region' },
      },
    });
  });

  it('opens only the server that the URL links to, with a link section of its own', () => {
    window.location.hash = '#op/t=request&in=servers/1&path=region';
    const variables = { region: { default: 'eu' } };
    renderServers([
      { url: 'https://{region}.a.example.com', description: 'A', variables },
      { url: 'https://{region}.b.example.com', description: 'B', variables },
    ]);

    const [first, second] = screen.getAllByRole('button', { name: /1 variable/ });
    expect(first).toHaveAttribute('aria-expanded', 'false');
    expect(second).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('variables')).toHaveAttribute(
      'data-section',
      JSON.stringify({ t: 'request', in: 'servers/1' }),
    );
  });
});
