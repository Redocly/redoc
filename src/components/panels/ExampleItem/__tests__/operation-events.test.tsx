import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { createStore } from 'jotai';
import '@testing-library/jest-dom/vitest';
import { createThemeHooksStub } from '@redocly/theme/testing';

import type { ReactElement } from 'react';
import type {
  CallbackPayloadPanelItem,
  CodeSamplePanelItem,
  ResponseExamplesPanelItem,
} from '../../../../types/content.js';
import type { Events } from '../../../../types/events.js';
import type { OpenAPIDefinition } from '../../../../types/openapi.js';
import type { Fixture } from '../../../__tests__/harness.js';

import { environmentAtom } from '../../../../jotai/app.js';
import { itemStoreAtom } from '../../../../jotai/itemStore.js';
import { writeAppState } from '../../../../utils/app-state-storage.js';
import { findNodes, openApiFixture, renderWithFixture } from '../../../__tests__/harness.js';
import { CallbackPayloadItem } from '../CallbackPayloadItem.js';
import { CodeSampleItem } from '../CodeSampleItem.js';
import { ResponseExampleItem } from '../ResponseExampleItem.js';

vi.mock('@redocly/theme/core/openapi', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useThemeHooks: () => createThemeHooksStub(),
}));

const ITEM_ID = 'test/item';

const document = {
  openapi: '3.0.3',
  info: { title: 'Pets API', version: '1.0.0' },
  servers: [
    { url: 'https://test.example.com', description: 'Test env' },
    { url: 'https://prod.example.com', description: 'Prod env' },
  ],
  paths: {
    '/pets': {
      post: {
        operationId: 'addPet',
        summary: 'Add a pet',
        'x-codeSamples': [
          { lang: 'curl', label: 'cURL', source: 'curl https://example.com/pets' },
          { lang: 'Python', label: 'Python', source: 'requests.post("/pets")' },
        ],
        requestBody: {
          content: {
            'application/json': {
              examples: { dog: { summary: 'Dog', value: { name: 'Rex' } } },
            },
          },
        },
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                examples: { cat: { summary: 'Cat', value: { name: 'Tom' } } },
              },
            },
          },
        },
        callbacks: {
          petAdopted: {
            '/adoptions': {
              post: {
                servers: [
                  { url: 'https://hooks.example.com', description: 'Hooks' },
                  { url: 'https://hooks-backup.example.com', description: 'Hooks backup' },
                ],
                requestBody: {
                  content: {
                    'application/xml': {
                      schema: { type: 'object', properties: { name: { type: 'string' } } },
                      example: { name: 'Tom' },
                    },
                  },
                },
                responses: { '200': { description: 'OK' } },
              },
            },
          },
        },
      },
    },
  },
} as unknown as OpenAPIDefinition;

const OPERATION_FIELDS = {
  operationId: 'POST:/pets',
  operationPath: '/pets',
  operationHttpVerb: 'POST',
  operationSummary: 'Add a pet',
};

let fixture: Fixture;

beforeAll(async () => {
  vi.spyOn(window, 'prompt').mockReturnValue(null);
  fixture = await openApiFixture(document);
});

beforeEach(() => {
  writeAppState('redoc.appStore', null);
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
});

function node<T extends { kind: string }>(kind: string): T {
  const [found] = findNodes<T>(fixture.items, (n) => n.kind === kind);
  return found;
}

function renderWithEvents(ui: ReactElement, events: Events) {
  const store = createStore();
  store.set(itemStoreAtom(ITEM_ID), { selectedCallback: 'petAdopted/post' });
  return renderWithFixture(
    ui,
    { ...fixture, options: { ...fixture.options, events } },
    { itemId: ITEM_ID, store },
  );
}

function codeBlockCopyButton(container: HTMLElement): HTMLElement {
  const header = container.querySelector<HTMLElement>('.code-block-header');
  if (!header) throw new Error('No code block header');
  return within(header).getByTestId('copy-button');
}

function pick(trigger: HTMLElement, label: string): void {
  fireEvent.click(trigger);
  const item = screen.getAllByText(label).find((el) => el.closest('[role="menuitem"]'));
  if (!item) throw new Error(`Menu item "${label}" not found`);
  fireEvent.click(item);
}

