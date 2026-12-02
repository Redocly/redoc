import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import type { AsyncApiDefinition } from '../../../../types/asyncapi.js';
import type { ApiItem } from '../../../../types/store.js';

import { processAsyncApiDocument } from '../../../../adapters/asyncapi/index.js';
import { collectAllItems } from '../../../../adapters/__tests__/utils.js';
import { ComponentMapper } from '../../../Mapper.js';
import { options, renderWithFixture } from '../../../__tests__/harness.js';
import { routePathOf } from '../../../../utils/routing.js';
import { toElementId } from '../../../../utils/url.js';

vi.mock('@redocly/theme/components/JsonViewer/JsonViewer', () => ({
  JsonViewer: ({ data }: { data: unknown }) => (
    <div data-testid="json-viewer">{JSON.stringify(data)}</div>
  ),
}));

const document: AsyncApiDefinition = {
  asyncapi: '3.0.0',
  info: { title: 'Orders', version: '1.0.0' },
  channels: {
    orders: {
      address: 'orders',
      messages: {
        orderPlaced: { summary: 'An order was placed.', payload: { type: 'string' } },
        orderShipped: {
          summary: 'An order was shipped.',
          payload: { type: 'string' },
          bindings: { amqp: { contentEncoding: 'shipped-encoding', bindingVersion: '0.3.0' } },
        },
        orderCancelled: { summary: 'An order was cancelled.', payload: { type: 'string' } },
      },
    },
  },
};

function renderChannel(hash = '', { withItems = true } = {}) {
  const opts = options('openapi', { specType: 'asyncapi' });
  const result = processAsyncApiDocument({
    type: 'asyncapi',
    document,
    options: opts,
    basePath: '/',
  });
  const items = collectAllItems(result.items);
  const channel = items.find(
    (item): item is ApiItem & { content: NonNullable<ApiItem['content']> } =>
      Boolean(item.content && JSON.stringify(item.content).includes('"variant":"messages"')),
  );
  if (!channel) throw new Error('channel item not found');
  const itemId = routePathOf(channel);
  window.location.hash = hash && `#${toElementId(itemId, '')}${hash}`;

  renderWithFixture(
    <ComponentMapper
      type={channel.content.contentType}
      content={channel.content}
      itemPath={itemId}
    />,
    { items: withItems ? result.items : [], store: result.store, options: opts },
    { itemId },
  );
}

const bindingShown = (): boolean => screen.queryByText(/shipped-encoding/) !== null;

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

describe('AsyncAPI message selection', () => {
  it('shows the first message and no other message binding while nothing is picked', () => {
    renderChannel();

    expect(screen.getByText('An order was placed.')).toBeInTheDocument();
    expect(bindingShown()).toBe(false);
  });

  it('shows the binding of a picked message and hides it again for a message without one', () => {
    renderChannel();

    fireEvent.click(screen.getByRole('tab', { name: 'orderShipped' }));
    expect(screen.getByText('An order was shipped.')).toBeInTheDocument();
    expect(bindingShown()).toBe(true);

    fireEvent.click(screen.getByRole('tab', { name: 'orderCancelled' }));
    expect(screen.getByText('An order was cancelled.')).toBeInTheDocument();
    expect(bindingShown()).toBe(false);
  });

  it('agrees on a deep-linked message from the first render', () => {
    renderChannel('/messages&m=ordershipped');

    expect(screen.getByText('An order was shipped.')).toBeInTheDocument();
    expect(bindingShown()).toBe(true);
  });

  it('resolves the deep-linked message from the panel keys when no channel item matches the item id', () => {
    renderChannel('/messages&m=ordershipped', { withItems: false });

    expect(bindingShown()).toBe(true);
  });
});
