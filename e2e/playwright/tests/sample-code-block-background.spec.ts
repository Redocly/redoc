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

/** Lists the visible text whose contrast with its background is below 3. */
async function unreadableText(cards: Locator): Promise<string[]> {
  return cards.evaluateAll((roots) => {
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('The browser has no 2D canvas');
    const paint = (colors: string[]): number[] => {
      context.fillStyle = '#fff';
      context.fillRect(0, 0, 1, 1);
      for (const color of colors) {
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
      }
      return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    };
    const luminance = (rgb: number[]): number => {
      const [r, g, b] = rgb
        .map((value) => value / 255)
        .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const unreadable: string[] = [];
    for (const root of roots) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const text = walker.currentNode.textContent?.trim();
        const element = walker.currentNode.parentElement;
        if (!text || !element?.checkVisibility()) continue;
        const backgrounds: string[] = [];
        for (let node: Element | null = element; node; node = node.parentElement) {
          backgrounds.unshift(getComputedStyle(node).backgroundColor);
        }
        const [lighter, darker] = [
          luminance(paint(backgrounds)),
          luminance(paint([...backgrounds, getComputedStyle(element).color])),
        ].sort((a, b) => b - a);
        const contrast = (lighter + 0.05) / (darker + 0.05);
        if (contrast < 3) unreadable.push(`${text}: ${contrast.toFixed(1)}`);
      }
    }
    return unreadable;
  });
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

  test('a project rule for a panel class wins over the card colors', async ({ page }) => {
    await goto(page, '/theme-samples-code/menu/getmenuitembyid');
    const response = section(page, '/theme-samples-code/menu/getmenuitembyid').locator(
      '.panel-response-samples',
    );

    await expect(response.getByText('"name"').first()).toHaveCSS('color', 'rgb(4, 5, 6)');
    await expect(response.getByTestId('Buttons/CopyButton').last()).toHaveCSS(
      'color',
      'rgb(7, 8, 9)',
    );
  });

  test('the open lists keep the site-wide dropdown colors', async ({ page }) => {
    await goto(page, '/theme-samples-code/menu/addmenuitem');
    const request = section(page, '/theme-samples-code/menu/addmenuitem').locator(
      '.panel-request-samples',
    );
    const triggers = request.locator('[data-component-name="Panel/PanelHeader"] [aria-haspopup]');
    await expect(triggers).toHaveCount(2);
    for (const trigger of await triggers.all()) {
      await trigger.click();
      const menu = page.getByTestId('Dropdown/DropdownMenu').filter({ visible: true });
      await expect(menu).toHaveCSS('background-color', 'rgb(255, 250, 240)');
      await expect(menu.getByRole('menuitem').first()).toHaveCSS('color', 'rgb(90, 40, 10)');
      expect(await unreadableText(menu)).toEqual([]);
      for (const copyButton of await menu.getByTestId('Buttons/CopyButton').all()) {
        await expect(copyButton).toHaveCSS('color', 'color(srgb 0.352941 0.156863 0.0392157)');
      }
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
    }
  });

  test('the AsyncAPI tables keep the page colors by default', async ({ page }) => {
    await goto(page, '/asyncapi/rides/topics/ride-requests');
    const cards = section(page, '/asyncapi/rides/topics/ride-requests').locator('.panel-api-docs');
    for (const title of ['Topic configuration', 'Message configuration']) {
      const body = cards
        .filter({ hasText: title })
        .locator('[data-component-name="Panel/PanelBody"]')
        .first();
      await expect(body).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    }
  });

  test('the tags in right panel cards are readable on dark cards', async ({ page }) => {
    await goto(page, '/theme-samples-dark-asyncapi/rides/topics/ride-requests');
    const binding = section(page, '/theme-samples-dark-asyncapi/rides/topics/ride-requests')
      .locator('.panel-api-docs')
      .filter({ hasText: 'Partitions' });
    await expect(binding.getByTestId('Tag/Tag')).toHaveCount(3);
    expect(await unreadableText(binding)).toEqual([]);

    await goto(page, '/theme-samples-dark-mcp');
    const mcp = page.locator('.panel-api-docs').filter({ hasText: 'Protocol version' });
    await expect(mcp.getByText('prompts')).toBeVisible();
    expect(await unreadableText(mcp)).toEqual([]);
  });

  test('the content of all right panel cards is readable on dark cards', async ({ page }) => {
    await goto(page, '/theme-samples-dark');
    const infoCards = page.locator('.panel-api-docs');
    await expect(infoCards.getByTestId('Panel/PanelHeader')).toContainText([
      'Download',
      'Overview',
      'Servers',
    ]);
    expect(await unreadableText(infoCards)).toEqual([]);
    await expect(infoCards.getByTestId('Buttons/CopyButton').first()).toHaveCSS(
      'color',
      'rgb(255, 255, 255)',
    );

    await goto(page, '/theme-samples-dark/menu/addmenuitem');
    const operation = section(page, '/theme-samples-dark/menu/addmenuitem');
    const request = operation.locator('.panel-request-samples');
    await expect(request.locator('pre').first()).toHaveCSS('color', 'rgb(207, 216, 221)');
    await expect(request.getByTestId('Buttons/CopyButton').last()).toHaveCSS(
      'color',
      'rgb(255, 255, 255)',
    );

    const triggers = request.locator('[data-component-name="Panel/PanelHeader"] [aria-haspopup]');
    await expect(triggers).toHaveCount(2);
    for (const trigger of await triggers.all()) {
      await trigger.click();
      const menu = page.getByTestId('Dropdown/DropdownMenu').filter({ visible: true });
      await expect(menu).toHaveCSS('background-color', 'rgb(38, 50, 56)');
      expect(await unreadableText(request)).toEqual([]);
      expect(await unreadableText(menu)).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
    }

    await goto(page, '/theme-samples-dark/menu/getmenuitembyid');
    const response = section(page, '/theme-samples-dark/menu/getmenuitembyid').locator(
      '.panel-response-samples',
    );
    await expect(response.getByText('"name"').first()).toHaveCSS('color', 'rgb(144, 194, 252)');
    expect(await unreadableText(response)).toEqual([]);
  });
});
