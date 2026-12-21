import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';

import { RedocStandalone, prepareApiDocs } from '../RedocStandalone.js';
import { RedoclyApiDocs } from '../RedoclyApiDocs.js';
import { createMarkdocAdapter } from '../components/markdoc/markdocAdapter.js';

const SPEC = {
  openapi: '3.1.0',
  info: {
    title: 'Sanitize',
    version: '1.0.0',
    description:
      'Intro text <iframe srcdoc="<script>alert(1)</script>"></iframe> <a href="javascript:alert(1)">link</a>',
  },
  paths: {},
};

const OPTIONS = { sanitize: true, disableTelemetry: true };

function unsafeElements(): Element[] {
  return [...document.querySelectorAll('iframe, a[href^="javascript:"]')];
}

describe('sanitize: true with an adapter created without options', () => {
  afterEach(cleanup);

  it('sanitizes the descriptions of a prepared model', async () => {
    const prepared = await prepareApiDocs({ spec: structuredClone(SPEC), options: OPTIONS });

    await act(async () => {
      render(
        <RedoclyApiDocs
          items={prepared.items}
          store={prepared.store}
          options={prepared.options}
          basePath="/"
          markdownAdapter={createMarkdocAdapter()}
        />,
      );
    });

    expect(await screen.findByText(/Intro text/)).toBeInTheDocument();
    expect(unsafeElements()).toEqual([]);
  });

  it('sanitizes the descriptions of a prepared model in server-rendered markup', async () => {
    const prepared = await prepareApiDocs({ spec: structuredClone(SPEC), options: OPTIONS });

    const html = renderToString(
      <RedoclyApiDocs
        items={prepared.items}
        store={prepared.store}
        options={prepared.options}
        basePath="/"
        markdownAdapter={createMarkdocAdapter()}
      />,
    );

    expect(html).toContain('Intro text');
    expect(html).not.toMatch(/<iframe|javascript:/);
  });

  it('sanitizes the descriptions that RedocStandalone renders with a markdownAdapter prop', async () => {
    render(
      <RedocStandalone
        spec={structuredClone(SPEC)}
        options={OPTIONS}
        markdownAdapter={createMarkdocAdapter()}
      />,
    );

    expect(await screen.findByText(/Intro text/)).toBeInTheDocument();
    expect(unsafeElements()).toEqual([]);
  });
});
