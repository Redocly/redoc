import { test, expect } from '@playwright/test';

import { ApiDocsPage } from '../page-objects/ApiDocsPage';
import { boundingBoxesInOneFrame } from '../utils/bounding-boxes';

test('the buttons of a query sample sit above the code, not over its first line', async ({
  page,
}) => {
  const apiDocs = new ApiDocsPage(page);
  await page.goto('/other/queries/enterprise');
  await apiDocs.waitForPageLoad();

  const firstLine = 'query enterprise($invitationToken: String, $slug: String!) {';
  const codeBlock = page
    .locator('[data-section-id="/other/queries/enterprise"]')
    .getByTestId('CodeBlock/CodeBlock')
    .filter({ hasText: firstLine });
  const controls = codeBlock.getByTestId('CodeBlock/CodeBlockControls');
  const code = codeBlock.locator('pre');
  await expect(controls.getByRole('button', { name: 'Copy' })).toBeVisible();

  const [controlsBox, codeBox] = await boundingBoxesInOneFrame(page, [controls, code]);
  expect(controlsBox.y + controlsBox.height).toBeLessThanOrEqual(codeBox.y);
});
