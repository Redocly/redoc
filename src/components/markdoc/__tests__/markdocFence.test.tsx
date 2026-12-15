import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { ThemeDataContext } from '@redocly/theme/core/contexts/ThemeDataContext';

import type { ComponentType } from 'react';
import type { ThemeDataTransferObject } from '@redocly/theme/core/contexts';

import { useCodeHighlight } from '../../../hooks/useCodeHighlight.js';
import { buildMarkdocOptions } from '../buildMarkdocOptions.js';
import { apiDocsMarkdocNodes } from '../defaultMarkdocConfig.js';
import { createMarkdocAdapter } from '../markdocAdapter.js';

afterEach(() => {
  cleanup();
});

const themeData = { hooks: { useCodeHighlight } } as ThemeDataTransferObject;

const renderDescription = (source: string) => {
  const adapter = createMarkdocAdapter();
  return render(
    <ThemeDataContext.Provider value={themeData}>
      {adapter.render(adapter.parse(source))}
    </ThemeDataContext.Provider>,
  );
};

describe('code fences in descriptions', () => {
  it('renders a JSON fence as a highlighted code block', () => {
    const { container } = renderDescription('```json\n{ "id": 42 }\n```\n');

    const code = container.querySelector('code.th-code--json');
    expect(code).not.toBeNull();
    expect(code?.querySelector('.th-token')).not.toBeNull();
    expect(code).toHaveTextContent('{ "id": 42 }');
  });

  it('renders a fence without a language as plain text', () => {
    const { container } = renderDescription('```\nplain <b>text</b>\n```\n');

    const code = container.querySelector('code.th-code');
    expect(code).toHaveTextContent('plain <b>text</b>');
    expect(code?.querySelector('.th-token')).toBeNull();
    expect(code?.querySelector('b')).toBeNull();
  });

  it('renders HTML in a fence as text when no highlighter is provided', () => {
    const adapter = createMarkdocAdapter();
    const { container } = render(
      <>{adapter.render(adapter.parse('```\n<img src=x onerror=alert(1)>\n```\n'))}</>,
    );

    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('[data-testid="source-code"]')).toHaveTextContent(
      '<img src=x onerror=alert(1)>',
    );
  });

  it('lets a host fence node and CodeBlock component replace the built-in ones', () => {
    const hostFence = { render: 'HostFence' };
    const HostCodeBlock = (() => null) as unknown as ComponentType;

    const options = buildMarkdocOptions({
      nodes: { fence: hostFence },
      components: { CodeBlock: HostCodeBlock },
    });

    expect(options.nodes?.fence).toBe(hostFence);
    expect(options.components?.CodeBlock).toBe(HostCodeBlock);
  });

  it('keeps fence out of the node set that hosts spread over their own nodes', () => {
    expect(apiDocsMarkdocNodes.fence).toBeUndefined();
  });
});
