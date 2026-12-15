import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';

import type { ReactElement } from 'react';
import type { ThemeDataTransferObject } from '@redocly/theme/core/contexts';

import { ThemeDataContext } from '@redocly/theme/core/contexts/ThemeDataContext';
import { useThemeHooks } from '@redocly/theme/core/hooks/use-theme-hooks';

import { StandaloneThemeDataProvider } from '../StandaloneThemeData.js';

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
