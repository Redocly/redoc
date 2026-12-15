import { expect, test } from '../test.js';

import { StandalonePage, readWindowState } from '../page-objects/StandalonePage.js';

const initUrl = (caseName: string) => `/pages/init-imperative.html?case=${caseName}`;

test('delivers analytics events to the host callbacks', async ({ page }) => {
  const apiDocs = new StandalonePage(page);
  await apiDocs.goto(initUrl('events'));
  await apiDocs.clickThroughMenu('beans', 'Create a bean');

  await apiDocs.openLanguageOptions();
  await apiDocs.languageOption('Python').click();

  await expect
    .poll(async () => (await readWindowState(page)).events?.length ?? 0)
    .toBeGreaterThan(0);

  const { events } = await readWindowState(page);
  expect(events?.[0]).toMatchObject({
    eventType: 'CodeSampleLanguageSwitched',
    action: 'LanguageSwitched',
    resource: 'Redocly_CodeSample',
    lang: 'Python',
    label: 'Python',
    operationId: 'POST:/beans',
    operationPath: '/beans',
    operationHttpVerb: 'POST',
  });
});

test('bundles a definition with a relative $ref on a page whose URL is not http', async ({
  page,
}) => {
  const bundleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('Could not bundle')) bundleErrors.push(message.text());
  });

  await new StandalonePage(page).goto(initUrl('vs-code-unresolved-ref'));

  expect(bundleErrors).toEqual([]);
});

test('renders a .proto URL with the info and servers options it is given', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  const apiDocs = new StandalonePage(page);
  await apiDocs.goto(initUrl('grpc'));

  await expect(page.getByRole('heading', { name: 'Cafe gRPC (1.0.0)' })).toBeVisible();
  await expect(page.locator('[data-testid="server-panel-item-name"]')).toHaveText(['Production']);

  await apiDocs.clickThroughMenu('OrderService', 'PlaceOrder');
  await expect(
    apiDocs
      .section('/cafe.v1.orderservice/placeorder')
      .first()
      .locator('.panel-request-samples [data-testid="source-code"]'),
  ).toContainText('grpc.cafe.example.com:443 cafe.v1.OrderService/PlaceOrder');
  expect(pageErrors).toEqual([]);
});

test('surfaces an unparseable definition as an alert instead of a blank page', async ({ page }) => {
  const apiDocs = new StandalonePage(page);
  await apiDocs.gotoExpectingFailure(initUrl('bad-definition'));

  await expect(apiDocs.alert).toContainText('Failed to load API description');
  await expect(apiDocs.sidebar).toHaveCount(0);
});
