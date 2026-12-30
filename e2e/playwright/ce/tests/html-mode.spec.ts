import { expect, test } from '../test.js';

import { StandalonePage } from '../page-objects/StandalonePage.js';

const CODE_SAMPLES = '/fixtures/code-samples.yaml';

const optionsUrl = (params: Record<string, string>) =>
  `/pages/options-attributes.html?${new URLSearchParams(params).toString()}`;

test('boots from a module script tag with the documented export surface', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  const apiDocs = new StandalonePage(page);
  await apiDocs.goto('/pages/auto-init.html');

  await expect(apiDocs.section('/').first()).toContainText('Redocly Cafe');
  expect(
    await page.evaluate(
      async (url) => Object.keys(await import(url)).sort(),
      '/bundles/redoc.standalone.js',
    ),
  ).toEqual(['RedocStandalone', 'hydrate', 'init']);
  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test.describe('attribute to option conversion', () => {
  test('kebab-case attributes become camelCase options', async ({ page }) => {
    const apiDocs = new StandalonePage(page);
    await apiDocs.goto(
      optionsUrl({ 'spec-url': CODE_SAMPLES, 'schema-definitions-tag-name': 'Schemas' }),
    );

    await expect(
      apiDocs.sidebar.locator('[data-testid="menu-item-label"]', { hasText: 'Schemas' }),
    ).toBeVisible();
  });

  test('an already-camelCase attribute is not recognized', async ({ page }) => {
    const apiDocs = new StandalonePage(page);
    await apiDocs.goto(
      optionsUrl({ 'spec-url': CODE_SAMPLES, schemaDefinitionsTagName: 'Schemas' }),
    );

    await expect(apiDocs.sidebar.locator('[data-testid="menu-item-label"]').first()).toBeVisible();
    await expect(
      apiDocs.sidebar.locator('[data-testid="menu-item-label"]', { hasText: 'Schemas' }),
    ).toHaveCount(0);
  });
});

test.describe('navigation attribute', () => {
  const PAGE_ACTIONS = '[data-testid="page-actions"]';

  test('keyboard copy announces success without moving focus off the button', async ({ page }) => {
    const apiDocs = new StandalonePage(page);
    await apiDocs.goto(optionsUrl({ navigation: '{"actions":{"items":["copy"]}}' }));
    await page.evaluate(() => {
      document.execCommand = (command) => command === 'copy';
    });

    const actions = apiDocs.section('/').first().locator(PAGE_ACTIONS);
    const button = actions.getByRole('button', { name: 'Copy' });
    const status = actions.getByRole('status');
    await expect(status).toBeEmpty();
    await button.press('Enter');
    await expect(status).toHaveText('Copied!');
    await expect(button).toBeFocused();
  });

  test('keyboard copy from the actions menu announces success and gives focus back to the toggle', async ({
    page,
  }) => {
    const apiDocs = new StandalonePage(page);
    await apiDocs.goto(optionsUrl({ navigation: '{"actions":{"items":["claude","copy"]}}' }));
    await page.evaluate(() => {
      document.execCommand = (command) => command === 'copy';
    });

    const actions = apiDocs.section('/').first().locator(PAGE_ACTIONS);
    const toggle = actions.getByRole('button', { name: 'More actions' });
    await toggle.press('Enter');
    const copy = page.getByRole('menuitem', { name: /Copy for LLM/ });
    await copy.press('Enter');
    await expect(actions.getByRole('status')).toHaveText('Copied!');
    await expect(copy).toBeHidden();
    await expect(toggle).toBeFocused();
  });

  test('a JSON value with hide removes the page actions', async ({ page }) => {
    const apiDocs = new StandalonePage(page);
    await apiDocs.goto(optionsUrl({ navigation: '{"actions":{"hide":true}}' }));

    await expect(apiDocs.section('/').first()).toContainText('Redocly Cafe');
    await expect(page.locator(PAGE_ACTIONS)).toHaveCount(0);
  });

  test('a JSON value with items picks the actions and their order', async ({ page }) => {
    const apiDocs = new StandalonePage(page);
    await apiDocs.goto(optionsUrl({ navigation: '{"actions":{"items":["claude","copy"]}}' }));

    const actions = apiDocs.section('/').first().locator(PAGE_ACTIONS);
    await expect(actions.getByRole('button', { name: 'Open in Claude' })).toBeVisible();
    await actions.getByRole('button', { name: 'More actions' }).click();
    await expect(page.getByRole('menu')).toContainText('Copy for LLM');
    await expect(page.getByRole('menu')).not.toContainText('Open in ChatGPT');
  });
});

test.describe('routing', () => {
  test('defaults to hash routing', async ({ page }) => {
    const apiDocs = new StandalonePage(page);
    await apiDocs.goto('/pages/auto-init.html');
    await apiDocs.clickThroughMenu('Products');

    await expect(page).toHaveURL(/\/pages\/auto-init\.html#\/products$/);
  });

  test('router="history" switches to path-based URLs', async ({ page }) => {
    const apiDocs = new StandalonePage(page);
    await apiDocs.goto(optionsUrl({ router: 'history' }));
    await apiDocs.clickThroughMenu('Products');

    await expect(page).toHaveURL(/\/products$/);
    expect(new URL(page.url()).hash).toBe('');
  });
});

test.describe('spec type resolution', () => {
  test('an unrecognized type-of-usage does not break rendering', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    const apiDocs = new StandalonePage(page);
    await apiDocs.goto(optionsUrl({ 'type-of-usage': 'not-a-real-usage' }));

    await expect(apiDocs.section('/').first()).toContainText('Redocly Cafe');
    expect(pageErrors).toEqual([]);
  });

  test('a Swagger 2.0 document is converted on load', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    const apiDocs = new StandalonePage(page);
    await apiDocs.goto(optionsUrl({ 'spec-url': '/fixtures/swagger-2.yaml' }));
    await expect(page.getByText('https://petstore.example.test/v2')).toBeVisible();
    await apiDocs.clickThroughMenu('pets', 'Create a pet');

    const operation = apiDocs.section('/pets/createpet').first();
    await expect(operation).toContainText('api_key');
    await expect(operation).toContainText('Body');
    await expect(operation).toContainText('application/json');
    await expect(operation).toContainText('"name": "Rex"');
    expect(pageErrors).toEqual([]);
  });

  test('a .proto spec-url renders gRPC services with their imports', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    const apiDocs = new StandalonePage(page);
    await apiDocs.goto(optionsUrl({ 'spec-url': '/specs/cafe-grpc/cafe.proto' }));
    await apiDocs.clickThroughMenu('MenuService', 'GetMenuItem');

    const method = apiDocs.section('/cafe.v1.menuservice/getmenuitem').first();
    await expect(method).toContainText('GetMenuItem');
    // MenuItem is declared in menu.proto, which cafe.proto imports
    await expect(method).toContainText('MenuItem');
    expect(pageErrors).toEqual([]);
  });
});
