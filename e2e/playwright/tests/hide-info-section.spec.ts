import { test, expect } from '@playwright/test';

import { goto } from '../helpers/commands';
import { ApiDocsPage } from '../page-objects/ApiDocsPage';

test('hideInfoSection opens the base path on the first tag, without the overview', async ({
  page,
}) => {
  const apiDocs = new ApiDocsPage(page);
  await goto(page, '/cafe?hideInfoSection=true');

  await expect(apiDocs.section('/cafe/menu').getSection()).toBeVisible();
  await expect(apiDocs.getOverview()).toHaveCount(0);
  await expect(apiDocs.menuLabel('Cafe API')).toHaveCount(0);
  await expect(apiDocs.menuLabel('Introduction')).toHaveCount(0);
  await expect(apiDocs.menuLabel('menu')).toHaveAttribute('data-active', 'true');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  expect(new URL(page.url()).pathname).toBe('/cafe');
});
