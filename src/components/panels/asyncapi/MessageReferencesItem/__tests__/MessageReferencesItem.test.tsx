import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router';

import type { ReactNode } from 'react';
import type {
  MessageReferencesGroups,
  MessageReferencesNode,
} from '../../../../../types/content.js';
import type { ApiDocsOptions } from '../../../../../types/options.js';

import { TelemetryContext } from '../../../../../contexts/telemetry.js';
import { panelKind } from '../../../../../types/common.js';
import { ItemIdContext } from '../../../../../hooks/useDeepLinkSection.js';
import { visitedChannelsAtom } from '../../../../../jotai/app.js';
import { globalStoreAtom } from '../../../../../jotai/store.js';
import { itemStoreAtom } from '../../../../../jotai/itemStore.js';
import { channelItem } from '../../../../__tests__/channelItem.js';
import { MessageReferencesPanelItem } from '../MessageReferencesItem.js';

const mocks = vi.hoisted(() => ({
  normalizeUrl: vi.fn((value: string) => `/n${value}`),
}));

vi.mock('../../../../../hooks/useNormalizeUrl.js', () => ({
  useContentLinkNormalizer: () => mocks.normalizeUrl,
}));

vi.mock('@redocly/theme/components/Panel/Panel', () => ({
  Panel: ({ header, children }: { header?: string; children?: ReactNode }) => (
    <section data-testid="message-references-panel" data-header={header ?? ''}>
      {children}
    </section>
  ),
}));

vi.mock('../../../../../icons/ListIcon/ListIcon.js', () => ({
  ListIcon: ({ color }: { color?: string }) => <span data-testid="list-icon" data-color={color} />,
}));

const ITEM_ID = 'channel/users';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function referencesNode(
  referencesByMessageKey: Record<string, MessageReferencesGroups>,
): MessageReferencesNode {
  return {
    kind: panelKind.MESSAGE_REFERENCES,
    title: 'Message references',
    children: [{ kind: panelKind.MESSAGE_REFERENCES, referencesByMessageKey }],
  };
}

function renderPanel(
  node: MessageReferencesNode,
  {
    messages = ['created'],
    activeMessageKey = '',
    visitedChannels = [],
    telemetry,
  }: {
    messages?: string[];
    activeMessageKey?: string;
    visitedChannels?: string[];
    telemetry?: unknown;
  } = {},
) {
  const store = createStore();
  store.set(globalStoreAtom, {
    items: [channelItem(ITEM_ID, messages)],
    store: { schemaStore: {}, exampleStore: {}, securitySchemeStore: {} },
    options: { specType: 'asyncapi', downloadUrls: [] } as unknown as ApiDocsOptions,
  });
  store.set(itemStoreAtom(ITEM_ID), { activeMessageKey });
  store.set(visitedChannelsAtom, visitedChannels);
  const panel = <MessageReferencesPanelItem node={node} />;
  return render(
    <MemoryRouter initialEntries={['/']}>
      <JotaiProvider store={store}>
        <ItemIdContext.Provider value={ITEM_ID}>
          {telemetry ? (
            <TelemetryContext.Provider value={telemetry as never}>
              {panel}
            </TelemetryContext.Provider>
          ) : (
            panel
          )}
        </ItemIdContext.Provider>
      </JotaiProvider>
    </MemoryRouter>,
  );
}

const CREATED_REFERENCES: MessageReferencesGroups = {
  exchanges: [{ key: 'exchange.created', label: 'User Exchange', link: '/channels/users' }],
  queues: [{ key: 'queue.created', label: 'User Queue', link: '/channels/user-queue' }],
};

describe('MessageReferencesPanelItem', () => {
  it('renders the grouped references of the message shown by default', () => {
    renderPanel(referencesNode({ created: CREATED_REFERENCES }));

    expect(screen.getByTestId('message-references-panel')).toHaveAttribute(
      'data-header',
      'Used in 1 exchange and 1 queue',
    );
    expect(screen.getByText('Exchanges')).toBeInTheDocument();
    expect(screen.getByText('Queues')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'User Exchange' })).toHaveAttribute(
      'href',
      '/n/channels/users',
    );
    expect(screen.getByRole('link', { name: 'User Queue' })).toHaveAttribute(
      'href',
      '/n/channels/user-queue',
    );
  });

  it('marks a visited channel blue, others grey', () => {
    renderPanel(referencesNode({ created: CREATED_REFERENCES }), {
      activeMessageKey: 'created',
      visitedChannels: ['/docs/svc/exchs/exchange.created'],
    });

    const iconFor = (name: string): Element | null | undefined =>
      screen.getByRole('link', { name }).closest('div')?.querySelector('[data-testid="list-icon"]');
    expect(iconFor('User Exchange')).toHaveAttribute('data-color', 'var(--color-info-border)');
    expect(iconFor('User Queue')).toHaveAttribute('data-color', 'var(--border-color-primary)');
  });

  it('fires sendReferencedInClickedMessage when a channel link is clicked', () => {
    const telemetry = { sendReferencedInClickedMessage: vi.fn() };
    renderPanel(
      referencesNode({ created: { exchanges: CREATED_REFERENCES.exchanges, queues: [] } }),
      { telemetry },
    );

    fireEvent.click(screen.getByRole('link', { name: 'User Exchange' }));

    expect(telemetry.sendReferencedInClickedMessage).toHaveBeenCalledTimes(1);
    expect(telemetry.sendReferencedInClickedMessage.mock.calls[0][0][0]).toMatchObject({
      id: 'asyncapiDocsChannelLink',
      object: 'link',
      fromKind: 'channel',
      toKind: 'channel',
    });
    expect(telemetry.sendReferencedInClickedMessage.mock.calls[0][0][0]).not.toHaveProperty(
      'referencedIn',
    );
  });

  it('passes both legacy- and new-contract MessageChannelReference.link shapes through the normalizer', () => {
    // Production normalizer behavior: strip basePath if present, else identity.
    mocks.normalizeUrl.mockImplementation((href: string) =>
      href.startsWith('/docs/asyncapi') ? href.slice('/docs/asyncapi'.length) : href,
    );

    renderPanel(
      referencesNode({
        created: {
          exchanges: [
            {
              key: 'exchange.legacy',
              label: 'Legacy Exchange',
              link: '/docs/asyncapi/channels/users',
            },
            { key: 'exchange.new', label: 'New Exchange', link: '/channels/users' },
          ],
          queues: [],
        },
      }),
    );

    expect(mocks.normalizeUrl).toHaveBeenCalledWith('/docs/asyncapi/channels/users');
    expect(mocks.normalizeUrl).toHaveBeenCalledWith('/channels/users');
    expect(screen.getByRole('link', { name: 'Legacy Exchange' })).toHaveAttribute(
      'href',
      '/channels/users',
    );
    expect(screen.getByRole('link', { name: 'New Exchange' })).toHaveAttribute(
      'href',
      '/channels/users',
    );
  });

  it('returns empty output when references are missing for active message', () => {
    const { container } = renderPanel(referencesNode({ created: { exchanges: [], queues: [] } }), {
      activeMessageKey: 'created',
    });

    expect(container.firstChild).toBeNull();
  });

  it('renders nothing for a selected message without references instead of another message references', () => {
    const { container } = renderPanel(referencesNode({ created: CREATED_REFERENCES }), {
      messages: ['created', 'deleted'],
      activeMessageKey: 'deleted',
    });

    expect(container.firstChild).toBeNull();
  });
});
