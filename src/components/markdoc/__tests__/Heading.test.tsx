import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import { createThemeHooksStub } from '@redocly/theme/testing';

import { Heading } from '../Heading.js';
import { openApiFixture, renderWithFixture } from '../../__tests__/harness.js';

vi.mock('@redocly/theme/core/hooks/use-theme-hooks', () => ({
  useThemeHooks: () => createThemeHooksStub(),
}));

afterEach(() => {
  cleanup();
});

async function renderHeading(id: string, itemId?: string): Promise<string | null | undefined> {
  const fixture = await openApiFixture({
    openapi: '3.1.0',
    info: { title: 'Quests', version: '1.0.0' },
    tags: [
      {
        name: 'Guide',
        'x-traitTag': true,
        description: [
          '## Plain {% #plain %}',
          '{% html name="div" %}',
          '### Nodes {% #node-kinds %}',
          '{% /html %}',
        ].join('\n'),
      },
    ],
    paths: {},
  });
  const { container } = renderWithFixture(
    <Heading level={2} id={id}>
      Title
    </Heading>,
    fixture,
    { itemId },
  );
  return container.querySelector('[data-deep-link-anchor] a')?.getAttribute('href');
}

describe('Heading link', () => {
  it('opens the page of a heading that is a section', async () => {
    expect(await renderHeading('guide/plain')).toBe('/guide/plain');
  });

  it('opens the page that renders a heading that is not a section', async () => {
    expect(await renderHeading('node-kinds', '/guide/plain')).toBe('/guide/plain#node-kinds');
  });

  it('stays on the current page for a heading outside every page', async () => {
    expect(await renderHeading('node-kinds')).toBe('/#node-kinds');
  });
});
