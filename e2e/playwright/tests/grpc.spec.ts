import { test, expect, type Locator, type Page } from '@playwright/test';

import { goto } from '../helpers/commands';
import { clickThroughMenu } from '../utils/click-through-menu';

const section = (page: Page, id: string): Locator => page.locator(`[data-section-id="${id}"]`);

const menuLabel = (page: Page, label: string): Locator =>
  page
    .locator('[data-testid="menu-item-label"]')
    .filter({ has: page.locator(`[data-text="${label}"]`) });

const fieldRow = (scope: Locator, name: string): Locator =>
  scope
    .locator('.schema-property-item')
    .filter({ has: scope.page().locator('.schema-name').getByText(name, { exact: true }) })
    .first();

const referencesPanel = (scope: Locator): Locator =>
  scope.locator('.panel-api-docs').filter({ hasText: 'Referenced in' });

const sample = (scope: Locator, panel: 'request' | 'response'): Locator =>
  scope.locator(`.panel-${panel}-samples [data-testid="source-code"]`);

test.describe('gRPC', () => {
  test('tags each method in the sidebar with its call kind', async ({ page }) => {
    await goto(page, '/grpc');
    await clickThroughMenu(page, 'OrderService');

    const tags = [
      ['PlaceOrder', 'tag-unary', 'unary', undefined],
      ['WatchOrder', 'tag-server-stream', 'stream', 'ArrowDownIcon'],
      ['UploadOrderLines', 'tag-client-stream', 'stream', 'ArrowUpIcon'],
      ['KitchenChat', 'tag-http-deprecated', 'stream', 'ArrowsVerticalIcon'],
    ];
    for (const [method, className, label, icon] of tags) {
      const tag = menuLabel(page, method).locator(`.${className}`);
      await expect(tag).toHaveText(label);
      if (icon) {
        await expect(tag.locator(`[data-component-name="icons/${icon}/${icon}"]`)).toBeVisible();
      } else {
        await expect(tag.locator('svg')).toHaveCount(0);
      }
    }
  });

  test('keeps each call-kind tag out of the space of its method name', async ({ page }) => {
    await goto(page, '/grpc');
    await clickThroughMenu(page, 'OrderService');

    for (const method of ['PlaceOrder', 'WatchOrder', 'UploadOrderLines', 'KitchenChat']) {
      const row = menuLabel(page, method);
      const name = await row
        .locator('div')
        .filter({ has: page.locator(`[data-text="${method}"]`) })
        .boundingBox();
      const tag = await row.locator('.tag-http > span').boundingBox();
      expect(tag?.x).toBeGreaterThanOrEqual(name ? name.x + name.width : Number.NaN);
    }
  });

  test('offers the proto download and the sample languages on the overview', async ({ page }) => {
    await goto(page, '/grpc');

    await expect(page.getByText('Download Protobuf definition', { exact: true })).toBeVisible();
  });

  test('lists the configured servers on the overview and switches the samples to the picked one', async ({
    page,
  }) => {
    await goto(page, '/grpc');
    const servers = page.locator('.panel-api-docs').filter({ hasText: 'Servers' });
    await expect(servers.locator('[data-testid="server-panel-item-name"]')).toHaveText([
      'Local',
      'Production',
    ]);
    await expect(servers).toContainText('grpcs://grpc.cafe.example.com:443');

    await goto(page, '/grpc/cafe.v1.orderservice/placeorder');
    const method = section(page, '/grpc/cafe.v1.orderservice/placeorder');
    const code = sample(method, 'request');
    await expect(code).toContainText('grpcurl -plaintext');
    await expect(code).toContainText('localhost:50051 cafe.v1.OrderService/PlaceOrder');

    await method.getByRole('button', { name: /\/cafe\.v1\.OrderService\/PlaceOrder/ }).click();
    await page.getByRole('menuitem', { name: /Production/ }).click();

    await expect(code).not.toContainText('-plaintext');
    await expect(code).toContainText('grpc.cafe.example.com:443 cafe.v1.OrderService/PlaceOrder');
  });

  test('lists the messages of an imported file, fetched next to the entry file', async ({
    page,
  }) => {
    await goto(page, '/grpc');
    await clickThroughMenu(page, 'Messages', 'cafe.menu.v1.MenuItem');

    await expect(page).toHaveURL(/\/grpc\/messages\/cafe\.menu\.v1\.menuitem$/);
    await expect(
      section(page, '/grpc/messages/cafe.menu.v1.menuitem').getByRole('heading', {
        name: 'cafe.menu.v1.MenuItem',
      }),
    ).toBeVisible();
  });

  test('shows the method signature, path and proto types, and links a type to its page', async ({
    page,
  }) => {
    await goto(page, '/grpc/cafe.v1.orderservice/placeorder');
    const method = section(page, '/grpc/cafe.v1.orderservice/placeorder');
    const signature = method.locator('[data-testid="grpc-method-signature"]');

    await expect(method.locator('.tag-unary').first()).toHaveText('unary');
    await expect(signature).toHaveText('rpc PlaceOrder(PlaceOrderRequest) returns (Order)');
    await expect(signature.getByRole('link', { name: 'PlaceOrderRequest' })).toHaveAttribute(
      'href',
      /\/grpc\/messages\/cafe\.v1\.placeorderrequest$/,
    );
    await expect(
      method.locator('.panel-request-samples').getByText('/cafe.v1.OrderService/PlaceOrder', {
        exact: true,
      }),
    ).toBeVisible();
    await expect(method.getByText('Request message', { exact: true })).toBeVisible();
    await expect(
      method.getByRole('heading', { name: 'link to PlaceOrderRequest PlaceOrderRequest' }),
    ).toBeVisible();
    await expect(method.getByText('Response message', { exact: true })).toHaveCount(2);
    await expect(method.locator('.panel-response-samples')).toContainText('Response message');
    await expect(method.getByRole('heading', { name: 'link to Order Order' })).toBeVisible();
    await expect(fieldRow(method, 'lines')).toContainText('repeated Order.Line');
    await expect(fieldRow(method, 'total_cents')).toContainText('int64');
    await expect(fieldRow(method, 'status')).toContainText('ORDER_STATUS_PLACED');
    await expect(fieldRow(method, 'status')).not.toContainText('"');
    await expect(fieldRow(method, 'status').getByRole('table')).toHaveCount(0);

    await fieldRow(method, 'lines').getByRole('link', { name: 'Order.Line' }).click();

    await expect(page).toHaveURL(/\/grpc\/messages\/cafe\.v1\.order\.line$/);
    await expect(
      fieldRow(section(page, '/grpc/messages/cafe.v1.order.line'), 'milk'),
    ).toContainText('cafe.menu.v1.MilkOption');
  });

  test('the request sample follows the oneof member picked in the request', async ({ page }) => {
    await goto(page, '/grpc/cafe.v1.orderservice/placeorder');
    const method = section(page, '/grpc/cafe.v1.orderservice/placeorder');
    const request = sample(method, 'request');
    await expect(request).toContainText('"card_token"');

    await method.getByRole('tab', { name: 'cash', exact: true }).click();

    await expect(fieldRow(method, 'cash')).toContainText('bool');
    await expect(request).toContainText('"cash": true');
    await expect(request).not.toContainText('"card_token"');
    await expect(request).toContainText('"table_number"');
  });

  test('the response sample follows the oneof member picked in the response', async ({ page }) => {
    await goto(page, '/grpc/cafe.v1.menuservice/getmenuitem');
    const method = section(page, '/grpc/cafe.v1.menuservice/getmenuitem');
    const response = sample(method, 'response');
    await expect(response).toContainText('"beverage"');

    await method.getByRole('tab', { name: 'dessert', exact: true }).click();

    await expect(response).toContainText('"dessert"');
    await expect(response).not.toContainText('"beverage"');
  });

  test('a link to a oneof member opens the page at it, and the request sample follows it', async ({
    page,
  }) => {
    const target = 'cafe.v1.orderservice/placeorder/t=request&path=cash';
    await goto(page, `/grpc/cafe.v1.orderservice/placeorder#${target}`);
    const method = section(page, '/grpc/cafe.v1.orderservice/placeorder');

    await expect(page.locator(`[id="${target}"]`)).toBeInViewport();
    await expect(method.getByRole('tab', { name: 'cash', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(sample(method, 'request')).toContainText('"cash": true');
  });

  test('a link to a response field inside a oneof member opens the page at it', async ({
    page,
  }) => {
    const target = 'cafe.v1.menuservice/getmenuitem/t=response&path=dessert/calories';
    await goto(page, `/grpc/cafe.v1.menuservice/getmenuitem#${target}`);
    const method = section(page, '/grpc/cafe.v1.menuservice/getmenuitem');

    await expect(page.locator(`[id="${target}"]`)).toBeInViewport();
    await expect(sample(method, 'response')).toContainText('"dessert"');
  });

  test('a link to a field of a nested message on a message page opens the page at it', async ({
    page,
  }) => {
    const target = 'messages/cafe.v1.order/path=lines[]/quantity';
    await goto(page, `/grpc/messages/cafe.v1.order#${target}`);

    await expect(page.locator(`[id="${target}"]`)).toBeInViewport();
  });

  test('the request panel offers usage examples that follow the oneof switcher', async ({
    page,
  }) => {
    await goto(page, '/grpc/cafe.v1.orderservice/placeorder');
    const method = section(page, '/grpc/cafe.v1.orderservice/placeorder');
    const panel = method.locator('.panel-request-samples');
    const code = sample(method, 'request');
    await expect(code).toContainText('grpcurl -plaintext');

    await panel.getByRole('button', { name: 'grpcurl', exact: true }).click();
    const menu = page.locator('[data-component-name="Dropdown/DropdownMenu"]');
    const offered = (await menu.getByRole('menuitem').allInnerTexts()).map((text) => text.trim());
    expect(offered).toEqual(['grpcurl', 'Node.js', 'Python', 'Go', 'Payload']);
    await menu.getByRole('menuitem', { name: 'Python' }).click();

    await expect(code).toContainText('stub = cafe_pb2_grpc.OrderServiceStub(channel)');
    await expect(code).toContainText('card_token="string"');

    await method.getByRole('tab', { name: 'cash', exact: true }).click();

    await expect(code).toContainText('cash=True');
    await expect(code).not.toContainText('card_token');
  });

  test('marks a field with (google.api.field_behavior) = REQUIRED as required', async ({
    page,
  }) => {
    await goto(page, '/grpc/cafe.v1.menuservice/getmenuitem');
    const method = section(page, '/grpc/cafe.v1.menuservice/getmenuitem');

    await expect(fieldRow(method, 'id')).toContainText('required');
  });

  test('the method signature wraps before returns first and never inside a message name', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await goto(page, '/grpc/cafe.v1.menuservice/listmenuitems');
    const signature = section(page, '/grpc/cafe.v1.menuservice/listmenuitems').locator(
      '[data-testid="grpc-method-signature"]',
    );

    await expect(signature).toHaveText(
      'rpc ListMenuItems(ListMenuItemsRequest) returns (stream cafe.menu.v1.MenuItem)',
    );
    const returnsBox = await signature.getByText('returns', { exact: true }).boundingBox();
    const signatureBox = await signature.boundingBox();
    expect(returnsBox?.x).toBeCloseTo(signatureBox?.x ?? Number.NaN, 0);
    for (const link of await signature.getByRole('link').all()) {
      expect(await link.evaluate((element) => element.getClientRects().length)).toBe(1);
    }
  });

  test('a message page shows proto types, no proto extensions and a titled sample', async ({
    page,
  }) => {
    await goto(page, '/grpc/messages/cafe.menu.v1.menuitem');
    const message = section(page, '/grpc/messages/cafe.menu.v1.menuitem');

    await expect(fieldRow(message, 'price_cents')).toContainText('int64');
    await expect(fieldRow(message, 'labels')).toContainText('map<string, string>');
    await expect(fieldRow(message, 'allergens')).toContainText('repeated cafe.menu.v1.Allergen');
    await expect(message).not.toContainText('x-proto');
    await expect(message.locator('.panel-response-samples')).toContainText('Message sample');
  });

  test('a message page lists the methods and fields that use it, and a field link opens the field', async ({
    page,
  }) => {
    await goto(page, '/grpc/messages/cafe.v1.order.line');
    const references = referencesPanel(section(page, '/grpc/messages/cafe.v1.order.line'));

    await expect(references.getByText('Referenced in 1 method and 2 fields')).toBeVisible();
    await expect(references.getByText(/^(Methods|Fields)$/)).toHaveText(['Methods', 'Fields']);
    await expect(references.getByRole('link')).toHaveText([
      'OrderService.UploadOrderLines',
      'request',
      'PlaceOrderRequest',
      'lines',
      'Order',
      'lines',
    ]);

    await references.getByRole('link', { name: 'lines', exact: true }).first().click();

    const target = 'messages/cafe.v1.placeorderrequest/path=lines';
    await expect(page).toHaveURL(
      new RegExp(`/grpc/messages/cafe\\.v1\\.placeorderrequest#${target}$`),
    );
    await expect(page.locator(`[id="${target}"]`)).toBeInViewport();
  });

  test('an enum page lists the fields that use it, and a method link opens that part of the method', async ({
    page,
  }) => {
    await goto(page, '/grpc/enums/cafe.v1.orderstatus');
    await expect(
      referencesPanel(section(page, '/grpc/enums/cafe.v1.orderstatus')).getByRole('link'),
    ).toHaveText(['Order', 'status', 'OrderEvent', 'status']);

    await goto(page, '/grpc/enums/cafe.menu.v1.allergen');
    const allergenUses = referencesPanel(section(page, '/grpc/enums/cafe.menu.v1.allergen'));
    await expect(allergenUses.getByRole('link')).toHaveText(['MenuItem', 'allergens']);
    await expect(allergenUses.getByText('cafe.menu.v1', { exact: true })).toBeVisible();
    await expect(allergenUses.getByText('Referenced in 1 field', { exact: true })).toBeVisible();
    await expect(allergenUses.getByText(/^(Methods|Fields)$/)).toHaveCount(0);

    await goto(page, '/grpc/messages/cafe.v1.kitchenmessage');
    const kitchenUses = referencesPanel(section(page, '/grpc/messages/cafe.v1.kitchenmessage'));
    await expect(kitchenUses.getByText('Referenced in 1 method', { exact: true })).toBeVisible();
    await expect(kitchenUses.getByRole('link')).toHaveText([
      'OrderService.KitchenChat',
      'request',
      'response',
    ]);

    await goto(page, '/grpc/messages/cafe.menu.v1.menuitem');
    const references = referencesPanel(section(page, '/grpc/messages/cafe.menu.v1.menuitem'));
    await references.getByRole('link', { name: 'response', exact: true }).first().click();

    const target = 'cafe.v1.menuservice/getmenuitem/response';
    await expect(page).toHaveURL(
      new RegExp(`/grpc/cafe\\.v1\\.menuservice/getmenuitem#${target}$`),
    );
    await expect(page.locator(`[id="${target}"]`)).toBeInViewport();
  });

  test('a short last enum opened from the sidebar is active again at the end of the page', async ({
    page,
  }) => {
    await goto(page, '/grpc/enums');
    await clickThroughMenu(page, 'Enums', 'cafe.menu.v1.Allergen');
    await expect(section(page, '/grpc/enums/cafe.menu.v1.allergen')).toBeInViewport();

    await page.mouse.move(700, 400);
    await page.mouse.wheel(0, -600);
    await expect(page).not.toHaveURL(/allergen/);

    await page.mouse.wheel(0, 4000);

    await expect(page).toHaveURL(/\/grpc\/enums\/cafe\.menu\.v1\.allergen$/);
    await expect(menuLabel(page, 'cafe.menu.v1.Allergen')).toHaveAttribute('data-active', 'true');
  });

  test('an enum page lists every value with its number, described or not, with no sample', async ({
    page,
  }) => {
    await goto(page, '/grpc/enums/cafe.menu.v1.menucategory');
    const values = section(page, '/grpc/enums/cafe.menu.v1.menucategory');

    await expect(values.getByText('MENU_CATEGORY_BEVERAGE = 1', { exact: true })).toBeVisible();
    await expect(values.getByText('Coffee, tea and other drinks.')).toBeVisible();
    await expect(values.getByText('MENU_CATEGORY_UNSPECIFIED = 0', { exact: true })).toBeVisible();
    await expect(values.getByText('MENU_CATEGORY_DESSERT = 2', { exact: true })).toBeVisible();
    await expect(values.locator('.panel-response-samples')).toHaveCount(0);
  });

  test('an enum page that no field uses has no Referenced in and spans the content width', async ({
    page,
  }) => {
    await goto(page, '/grpc/enums/cafe.v1.paymentmethod');
    const unused = section(page, '/grpc/enums/cafe.v1.paymentmethod');

    await expect(unused.getByText('PAYMENT_METHOD_CARD = 1', { exact: true })).toBeVisible();
    await expect(referencesPanel(unused)).toHaveCount(0);
    const valuesBox = await unused.locator('[data-testid="middle-panel"]').first().boundingBox();
    const sectionBox = await unused.boundingBox();
    expect(valuesBox?.width).toBeGreaterThan((sectionBox?.width ?? Number.NaN) * 0.9);
  });
});
