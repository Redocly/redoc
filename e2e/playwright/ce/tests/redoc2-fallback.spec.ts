import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import type { Page } from '@playwright/test';

import { expect, test } from '../test.js';
import { StandalonePage } from '../page-objects/StandalonePage.js';

const FALLBACK_URL = '/latest/bundles/redoc.standalone.js';
const PAGE_URL = '/redoc2-page.html';
const MIGRATION_GUIDE = 'https://redocly.com/docs/redoc/config-migration';

const THEME = {
  colors: { primary: { main: '#dd5522' }, text: { primary: '#ffffff' } },
  sidebar: { width: '340px', backgroundColor: '#263238' },
};

// The pages as the Redoc 2 docs gave them: a classic script, then the tag or `Redoc.init()`.
const TAG_PAGE = `<!doctype html>
<body>
  <redoc spec-url="/specs/cafe.yaml" theme='${JSON.stringify(THEME)}'></redoc>
  <script src="${FALLBACK_URL}"></script>
</body>`;

const INIT_PAGE = `<!doctype html>
<body>
  <div id="redoc-container"></div>
  <script src="${FALLBACK_URL}"></script>
  <script>
    Redoc.init(
      '/specs/cafe.yaml',
      { scrollYOffset: 50, theme: ${JSON.stringify(THEME)} },
      document.getElementById('redoc-container'),
      (error) => { window.__callback = error ? String(error) : 'rendered'; },
    );
  </script>
</body>`;

// The page that the Redoc 2 command line tools build: server-rendered markup and its state.
const HYDRATE_PAGE = `<!doctype html>
<body>
  <div id="redoc"><p>Rendered by Redoc 2</p></div>
  <script src="${FALLBACK_URL}"></script>
  <script>
    const __redoc_state = {
      menu: { activeItemIdx: -1 },
      spec: {
        data: {
          openapi: '3.0.0',
          info: { title: 'Redocly Cafe', version: '1.0.0' },
          paths: { '/beans': { get: { responses: { 200: { description: 'OK' } } } } },
        },
      },
      searchIndex: {},
      options: { theme: ${JSON.stringify(THEME)} },
    };
    var container = document.getElementById('redoc');
    Redoc.hydrate(__redoc_state, container);
  </script>
</body>`;

const MODULE_PAGE = `<!doctype html>
<body>
  <redoc spec-url="/specs/cafe.yaml"></redoc>
  <script type="module" src="${FALLBACK_URL}"></script>
</body>`;

const IMPORT_PAGE = `<!doctype html>
<body>
  <div id="docs"></div>
  <script type="module">
    import * as latest from '${FALLBACK_URL}';
    import * as redoc from '/bundles/redoc.standalone.js';
    window.__callback = String(Object.keys(latest)) + ' = ' + String(Object.keys(redoc));
    latest.init('/specs/cafe.yaml', {}, document.getElementById('docs'));
  </script>
  <script type="module">
    import '${FALLBACK_URL}';
  </script>
</body>`;

/** Serves the page and the `latest` file the way the CDN does: the bundle with the fallback inside. */
async function openRedoc2Page(page: Page, html: string) {
  const fallback = execFileSync(
    'node',
    [fileURLToPath(new URL('../../../../scripts/add-redoc2-fallback.js', import.meta.url))],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );

  await page.route(`**${FALLBACK_URL}`, (route) =>
    route.fulfill({ contentType: 'application/javascript; charset=utf-8', body: fallback }),
  );
  await page.route(`**${PAGE_URL}`, (route) =>
    route.fulfill({ contentType: 'text/html', body: html }),
  );

  const warnings: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'warning') warnings.push(message.text());
  });
  const bundleRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('redoc.standalone.js')) bundleRequests.push(request.url());
  });
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  const apiDocs = new StandalonePage(page);
  await apiDocs.goto(PAGE_URL);
  await expect(apiDocs.section('/').first()).toContainText('Redocly Cafe');

  return { warnings, pageErrors, bundleRequests };
}

