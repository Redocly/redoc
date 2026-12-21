import { describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { createStore, Provider } from 'jotai';

import type { CodeSamplePanelItem } from '../../../../types/content.js';
import type { OpenAPIDefinition } from '../../../../types/openapi.js';
import type { ApiItem } from '../../../../types/store.js';

import { globalStoreAtom } from '../../../../jotai/store.js';
import { normalizeOptions } from '../../../../options/normalizeOptions.js';
import { markdocParser } from '../../../markdoc/markdocParser.js';
import { processOpenApiDocument } from '../../../../adapters/openapi/index.js';
import { collectAllItems } from '../../../../adapters/__tests__/utils.js';
import { ItemIdContext } from '../../../../hooks/useDeepLinkSection.js';
import { CodeSampleItem } from '../CodeSampleItem.js';

const petBody = {
  content: {
    'application/json': {
      schema: { type: 'object', properties: { name: { type: 'string', example: 'Rex' } } },
    },
  },
};

const document = {
  openapi: '3.1.0',
  info: { title: 'Pets', version: '1.0.0' },
  servers: [{ url: 'https://api.example.com' }],
  paths: {
    '/pets': {
      post: {
        operationId: 'addPet',
        requestBody: petBody,
        responses: { '204': { description: 'Added' } },
      },
      get: {
        operationId: 'listPets',
        responses: { '204': { description: 'Listed' } },
      },
      put: {
        operationId: 'replacePet',
        requestBody: petBody,
        responses: { '204': { description: 'Replaced' } },
        'x-codeSamples': [{ lang: 'curl', label: 'TEST', source: 'hand-written TEST sample' }],
      },
    },
  },
  webhooks: {
    petAdded: {
      post: { requestBody: petBody, responses: { '200': { description: 'Received' } } },
    },
    petRemoved: {
      post: {
        requestBody: petBody,
        responses: { '200': { description: 'Received' } },
        'x-codeSamples': [{ lang: 'curl', source: 'hand-written webhook sample' }],
      },
    },
    petPinged: {
      post: {
        responses: { '200': { description: 'Received' } },
        'x-codeSamples': [{ lang: 'curl', source: 'hand-written ping sample' }],
      },
    },
  },
} as unknown as OpenAPIDefinition;

type LanguageConfig = { lang: string; label?: string };

function findSample(items: ApiItem[], match: (sample: CodeSamplePanelItem) => boolean) {
  for (const item of items) {
    for (const child of item.content?.children ?? []) {
      if (!('panels' in child)) continue;
      for (const panel of child.panels ?? []) {
        const sample = panel.children.find(
          (entry): entry is CodeSamplePanelItem => entry.kind === 'code-sample' && match(entry),
        );
        if (sample) return sample;
      }
    }
  }
  throw new Error('no code sample panel');
}

const addPet = (sample: CodeSamplePanelItem) =>
  !sample.isWebhook && sample.source.method === 'POST';
const listPets = (sample: CodeSamplePanelItem) => sample.source.method === 'GET';
const replacePet = (sample: CodeSamplePanelItem) => sample.source.method === 'PUT';
const petAdded = (sample: CodeSamplePanelItem) =>
  Boolean(sample.isWebhook) && !sample.definitionSamples?.length;
const petRemoved = (sample: CodeSamplePanelItem) =>
  Boolean(sample.isWebhook) &&
  Boolean(sample.definitionSamples?.length) &&
  Boolean(sample.source.requestBody);
const petPinged = (sample: CodeSamplePanelItem) =>
  Boolean(sample.isWebhook) && !sample.source.requestBody;

async function renderPanel(
  languages: LanguageConfig[],
  match: (sample: CodeSamplePanelItem) => boolean,
): Promise<{ text: string; code: string | undefined }> {
  const options = normalizeOptions({
    specType: 'openapi',
    downloadUrls: [],
    metadata: {},
    basePath: '',
    markdownParser: markdocParser,
    codeSamples: { languages },
  });
  const result = await processOpenApiDocument({
    type: 'openapi',
    document,
    basePath: '/',
    options,
  });
  const items = collectAllItems(result.items);
  const jotaiStore = createStore();
  jotaiStore.set(globalStoreAtom, { items, store: result.store, options });
  const { container } = render(
    <Provider store={jotaiStore}>
      <ItemIdContext.Provider value="pets">
        <CodeSampleItem node={findSample(items, match)} />
      </ItemIdContext.Provider>
    </Provider>,
  );
  const panel = {
    text: container.textContent ?? '',
    code: container.querySelector('pre')?.textContent,
  };
  cleanup();
  return panel;
}

describe('CodeSampleItem with a custom language label', () => {
  it('shows the request payload under a custom Payload label', async () => {
    const { text } = await renderPanel([{ lang: 'Payload', label: 'TEST' }], addPet);

    expect(text).toContain('TEST');
    expect(text).toContain('"name": "Rex"');
    expect(text).not.toContain('Language is not supported');
  });

  it('says there is no request payload under a custom Payload label', async () => {
    const { text } = await renderPanel([{ lang: 'Payload', label: 'TEST' }], listPets);

    expect(text).toContain('TEST');
    expect(text).toContain('No request payload');
    expect(text).not.toContain('Language is not supported');
  });

  it('shows the payload, not the x-codeSamples entry, when both carry the same label', async () => {
    const curlTab = await renderPanel([{ lang: 'curl', label: 'TEST' }], replacePet);
    const payloadTab = await renderPanel([{ lang: 'Payload', label: 'TEST' }], replacePet);

    expect(curlTab.code).toBe('hand-written TEST sample');
    expect(payloadTab.text).toContain('"name": "Rex"');
    expect(payloadTab.text).not.toContain('hand-written TEST sample');
  });

  it('shows the webhook payload under a custom Payload label', async () => {
    const { text } = await renderPanel(
      [
        { lang: 'curl', label: 'Shell' },
        { lang: 'Payload', label: 'Event body' },
      ],
      petAdded,
    );

    expect(text).toContain('Event body');
    expect(text).toContain('"name": "Rex"');
  });

  it('opens a webhook on its Payload tab when an x-codeSamples language comes first', async () => {
    const { text } = await renderPanel(
      [{ lang: 'curl' }, { lang: 'Payload', label: 'Event body' }],
      petRemoved,
    );

    expect(text).toContain('Event body');
    expect(text).toContain('"name": "Rex"');
    expect(text).not.toContain('hand-written webhook sample');
  });

  it('shows only the Payload tab of a webhook without a request body, not its x-codeSamples', async () => {
    const { text } = await renderPanel(
      [{ lang: 'curl' }, { lang: 'Payload', label: 'Event body' }],
      petPinged,
    );

    expect(text).toContain('Event body');
    expect(text).toContain('No request payload');
    expect(text).not.toContain('hand-written ping sample');
  });

  it('shows the payload under a label that names another language', async () => {
    const { text } = await renderPanel([{ lang: 'Payload', label: 'curl' }], addPet);

    expect(text).toContain('"name": "Rex"');
    expect(text).not.toContain('curl -i');
  });
});
