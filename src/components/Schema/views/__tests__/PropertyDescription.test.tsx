import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createStore, Provider } from 'jotai';

import type { GlobalStoreAtom } from '../../../../jotai/store.js';
import type { PropertyType } from '../../../../types/schema.js';

import { globalStoreAtom } from '../../../../jotai/store.js';
import { normalizeOptions } from '../../../../options/normalizeOptions.js';
import { PropertyDescription } from '../PropertyDescription.js';

vi.mock('../../SchemaDescription.js', () => ({
  SchemaDescription: ({ value }: { value: unknown }) =>
    value ? <span>{String(value)}</span> : null,
}));

const patterns = [
  { pattern: '_session_id=', description: 'first' },
  { pattern: '_tracking_id=', description: 'second' },
];

function renderDescription(property: Partial<PropertyType>, hideSchemaPattern = false) {
  const jotaiStore = createStore();
  jotaiStore.set(globalStoreAtom, {
    items: [],
    store: {} as GlobalStoreAtom['store'],
    options: normalizeOptions({
      specType: 'openapi',
      downloadUrls: [],
      metadata: {},
      basePath: '',
      hideSchemaPattern,
    }),
  });

  return render(
    <Provider store={jotaiStore}>
      <PropertyDescription property={{ type: 'string', ...property }} />
    </Provider>,
  );
}

const rowTexts = () =>
  screen.getAllByRole('row').map((row) => [...row.children].map((cell) => cell.textContent));

describe('PropertyDescription', () => {
  it('shows only the description when there are no pattern parts', () => {
    renderDescription({ description: 'plain', pattern: '^a$' });

    expect(screen.getByText('plain')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it.each(['first', 'second'])('shows each description once, next to its pattern (%s)', (own) => {
    renderDescription({ description: own, patterns });

    expect(rowTexts()).toEqual([
      ['Pattern', 'Description'],
      ['_session_id=', 'first'],
      ['_tracking_id=', 'second'],
    ]);
    expect(screen.getAllByText(own)).toHaveLength(1);
  });

  it('shows a general description above the patterns', () => {
    renderDescription({ description: 'General', patterns });

    expect(screen.getByText('General')).toBeInTheDocument();
    expect(rowTexts()).toHaveLength(3);
  });

  it('shows only the description when hideSchemaPattern is enabled', () => {
    renderDescription({ description: 'first', patterns }, true);

    expect(screen.getByText('first')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