const rootVariable = (page: Page, name: string) =>
  page.evaluate(
    (variable) => getComputedStyle(document.documentElement).getPropertyValue(variable),
    name,
  );

function expectRedoc2Warnings(warnings: string[]) {
  expect(warnings).toEqual([
    `This page is set up for the old Redoc 2. Please migrate it to Redoc 3: ${MIGRATION_GUIDE}`,
    `Redoc 3 does not support these Redoc 2 theme options and ignores them: colors.text.primary, sidebar.backgroundColor. Use CSS variables instead, see ${MIGRATION_GUIDE}`,
  ]);
}

test('renders a Redoc 2 page that uses the redoc tag', async ({ page }) => {
  const { warnings, pageErrors, bundleRequests } = await openRedoc2Page(page, TAG_PAGE);

  expect(bundleRequests).toHaveLength(1);
  expect(await page.evaluate(() => Object.keys(window.Redoc ?? {}))).toEqual(['init', 'hydrate']);

  expect(await rootVariable(page, '--sidebar-width')).toBe('340px');
  expectRedoc2Warnings(warnings);
  expect(pageErrors).toEqual([]);
});

test('renders a Redoc 2 page that calls Redoc.init()', async ({ page }) => {
  const { warnings, pageErrors } = await openRedoc2Page(page, INIT_PAGE);

  await expect(page.locator('#redoc-container .menu-content')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__callback)).toBe('rendered');
  expect(await rootVariable(page, '--sidebar-width')).toBe('340px');
  expectRedoc2Warnings(warnings);
  expect(pageErrors).toEqual([]);
});

test('renders a Redoc 2 page with a theme in a browser without :has()', async ({ page }) => {
  await page.addInitScript(() => {
    const insertRule = CSSStyleSheet.prototype.insertRule;
    CSSStyleSheet.prototype.insertRule = function (rule, index) {
      if (rule.includes(':has(')) throw new DOMException('Invalid selector', 'SyntaxError');
      return insertRule.call(this, rule, index);
    };
  });
  const { pageErrors } = await openRedoc2Page(page, INIT_PAGE);

  await expect(page.locator('#redoc-container .menu-content')).toBeVisible();
  expect(await rootVariable(page, '--sidebar-width')).toBe('340px');
  expect(pageErrors).toEqual([]);
});

test('renders a Redoc 2 page that calls Redoc.hydrate()', async ({ page }) => {
  const { warnings, pageErrors } = await openRedoc2Page(page, HYDRATE_PAGE);

  await expect(page.locator('#redoc .menu-content')).toBeVisible();
  await expect(page.getByText('Rendered by Redoc 2')).toHaveCount(0);
  expectRedoc2Warnings(warnings);
  expect(pageErrors).toEqual([]);
});

test.describe('in light mode', () => {
  test.use({ colorScheme: 'light' });

  test('applies the Redoc 2 colors', async ({ page }) => {
    await openRedoc2Page(page, INIT_PAGE);

    expect(await rootVariable(page, '--color-primary-base')).toBe('#dd5522');
  });
});

test.describe('in dark mode', () => {
  test.use({ colorScheme: 'dark' });

  test('keeps the Redoc 3 colors', async ({ page }) => {
    await openRedoc2Page(page, INIT_PAGE);

    expect(await rootVariable(page, '--color-primary-base')).not.toBe('#dd5522');
  });
});

test('renders a page that loads the URL as a module script, without a warning', async ({
  page,
}) => {
  const { warnings, pageErrors } = await openRedoc2Page(page, MODULE_PAGE);

  expect(warnings).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('gives a page that imports the URL the exports of Redoc 3, without a warning', async ({
  page,
}) => {
  const { warnings, pageErrors } = await openRedoc2Page(page, IMPORT_PAGE);

  expect(await page.evaluate(() => [window.__callback, 'Redoc' in window])).toEqual([
    'RedocStandalone,hydrate,init = RedocStandalone,hydrate,init',
    false,
  ]);
  expect(warnings).toEqual([]);
  expect(pageErrors).toEqual([]);
});
