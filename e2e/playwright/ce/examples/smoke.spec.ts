import { expect, test } from '../test.js';

import { StandalonePage } from '../page-objects/StandalonePage.js';
import { BUNDLE_URL, loadExamples } from './manifests.js';

// Every example renders the same Cafe API, so one sidebar path proves them all; react also renders
// the Cafe gRPC API at /grpc.
const CAFE_DOCS = {
  title: 'renders the docs',
  path: '/',
  menuPath: ['Orders', 'List all orders'],
  heading: 'List all orders',
};
const CAFE_GRPC_DOCS = {
  title: 'renders the gRPC docs',
  path: '/grpc',
  menuPath: ['MenuService', 'GetMenuItem'],
  heading: 'GetMenuItem',
};

const cases = loadExamples().flatMap((example) =>
  example.name === 'react'
    ? [
        { example, docs: CAFE_DOCS },
        { example, docs: CAFE_GRPC_DOCS },
      ]
    : [{ example, docs: CAFE_DOCS }],
);

for (const { example, docs } of cases) {
  test(`[${example.name}] ${docs.title}`, async ({ page, context }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    const requests: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });
    page.on('request', (request) => requests.push(request.url()));

    const startUrl = `${example.baseURL}${docs.path}`;
    const apiDocs = new StandalonePage(page);
    await apiDocs.goto(startUrl);

    await apiDocs.clickThroughMenu(...docs.menuPath);
    await expect(page.getByRole('heading', { name: docs.heading }).first()).toBeVisible();
    await expect(page, 'navigating updates the deep link').not.toHaveURL(startUrl);

    // The deep link must survive a fresh load: this is what each example's server or router
    // (nginx SPA fallback, Next catch-all, hash routing) is there for.
    const freshTab = await context.newPage();
    freshTab.on('pageerror', (error) => pageErrors.push(error.message));
    freshTab.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });
    await freshTab.goto(page.url());
    await expect(freshTab.getByRole('heading', { name: docs.heading }).first()).toBeInViewport();
    await freshTab.close();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    if (!example.usesNpm) {
      expect(requests, 'the page loaded the local build').toContain(BUNDLE_URL);
      // The spec itself may come from a CDN; only the Redoc bundle must not.
      expect(
        requests.filter((url) => url.endsWith('/redoc.standalone.js') && url !== BUNDLE_URL),
      ).toEqual([]);
    }
  });
}
