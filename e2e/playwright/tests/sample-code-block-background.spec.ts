import { test, expect, type Locator, type Page } from '@playwright/test';

import { goto } from '../helpers/commands';

type SampleCodeColors = { panel: string; panelBody: string; codeBlock: string; controls: string };

async function sampleCodeColors(section: Locator, panels: string[]): Promise<SampleCodeColors[]> {
  for (const panel of panels) {
    await expect(
      section.locator(`.${panel}`).getByTestId('CodeBlock/CodeBlock').first(),
    ).toBeVisible();
  }
  const selector = panels.map((panel) => `.${panel}`).join(', ');
  return section.evaluate((root, panelSelector) => {
    const colors: SampleCodeColors[] = [];
    for (const panel of root.querySelectorAll(panelSelector)) {
      const body = panel.querySelector('[data-component-name="Panel/PanelBody"]');
      if (!body) continue;
      for (const codeBlock of body.querySelectorAll(
        '[data-component-name="CodeBlock/CodeBlock"]',
      )) {
        const controls = codeBlock.querySelector(
          '[data-component-name="CodeBlock/CodeBlockControls"]',
        );
        colors.push({
          panel: [...panel.classList].find((name) => name.startsWith('panel-')) ?? '',
          panelBody: getComputedStyle(body).backgroundColor,
          codeBlock: getComputedStyle(codeBlock).backgroundColor,
          controls: controls ? getComputedStyle(controls).backgroundColor : 'rgba(0, 0, 0, 0)',
        });
      }
    }
    return colors;
  }, selector);
}

function expectCodeOnPanelColor(colors: SampleCodeColors[], panels: string[]): void {
  expect(new Set(colors.map(({ panel }) => panel))).toEqual(new Set(panels));
  for (const { panel, panelBody, codeBlock, controls } of colors) {
    expect({ panel, codeBlock, controls }).toEqual({
      panel,
      codeBlock: panelBody,
      controls: 'rgba(0, 0, 0, 0)',
    });
  }
}

const section = (page: Page, id: string): Locator => page.locator(`[data-section-id="${id}"]`);

const SAMPLE_PAGES: Array<{ name: string; path: string; panels: string[]; callback?: string }> = [
  {
    name: 'OpenAPI request, response and callback samples',
    path: '/page-translation/pets/createpet',
    panels: ['panel-request-samples', 'panel-response-samples', 'panel-callback-samples'],
    callback: 'Pet created callback',
  },
  {
    name: 'GraphQL samples',
    path: '/other/queries/enterprise',
    panels: ['panel-response-samples'],
  },
  {
    name: 'AsyncAPI message samples',
    path: '/asyncapi/rides/topics/ride-requests',
    panels: ['panel-response-samples'],
  },
  {
    name: 'AsyncAPI binding panels',
    path: '/asyncapi-amqp/orders/exchs/orderplacedexchange',
    panels: ['panel-api-docs', 'panel-response-samples'],
  },
];

test.describe('Code in sample panels', () => {
  for (const { name, path, panels, callback } of SAMPLE_PAGES) {
    test(`${name} show the code on the panel color`, async ({ page }) => {
      await goto(page, path);
      const operation = section(page, path);
      if (callback) await operation.getByRole('button', { name: callback }).click();

      expectCodeOnPanelColor(await sampleCodeColors(operation, panels), panels);
    });
  }

  test('samples show the code on the panel color in dark mode', async ({ page }) => {
    await goto(page, '/page-translation/pets/createpet');
    await page.evaluate(() => document.documentElement.classList.add('dark'));

    const panels = ['panel-request-samples', 'panel-response-samples'];
    expectCodeOnPanelColor(
      await sampleCodeColors(section(page, '/page-translation/pets/createpet'), panels),
      panels,
    );
  });

  test('--panel-samples-code-block-bg-color sets the code color and keeps the panel color', async ({
    page,
  }) => {
    await goto(page, '/theme-samples-code/menu/addmenuitem');
    const operation = section(page, '/theme-samples-code/menu/addmenuitem');

    const colors = await sampleCodeColors(operation, ['panel-request-samples']);
    expect(colors.length).toBeGreaterThan(0);
    for (const { codeBlock, panelBody } of colors) {
      expect({ codeBlock, panelBody }).toEqual({
        codeBlock: 'rgb(1, 2, 3)',
        panelBody: 'rgb(251, 251, 252)',
      });
    }
  });
});
