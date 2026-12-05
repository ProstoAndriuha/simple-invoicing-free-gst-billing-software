import type { Page } from '@playwright/test';
import { test, expect, clickNavLink, selectComboboxOption } from './fixtures';

test.beforeEach(async ({ authedPage: page }) => {
  // The login fixture reaches / before company initialization necessarily
  // finishes. API seed requests need the same company as the rendered app.
  await expect.poll(() => page.evaluate(() => localStorage.getItem('active_company_id'))).toMatch(/^\d+$/);
});

async function sidebar(page: Page, path = '/invoices') {
  if (page.viewportSize()!.width < 768) await page.locator('.sidebar-toggle').click();
  await clickNavLink(page, path);
}

async function demoInvoices(page: Page) {
  return page.evaluate(async () => {
    const headers = {
      Authorization: `Bearer ${localStorage.getItem('token')}`,
      'X-Company-Id': localStorage.getItem('active_company_id') || '',
    };
    const load = async (type: string) => {
      const response = await fetch(`/api/invoices/?voucher_type=${type}&page_size=1`, { headers });
      if (!response.ok) throw new Error(`Demo invoice: ${response.status} ${await response.text()}`);
      const invoice = (await response.json()).items[0];
      if (!invoice) throw new Error('Run the documented demo seed before this spec');
      return invoice;
    };
    return { sales: await load('sales'), purchase: await load('purchase') };
  });
}

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test(`first-bill choices remain separate from quotation entry at ${viewport.width}`, async ({ authedPage: page }) => {
    await page.setViewportSize(viewport);
    // Control only the first-invoice lookup; catalogue/customer data and all
    // other requests still use the demo backend. No company records are changed.
    await page.route('**/api/invoices/**', async (route) => {
      if (new URL(route.request().url()).searchParams.get('show_cancelled') === 'true') {
        await route.fulfill({ json: { items: [], total: 0 } });
      } else await route.continue();
    });
    await page.goto('/invoices');
    await page.waitForLoadState('networkidle');
    await page.getByTestId('invoice-bill-type-row').getByRole('button', { name: 'Change', exact: true }).click();
    const selector = page.getByLabel('Bill type', { exact: true });
    await expect(selector.locator('option')).toHaveCount(4);
    await expect(selector.locator('option')).toHaveText(['Sales invoice', 'Purchase', 'Quotation', 'Proforma invoice']);
    await expect(page.locator('#invoice-voucher-type-hint')).toHaveText('Purchase: a bill you got from a supplier. Quotation and proforma: offers, not bills.');
    await selector.selectOption('quotation');
    await expect(page.getByRole('heading', { name: 'Quotation composer', exact: true })).toBeVisible();
    await expect(selector).toBeEnabled();
    await page.unroute('**/api/invoices/**');
    await page.goto('/invoices');
    await page.waitForLoadState('networkidle');
    await page.getByTestId('invoice-bill-type-row').getByRole('button', { name: 'Change', exact: true }).click();
    await expect(selector.locator('option')).toHaveCount(6);
  });

  test(`quotation navigation restores invoice types at ${viewport.width}`, async ({ authedPage: page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize(viewport);
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => localStorage.setItem('theme', value), theme);
      for (const type of ['quotation', 'proforma']) {
        await page.goto(`/invoices?new=${type}`);
        await page.waitForLoadState('networkidle');
        await expect(page).toHaveURL(/\/invoices$/);
        const selector = page.locator('#invoice-voucher-type');
        await expect(page.getByLabel('Document type')).toBeVisible();
        await expect(selector.locator('option')).toHaveCount(2);
        await expect(selector).toHaveValue(type);
        await expect(page.getByRole('heading', { name: type === 'quotation' ? 'Quotation composer' : 'Proforma composer', exact: true })).toBeVisible();
        await expect(page.locator('.status-chip', { hasText: /invoices? listed/ })).toHaveCount(0);
        await page.screenshot({ path: test.info().outputPath(`quotation-${type}-${viewport.width}-${theme}.png`) });
        if (viewport.width < 768) await page.locator('.sidebar-toggle').click();
        await clickNavLink(page, '/invoices');
        await expect(page.getByLabel('Bill type')).toBeVisible();
        await expect(selector.locator('option')).toHaveCount(6);
        await expect(selector).toHaveValue('sales');
        await expect(page.getByRole('heading', { name: 'Invoice composer', exact: true })).toBeVisible();
        if (viewport.width < 768) {
          await expect(page.locator('.sidebar')).not.toHaveClass(/sidebar--open/);
          await expect(page.locator('.sidebar')).not.toBeInViewport();
        }
        await page.screenshot({ path: test.info().outputPath(`quotation-sidebar-${type}-${viewport.width}-${theme}.png`) });
      }
    }
  });

  test(`saved quotation and purchase navigation retain their types at ${viewport.width}`, async ({ authedPage: page }) => {
    await page.setViewportSize(viewport);
    const documents = await page.evaluate(async () => {
      const headers = {
        Authorization: `Bearer ${localStorage.getItem('token')}`,
        'Content-Type': 'application/json',
        'X-Company-Id': localStorage.getItem('active_company_id') || '',
      };
      const purchasesResponse = await fetch('/api/invoices/?voucher_type=purchase&page_size=1', { headers });
      if (!purchasesResponse.ok) throw new Error(`Purchase seed lookup: ${purchasesResponse.status}`);
      const purchase = (await purchasesResponse.json()).items[0];
      if (!purchase) throw new Error('Run the documented demo seed before this spec');
      const response = await fetch('/api/quotations/', {
        method: 'POST', headers,
        body: JSON.stringify({
          document_type: 'quotation', ledger_id: purchase.ledger_id,
          items: [{ product_id: purchase.items[0].product_id, quantity: 1, unit_price: 100 }],
        }),
      });
      if (!response.ok) throw new Error(`Quotation seed: ${response.status} ${await response.text()}`);
      return { quotationId: (await response.json()).id, purchaseId: purchase.id };
    });
    const sidebar = async () => {
      if (viewport.width < 768) await page.locator('.sidebar-toggle').click();
      await clickNavLink(page, '/invoices');
    };
    const selector = page.locator('#invoice-voucher-type');
    await page.goto(`/invoices?edit_quotation=${documents.quotationId}`);
    await expect(selector).toHaveValue('quotation');
    await sidebar();
    await expect(page.getByLabel('Document type')).toBeVisible();
    await expect(selector.locator('option')).toHaveCount(2);
    await expect(selector).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Update quotation', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create invoice', exact: true })).toHaveCount(0);

    await page.goto(`/invoices?edit=${documents.purchaseId}`);
    await expect(selector).toHaveValue('purchase');
    await page.waitForLoadState('networkidle');
    const supplier = await page.locator('#invoice-ledger').inputValue();
    const item = await page.locator('[id^="invoice-product-"]').first().inputValue();
    const originalQuantity = await page.locator('[id^="invoice-quantity-"]').first().inputValue();
    await sidebar();
    await expect(selector).toHaveValue('purchase');
    await expect(selector).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Update invoice', exact: true })).toBeVisible();
    await expect(page.locator('#invoice-ledger')).toHaveValue(supplier);
    await expect(page.locator('[id^="invoice-product-"]').first()).toHaveValue(item);
    await expect(page.locator('[id^="invoice-quantity-"]').first()).toHaveValue(originalQuantity);

    await page.goto(`/invoices?duplicate=${documents.purchaseId}`);
    // StrictMode starts two duplicate loads in development. URL cleanup and
    // the first rendered quantity only prove one finished; drain both before
    // editing so the later response cannot overwrite the user's input.
    await page.waitForLoadState('networkidle');
    await expect(page).toHaveURL(/\/invoices$/);
    await expect(selector).toHaveValue('purchase');
    const quantity = page.locator('[id^="invoice-quantity-"]').first();
    await quantity.fill('7');
    await sidebar();
    await expect(selector).toHaveValue('purchase');
    await expect(selector).toBeEnabled();
    await expect(quantity).toHaveValue('7');
    await expect(page.locator('#invoice-ledger')).toHaveValue(supplier);
    await expect(page.locator('[id^="invoice-product-"]').first()).toHaveValue(item);
  });

  test(`saved proforma edit and cancel preserve document modes at ${viewport.width}`, async ({ authedPage: page }) => {
    await page.setViewportSize(viewport);
    const { purchase } = await demoInvoices(page);
    const id = await page.evaluate(async (invoice) => {
      const response = await fetch('/api/quotations/', {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}`, 'Content-Type': 'application/json',
          'X-Company-Id': localStorage.getItem('active_company_id') || '' },
        body: JSON.stringify({ document_type: 'proforma', ledger_id: invoice.ledger_id,
          items: [{ product_id: invoice.items[0].product_id, quantity: 2, unit_price: 100 }] }),
      });
      if (!response.ok) throw new Error(await response.text());
      return (await response.json()).id;
    }, purchase);
    await page.goto(`/invoices?edit_quotation=${id}`);
    const selector = page.getByLabel('Document type', { exact: true });
    await expect(selector).toHaveValue('proforma');
    await expect(selector).toBeDisabled();
    await expect(selector.locator('option')).toHaveCount(2);
    await expect(page.getByRole('heading', { name: 'Proforma composer', exact: true })).toBeVisible();
    await sidebar(page);
    await expect(page.getByRole('button', { name: 'Update proforma invoice', exact: true })).toBeVisible();
    await expect(selector).toHaveValue('proforma');
    await page.getByRole('button', { name: 'Cancel edit', exact: true }).click();
    await expect(page).toHaveURL(/\/invoices$/);
    await expect(page.locator('#invoice-voucher-type')).toHaveValue('sales');
    await expect(page.getByLabel('Bill type', { exact: true }).locator('option')).toHaveCount(6);
    await expect(page.getByRole('button', { name: 'Create invoice', exact: true })).toBeVisible();
  });

  test(`sales edit survives quotation history jump at ${viewport.width}`, async ({ authedPage: page }) => {
    await page.setViewportSize(viewport);
    const { sales } = await demoInvoices(page);
    await page.goto(`/invoices?edit=${sales.id}`);
    await expect(page.getByRole('button', { name: 'Update invoice', exact: true })).toBeVisible();
    await sidebar(page, '/quotations');
    await page.getByRole('link', { name: 'New quotation', exact: true }).click();
    await expect(page.getByLabel('Document type', { exact: true })).toHaveValue('quotation');
    await expect(page).toHaveURL(/\/invoices$/);
    await page.evaluate(() => window.history.go(-2));
    await expect(page).toHaveURL(new RegExp(`edit=${sales.id}`));
    await expect(page.getByLabel('Bill type', { exact: true })).toHaveValue('sales');
    await expect(page.locator('#invoice-voucher-type')).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Update invoice', exact: true })).toBeVisible();
    await page.goForward();
    await expect(page.getByRole('heading', { name: 'Quotations', exact: true })).toBeVisible();
    await page.goForward();
    await expect(page).toHaveURL(/\/invoices$/);
  });

  for (const mode of ['sales edit', 'purchase edit', 'purchase duplicate'] as const) {
    test(`quotation POP initializes ${mode} at ${viewport.width}`, async ({ authedPage: page }) => {
      await page.setViewportSize(viewport);
      const documents = await demoInvoices(page);
      const invoice = mode === 'sales edit' ? documents.sales : documents.purchase;
      const action = mode.endsWith('duplicate') ? 'duplicate' : 'edit';
      await page.goto('/invoices?new=quotation');
      await expect(page).toHaveURL(/\/invoices$/);
      await expect(page.getByLabel('Document type', { exact: true })).toHaveValue('quotation');
      // Build adjacent history entries without unmounting the composer. A real
      // Back/POP must reinitialize saved-document context even if quote state
      // survived; the sidebar path above can remount and hide that stale flag.
      await page.evaluate((url) => {
        const state = window.history.state;
        window.history.replaceState({ ...state, key: 'saved-document' }, '', url);
        window.history.pushState({ ...state, idx: state.idx + 1, key: 'quotation-draft' }, '', '/invoices');
      }, `/invoices?${action}=${invoice.id}`);
      await page.goBack();
      await page.waitForLoadState('networkidle');
      const selector = page.getByLabel('Bill type', { exact: true });
      await expect(selector).toHaveValue(invoice.voucher_type);
      await expect(selector.locator('option')).toHaveCount(action === 'edit' ? 4 : 6);
      if (action === 'edit') await expect(selector).toBeDisabled();
      else await expect(selector).toBeEnabled();
      await expect(page.getByRole('heading', { name: 'Invoice composer', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: action === 'edit' ? 'Update invoice' : 'Create invoice', exact: true })).toBeVisible();
      await expect(page.locator('[id^="invoice-quantity-"]').first()).toHaveValue(String(invoice.items[0].quantity));
      await expect(page.locator('#invoice-ledger')).not.toHaveValue('');
    });
  }

  test(`quotation draft data survives switching and genuine navigation at ${viewport.width}`, async ({ authedPage: page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize(viewport);
    const { purchase } = await demoInvoices(page);
    const saves: string[] = [];
    page.on('request', (request) => {
      if (['POST', 'PUT'].includes(request.method()) && /\/api\/(invoices|quotations)\//.test(request.url())) saves.push(request.url());
    });
    for (const navigation of ['sidebar', 'shortcut'] as const) {
      await page.goto('/invoices?new=quotation');
      await page.waitForLoadState('networkidle');
      await selectComboboxOption(page, 'invoice-ledger', purchase.ledger_name || purchase.ledger.name);
      await selectComboboxOption(page, 'invoice-product-1', purchase.items[0].product_name);
      await page.locator('#invoice-quantity-1').fill('7');
      await page.locator('#invoice-price-1').fill('123');
      const customer = await page.locator('#invoice-ledger').inputValue();
      const item = await page.locator('#invoice-product-1').inputValue();
      const validity = await page.getByLabel('Valid until', { exact: true }).inputValue();
      const selector = page.locator('#invoice-voucher-type');
      await selector.selectOption('proforma');
      await expect(page.getByRole('heading', { name: 'Proforma composer', exact: true })).toBeVisible();
      await expect(page.getByLabel('Valid until', { exact: true })).toHaveValue(validity);
      await expect(page.locator('.status-chip', { hasText: /invoices? listed/ })).toHaveCount(0);
      if (navigation === 'sidebar') await sidebar(page);
      else await page.keyboard.press('Alt+i');
      await expect(selector).toHaveValue('sales');
      await expect(page.getByLabel('Bill type', { exact: true }).locator('option')).toHaveCount(6);
      await expect(page.locator('#invoice-ledger')).toHaveValue(customer);
      await expect(page.locator('#invoice-product-1')).toHaveValue(item);
      await expect(page.locator('#invoice-quantity-1')).toHaveValue('7');
      await expect(page.locator('#invoice-price-1')).toHaveValue('123');
      await expect(page.getByRole('button', { name: 'Create invoice', exact: true })).toBeVisible();
      await expect(page.locator('.status-chip', { hasText: /invoices? listed/ })).toHaveCount(1);
      await selector.selectOption('purchase');
      await sidebar(page);
      await expect(selector).toHaveValue('purchase');
      await expect(page.locator('#invoice-quantity-1')).toHaveValue('7');
    }
    expect(saves).toEqual([]);
  });

}