describe('operation events', () => {
  it('sends a copied response sample to codeSamplesCopy', () => {
    const codeSamplesCopy = vi.fn();
    const { container } = renderWithEvents(
      <ResponseExampleItem node={node<ResponseExamplesPanelItem>('response')} />,
      { codeSamplesCopy },
    );

    fireEvent.click(codeBlockCopyButton(container));

    expect(codeSamplesCopy).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        eventType: 'CodeSampleCopied',
        type: 'response',
        ...OPERATION_FIELDS,
        exampleMimeType: 'application/json',
        exampleId: 'cat',
      }),
    );
  });

  it('sends a copied request sample and a language switch with the operation summary', () => {
    const codeSamplesCopy = vi.fn();
    const codeSamplesLanguageSwitch = vi.fn();
    const { container } = renderWithEvents(
      <CodeSampleItem node={node<CodeSamplePanelItem>('code-sample')} />,
      { codeSamplesCopy, codeSamplesLanguageSwitch },
    );

    pick(within(container).getByRole('button', { name: 'curl' }), 'Python');
    fireEvent.click(codeBlockCopyButton(container));

    expect(codeSamplesLanguageSwitch).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ ...OPERATION_FIELDS, lang: 'Python', label: 'Python' }),
    );
    expect(codeSamplesCopy).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ ...OPERATION_FIELDS, type: 'request', lang: 'Python' }),
    );
  });

  it('sends a server switch with the operation summary', () => {
    const targetServerSwitch = vi.fn();
    const { container } = renderWithEvents(
      <CodeSampleItem node={node<CodeSamplePanelItem>('code-sample')} />,
      { targetServerSwitch },
    );

    pick(within(container).getByRole('button', { name: /post/i }), 'Prod env');

    expect(targetServerSwitch).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ ...OPERATION_FIELDS, serverUrl: 'https://prod.example.com' }),
    );
  });

  it('switches the server even when the host callback throws', () => {
    const targetServerSwitch = vi.fn(() => {
      throw new Error('host failure');
    });
    const uncaught = vi.fn((event: ErrorEvent) => event.preventDefault());
    window.addEventListener('error', uncaught);
    const { container, jotaiStore } = renderWithEvents(
      <CodeSampleItem node={node<CodeSamplePanelItem>('code-sample')} />,
      { targetServerSwitch },
    );

    pick(within(container).getByRole('button', { name: /post/i }), 'Prod env');
    window.removeEventListener('error', uncaught);

    expect(uncaught).toHaveBeenCalledOnce();
    expect(jotaiStore.get(environmentAtom)[0].server).toBe('https://prod.example.com');
  });

  it('sends a copied request payload to codeSamplesCopy', () => {
    const codeSamplesCopy = vi.fn();
    const { container } = renderWithEvents(
      <CodeSampleItem node={node<CodeSamplePanelItem>('code-sample')} />,
      { codeSamplesCopy },
    );

    pick(within(container).getByRole('button', { name: 'curl' }), 'Payload');
    fireEvent.click(codeBlockCopyButton(container));

    expect(codeSamplesCopy).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        ...OPERATION_FIELDS,
        type: 'request',
        exampleMimeType: 'application/json',
        exampleId: 'dog',
      }),
    );
  });

  it('sends a copied callback payload to codeSamplesCopy', () => {
    const codeSamplesCopy = vi.fn();
    const { container } = renderWithEvents(
      <CallbackPayloadItem node={node<CallbackPayloadPanelItem>('callback-payload')} />,
      { codeSamplesCopy },
    );

    fireEvent.click(codeBlockCopyButton(container));

    expect(codeSamplesCopy).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        type: 'callback',
        operationId: 'POST:/adoptions',
        operationPath: '/adoptions',
        operationHttpVerb: 'POST',
        exampleMimeType: 'application/xml',
      }),
    );
  });

  it('sends a callback server switch with the displayed fallbacks when the callback has no path', () => {
    const targetServerSwitch = vi.fn();
    const callback = node<CallbackPayloadPanelItem>('callback-payload');
    const { container } = renderWithEvents(
      <CallbackPayloadItem node={{ ...callback, path: undefined, httpVerb: undefined }} />,
      { targetServerSwitch },
    );

    pick(within(container).getByRole('button', { name: /post/i }), 'Hooks backup');

    expect(targetServerSwitch).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        operationId: 'POST:Callback',
        operationPath: 'Callback',
        operationHttpVerb: 'POST',
        serverUrl: 'https://hooks-backup.example.com',
      }),
    );
  });
});
