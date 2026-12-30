import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import type { SecurityScheme } from '../types.js';

import { SecurityFlowDetail } from '../SecurityFlowDetail.js';

vi.mock('@redocly/theme/icons/ChevronRightIcon/ChevronRightIcon', () => ({
  ChevronRightIcon: () => <span data-testid="chevron-right-icon" />,
}));

vi.mock('../../common/Markdown.js', () => ({
  Markdown: ({ source }: { source: unknown }) => (
    <div data-testid="markdown">{JSON.stringify(source)}</div>
  ),
}));

afterEach(() => {
  cleanup();
});

describe('SecurityFlowDetail rendering', () => {
  it('renders the basic HTTP authorization scheme without a bearer format', () => {
    render(<SecurityFlowDetail scheme={{ name: 'BasicAuth', type: 'http', scheme: 'basic' }} />);

    const schemeLabel = screen.getByText('HTTP Authorization Scheme');
    expect(screen.getByText('basic').parentElement).toBe(schemeLabel.parentElement);
    expect(screen.queryByText('Bearer Format')).not.toBeInTheDocument();
  });

  it('renders the bearer HTTP authorization scheme and bearer format', () => {
    render(
      <SecurityFlowDetail
        scheme={{ name: 'BearerAuth', type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }}
      />,
    );

    const schemeLabel = screen.getByText('HTTP Authorization Scheme');
    expect(screen.getByText('bearer').parentElement).toBe(schemeLabel.parentElement);
    const formatLabel = screen.getByText('Bearer Format');
    expect(screen.getByText('JWT').parentElement).toBe(formatLabel.parentElement);
  });

  it.each([
    ['header', 'Header parameter name:'],
    ['query', 'Query parameter name:'],
    ['cookie', 'Cookie parameter name:'],
  ])('labels an apiKey scheme by its location (%s)', (location, expectedLabel) => {
    render(
      <SecurityFlowDetail
        scheme={{
          name: 'api_key',
          type: 'apiKey',
          in: location,
          paramName: 'X-Api-Key',
        }}
      />,
    );
    expect(screen.getByText(expectedLabel)).toBeInTheDocument();
    expect(screen.getByText('X-Api-Key')).toBeInTheDocument();
  });

  it('labels an httpApiKey scheme by its location', () => {
    render(
      <SecurityFlowDetail
        scheme={{
          name: 'gatewayKey',
          type: 'httpApiKey',
          in: 'header',
          paramName: 'X-Api-Key',
        }}
      />,
    );
    expect(screen.getByText('Header parameter name:')).toBeInTheDocument();
    expect(screen.getByText('X-Api-Key')).toBeInTheDocument();
  });

  it('shows the type and location of an apiKey scheme without a parameter name', () => {
    render(<SecurityFlowDetail scheme={{ name: 'brokerKey', type: 'apiKey', in: 'user' }} />);
    expect(screen.getByText('Scheme type:')).toBeInTheDocument();
    expect(screen.getByText('apiKey')).toBeInTheDocument();
    expect(screen.getByText('Location:')).toBeInTheDocument();
    expect(screen.getByText('user')).toBeInTheDocument();
  });

  it.each(['userPassword', 'X509', 'scramSha256', 'gssapi'])(
    'shows the scheme type and required scopes for a %s scheme',
    (type) => {
      render(<SecurityFlowDetail scheme={{ name: 'brokerAuth', type, scopes: ['orders:read'] }} />);
      expect(screen.getByText('Scheme type:')).toBeInTheDocument();
      expect(screen.getByText(type)).toBeInTheDocument();
      expect(screen.getByText('Required scopes')).toBeInTheDocument();
    },
  );

  it('adds no scheme type row for a mutualTLS scheme', () => {
    render(<SecurityFlowDetail scheme={{ name: 'mtls', type: 'mutualTLS' }} />);
    expect(screen.queryByText('Scheme type:')).toBeNull();
  });

  it('renders the OAuth2 Metadata URL row when oauth2MetadataUrl is set', () => {
    render(
      <SecurityFlowDetail
        scheme={
          {
            name: 'oauth2',
            type: 'oauth2',
            oauth2MetadataUrl: 'https://auth.example.com/.well-known/oauth-authorization-server',
            flows: { clientCredentials: { tokenUrl: 'https://auth.example.com/token' } },
          } as SecurityScheme
        }
      />,
    );

    expect(screen.getByText('OAuth2 Metadata URL:')).toBeInTheDocument();
    const link = screen.getByRole('link', {
      name: 'https://auth.example.com/.well-known/oauth-authorization-server',
    });
    expect(link).toHaveAttribute(
      'href',
      'https://auth.example.com/.well-known/oauth-authorization-server',
    );
  });

  it('renders the Device Authorization URL row when set on the flow', () => {
    render(
      <SecurityFlowDetail
        scheme={
          {
            name: 'oauth2',
            type: 'oauth2',
            flows: {
              deviceAuthorization: {
                deviceAuthorizationUrl: 'https://auth.example.com/device',
                tokenUrl: 'https://auth.example.com/token',
              },
            },
          } as SecurityScheme
        }
      />,
    );
    expect(screen.getByText('Device Authorization URL:')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'https://auth.example.com/device' });
    expect(link).toHaveAttribute('href', 'https://auth.example.com/device');
  });

  it('toggles the visibility of the scopes that are not required on click', () => {
    render(
      <SecurityFlowDetail
        scheme={{
          name: 'oauth2',
          type: 'oauth2',
          flows: {
            clientCredentials: {
              tokenUrl: 'https://auth.example.com/token',
              scopes: { 'read:pets': 'Read pets' },
            },
          },
        }}
      />,
    );
    const toggle = screen.getByRole('button', { name: /Show other scopes/, expanded: false });
    fireEvent.click(toggle);
    expect(
      screen.getByRole('button', { name: /Hide other scopes/, expanded: true }),
    ).toBeInTheDocument();
  });

  it('shows the required scopes above the other scopes', () => {
    render(
      <SecurityFlowDetail
        scheme={{
          name: 'oauth2',
          type: 'oauth2',
          scopes: ['read:pets'],
          flows: {
            clientCredentials: {
              tokenUrl: 'https://auth.example.com/token',
              scopes: { 'read:pets': 'Read pets', 'write:pets': 'Write pets' },
            },
          },
        }}
      />,
    );

    const required = screen.getByText('Read pets');
    const others = screen.getByRole('button', { name: 'Show other scopes' });
    expect(required.compareDocumentPosition(others)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('marks the API key name translate="no", and not its label', () => {
    render(
      <SecurityFlowDetail
        scheme={{ name: 'api_key', type: 'apiKey', in: 'header', paramName: 'X-Api-Key' }}
      />,
    );

    expect(screen.getByText('X-Api-Key')).toHaveAttribute('translate', 'no');
    expect(screen.getByText('Header parameter name:').closest('[translate]')).toBeNull();
  });

  it('marks the OAuth URLs and scopes translate="no", and not their labels and descriptions', () => {
    render(
      <SecurityFlowDetail
        scheme={{
          name: 'oauth2',
          type: 'oauth2',
          scopes: ['write:pets'],
          flows: {
            authorizationCode: {
              authorizationUrl: 'https://auth.example.com/authorize',
              tokenUrl: 'https://auth.example.com/token',
              scopes: { 'write:pets': 'Change pets', 'read:pets': 'Read pets' },
            },
          },
        }}
      />,
    );

    const values = [
      'https://auth.example.com/authorize',
      'https://auth.example.com/token',
      'write:pets',
      'read:pets',
    ];
    for (const value of values) {
      expect(screen.getByText(value).closest('[translate="no"]')).not.toBeNull();
    }
    for (const text of ['Token URL:', 'Change pets', 'Read pets', 'Required scopes']) {
      expect(screen.getByText(text).closest('[translate]')).toBeNull();
    }
  });
});
