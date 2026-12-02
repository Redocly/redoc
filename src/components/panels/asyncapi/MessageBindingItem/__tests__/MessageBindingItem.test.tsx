import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createStore, Provider as JotaiProvider } from 'jotai';
import '@testing-library/jest-dom/vitest';

import type { MessageBindingNode, MessageBindingData } from '../../../../../types/content.js';
import type { ApiDocsOptions } from '../../../../../types/options.js';

import { panelKind } from '../../../../../types/common.js';
import { globalStoreAtom } from '../../../../../jotai/store.js';
import { itemStoreAtom } from '../../../../../jotai/itemStore.js';
import { ItemIdContext } from '../../../../../hooks/useDeepLinkSection.js';
import { channelItem } from '../../../../__tests__/channelItem.js';
import { MessageBindingPanelItem } from '../MessageBindingItem.js';

const mocks = vi.hoisted(() => ({
  schemaView: vi.fn(),
  jsonViewer: vi.fn(),
}));

vi.mock('../../../../Schema/SchemaView.js', () => ({
  SchemaView: (props: { schemaId: string }) => {
    mocks.schemaView(props);
    return <div data-testid="schema-view">{props.schemaId}</div>;
  },
}));

vi.mock('@redocly/theme/components/JsonViewer/JsonViewer', () => ({
  JsonViewer: (props: { data: unknown; expandLevel: number; controls: boolean }) => {
    mocks.jsonViewer(props);
    return <div data-testid="json-viewer">{JSON.stringify(props.data)}</div>;
  },
}));

const ITEM_ID = 'channel/orders';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function bindingNode(
  bindingsByMessageKey?: Record<string, MessageBindingData>,
): MessageBindingNode {
  return {
    kind: panelKind.MESSAGE_BINDING,
    title: 'Message bindings',
    children: bindingsByMessageKey
      ? [{ kind: panelKind.MESSAGE_BINDING, bindingsByMessageKey }]
      : [],
  };
}

function renderPanel(
  node: MessageBindingNode,
  { messages = ['created'], activeMessageKey = '', jsonSamplesDepth = 2 } = {},
) {
  const store = createStore();
  store.set(globalStoreAtom, {
    items: [channelItem(ITEM_ID, messages)],
    store: { schemaStore: {}, exampleStore: {}, securitySchemeStore: {} },
    options: { specType: 'asyncapi', downloadUrls: [], jsonSamplesDepth } as ApiDocsOptions,
  });
  store.set(itemStoreAtom(ITEM_ID), { activeMessageKey });
  return render(
    <JotaiProvider store={store}>
      <ItemIdContext.Provider value={ITEM_ID}>
        <MessageBindingPanelItem node={node} />
      </ItemIdContext.Provider>
    </JotaiProvider>,
  );
}

const KAFKA_BINDING: MessageBindingData = {
  bindingKey: 'kafka',
  keySchemaId: 'schema.messageKey',
  bindingValue: {
    schemaIdLocation: 'header',
    schemaIdPayloadEncoding: 'base64',
    schemaLookupStrategy: 'TopicIdStrategy',
    bindingVersion: '0.5.0',
  },
};

describe('MessageBindingPanelItem', () => {
  it('renders kafka-specific binding details and key schema', () => {
    renderPanel(bindingNode({ created: KAFKA_BINDING }));

    expect(screen.getByTestId('panel-message-bindings')).toBeInTheDocument();
    expect(screen.getByText('Schema ID Location')).toBeInTheDocument();
    expect(screen.getByText('header')).toBeInTheDocument();
    expect(screen.getByText('Schema ID payload encoding')).toBeInTheDocument();
    expect(screen.getByText('base64')).toBeInTheDocument();
    expect(screen.getByText('Schema lookup strategy')).toBeInTheDocument();
    expect(screen.getByText('TopicIdStrategy')).toBeInTheDocument();
    expect(screen.getByTestId('schema-view')).toHaveTextContent('schema.messageKey');
  });

  it('renders JSON binding and omits bindingVersion', () => {
    renderPanel(
      bindingNode({
        created: {
          bindingKey: 'amqp',
          bindingValue: { contentEncoding: 'gzip', bindingVersion: '0.2.0' },
        },
      }),
      { activeMessageKey: 'created', jsonSamplesDepth: 4 },
    );

    expect(screen.getByTestId('panel-message-bindings')).toBeInTheDocument();
    expect(screen.getByTestId('json-viewer')).toHaveTextContent('{"contentEncoding":"gzip"}');
    expect(mocks.jsonViewer).toHaveBeenCalledWith(
      expect.objectContaining({ data: { contentEncoding: 'gzip' }, expandLevel: 4 }),
    );
    expect(mocks.jsonViewer.mock.calls[0][0].controls).toBeUndefined();
  });

  it('renders an empty panel when there is no binding child item', () => {
    renderPanel(bindingNode());

    expect(screen.getByTestId('panel-message-bindings')).toBeInTheDocument();
    expect(mocks.schemaView).not.toHaveBeenCalled();
    expect(mocks.jsonViewer).not.toHaveBeenCalled();
  });

  it('renders nothing while the first message, shown by default, has no binding', () => {
    const { container } = renderPanel(bindingNode({ updated: KAFKA_BINDING }), {
      messages: ['created', 'updated'],
    });

    expect(container.firstChild).toBeNull();
  });

  it('renders nothing for a selected message without a binding instead of another message binding', () => {
    const { container } = renderPanel(bindingNode({ created: KAFKA_BINDING }), {
      messages: ['created', 'deleted'],
      activeMessageKey: 'deleted',
    });

    expect(container.firstChild).toBeNull();
  });
});
