import { describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';

import type { ReactElement } from 'react';
import type { ThemeDataTransferObject } from '@redocly/theme/core/contexts';

import { ThemeDataContext } from '@redocly/theme/core/contexts/ThemeDataContext';
import { useThemeHooks } from '@redocly/theme/core/hooks/use-theme-hooks';

import { StandaloneThemeDataProvider } from '../StandaloneThemeData.js';
import { useTranslate } from '../../hooks/useTranslate.js';

function Texts(): ReactElement {
  const translate = useTranslate('openapi');
  return (
    <ul data-testid="texts">
      <li>{translate('responses', 'Responses')}</li>
      <li>{translate('callbacks', 'Callbacks')}</li>
      <li>{translate('showMoreScopes', { defaultValue: 'Show 3 more scopes', count: 3 })}</li>
      <li>{translate('search.cancel', 'Cancel')}</li>
      <li>{translate('constructor', 'Constructor')}</li>
    </ul>
  );
}

function renderTexts(labels?: Record<string, string>): (string | null)[] {
  const { getByTestId } = render(
    <StandaloneThemeDataProvider labels={labels}>
      <Texts />
    </StandaloneThemeDataProvider>,
  );
  return Array.from(getByTestId('texts').children, (item) => item.textContent);
}

function HighlightedJson(): ReactElement {
  const { highlight } = useThemeHooks().useCodeHighlight();
  return (
    <div data-testid="code" dangerouslySetInnerHTML={{ __html: highlight('{"a": 1}', 'json') }} />
  );
}

describe('StandaloneThemeDataProvider', () => {
  it('highlights code', () => {
    const { getByTestId } = render(
      <StandaloneThemeDataProvider>
        <HighlightedJson />
      </StandaloneThemeDataProvider>,
    );

    expect(getByTestId('code').querySelector('.th-code--json .th-token')).not.toBeNull();
  });

  it('uses the default texts without labels', () => {
    const defaultTexts = ['Responses', 'Callbacks', 'Show 3 more scopes', 'Cancel', 'Constructor'];

    expect(renderTexts()).toEqual(defaultTexts);
    cleanup();
    expect(renderTexts({})).toEqual(defaultTexts);
  });

  it('uses the labels and keeps the default of the other texts', () => {
    expect(
      renderTexts({
        'openapi.responses': 'Antworten',
        'openapi.showMoreScopes': '{{count}} weitere Scopes, {{unknown}}',
        'search.cancel': 'Abbrechen',
      }),
    ).toEqual([
      'Antworten',
      'Callbacks',
      '3 weitere Scopes, {{unknown}}',
      'Abbrechen',
      'Constructor',
    ]);
  });

  it('still highlights code with labels', () => {
    const { getByTestId } = render(
      <StandaloneThemeDataProvider labels={{ 'openapi.responses': 'Antworten' }}>
        <HighlightedJson />
      </StandaloneThemeDataProvider>,
    );

    expect(getByTestId('code').querySelector('.th-code--json .th-token')).not.toBeNull();
  });

  it('keeps theme data from an outer provider', () => {
    const outer = {
      hooks: { useCodeHighlight: () => ({ highlight: () => 'outer' }) },
    } as unknown as ThemeDataTransferObject;

    const { getByTestId } = render(
      <ThemeDataContext.Provider value={outer}>
        <StandaloneThemeDataProvider>
          <HighlightedJson />
        </StandaloneThemeDataProvider>
      </ThemeDataContext.Provider>,
    );

    expect(getByTestId('code')).toHaveTextContent(/^outer$/);
  });
});
