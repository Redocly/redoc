import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { createThemeHooksStub } from '@redocly/theme/testing';

import type { ReactElement } from 'react';
import type { ApiDocsOptions } from '../../../../types/options.js';
import type { ApiSpecType } from '../../../../types/common.js';
import type { ApiStore, ExampleEntry } from '../../../../types/store.js';
import type { SchemaVariantSelection } from '../hooks.js';

import { globalStoreAtom } from '../../../../jotai/store.js';
import { ExampleSelector, VariantPicker } from '../selectors.js';

const { registeredKeys } = vi.hoisted(() => ({
  registeredKeys: [
    'openapi.example',
    'openapi.discriminator',
    'openapi.variant',
    'asyncapi.example',
    'asyncapi.variant',
  ],
}));

vi.mock('@redocly/theme/core/hooks/use-theme-hooks', () => ({
  useThemeHooks: () =>
    createThemeHooksStub({
      useTranslate: () => ({ translate: (key?: string) => `«${key}»` }),
      useTranslationKeys: () => registeredKeys,
    }),
}));

function renderOnPage(
  specType: ApiSpecType,
  ui: ReactElement,
  exampleStore: Record<string, ExampleEntry> = {},
): void {
  const store = createStore();
  store.set(globalStoreAtom, {
    items: [],
    store: { specType, exampleStore } as unknown as ApiStore,
    options: { specType } as ApiDocsOptions,
  });
  render(<Provider store={store}>{ui}</Provider>);
}

function selection(kind: SchemaVariantSelection['kind']): SchemaVariantSelection {
  return {
    options: [
      { key: 'card', label: 'Card' },
      { key: 'transfer', label: 'Bank transfer' },
    ],
    activeIdx: 1,
    onSelect: () => {},
    kind,
    optionMeta: [{}, {}],
  };
}

describe.each(['openapi', 'asyncapi'] as const)('panel dropdown labels on a %s page', (spec) => {
  it('keeps "Discriminator" as the label of a discriminator axis in every language', () => {
    renderOnPage(spec, <VariantPicker selection={selection('discriminator')} />);

    expect(screen.getByRole('button', { name: 'Bank transfer Discriminator' })).toBeInTheDocument();
  });

  it('translates the variant label in the accessible name', () => {
    renderOnPage(spec, <VariantPicker selection={selection('oneOf')} />);

    expect(
      screen.getByRole('button', { name: `Bank transfer «${spec}.variant»` }),
    ).toBeInTheDocument();
  });

  it('translates the example label in the accessible name', () => {
    renderOnPage(
      spec,
      <ExampleSelector exampleIds={['a', 'b']} selectedIdx={1} onSelect={() => {}} />,
      {
        a: { id: 'a', value: 1, summary: 'Card' },
        b: { id: 'b', value: 2, summary: 'Bank transfer' },
      },
    );

    expect(
      screen.getByRole('button', { name: `Bank transfer «${spec}.example»` }),
    ).toBeInTheDocument();
  });

  it('translates the numbered name of an example that has no summary', () => {
    renderOnPage(
      spec,
      <ExampleSelector exampleIds={['a', 'b']} selectedIdx={1} onSelect={() => {}} />,
      {
        a: { id: 'a', value: 1 },
        b: { id: 'b', value: 2 },
      },
    );

    expect(
      screen.getByRole('button', { name: `«${spec}.example» 2 «${spec}.example»` }),
    ).toHaveTextContent(`«${spec}.example» 2`);
  });
});
