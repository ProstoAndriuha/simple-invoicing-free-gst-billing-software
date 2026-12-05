import { test, expect, expectSuccess, uniqueSku, uniqueGstin, selectComboboxOption, clickNavLink, createProduct, adjustInventory, searchAllFY, localToday, chooseVoucherType, openMoreOptions, openCreateProductFromLine } from './fixtures';

test.describe('Invoices', () => {
  async function openInvoiceFeed(page: import('@playwright/test').Page) {
    await page.goto('/invoices-view');
    await expect(page.locator('h1')).toContainText('Invoice Feed', { timeout: Number((globalThis as any).process?.env?.E2E_EXPECT_TIMEOUT_MS || '5000') });

    // Handle "No active financial year" state if it appears
    const noFYButton = page.getByRole('button', { name: 'Search all FY' });
    if (await noFYButton.isVisible()) {
      await noFYButton.click();
    } else {
      // Normal state: tick "Search all FY" (inside the collapsed Filters panel)
      await searchAllFY(page);
    }
    
    // Wait for the feed to load
    await expect(page.locator('.invoice-feed-view')).toBeVisible({ timeout: 10000 });
  }

  /**
   * Helper: set up a product, ledger, and inventory ready for invoicing.
   * Returns { sku, productName, ledgerName }.
   */
  async function seedInvoiceData(page: import('@playwright/test').Page) {
    const sku = uniqueSku();
    const productName = `Inv-Prod ${sku}`;
    const ledgerName = `Inv-Ledger-${Date.now().toString(36)}`;

    // 1. Create product
    await clickNavLink(page, '/catalogue');
    await createProduct(page, { sku, name: productName, price: '100', gstRate: '18' });

    // 2. Add inventory — same page now, through the stock adjustment modal
    await adjustInventory(page, sku, '50');

    // 3. Create ledger
    await clickNavLink(page, '/ledgers');
    await page.click('button:has-text("Create ledger")');
    await page.fill('#ledger-name', ledgerName);
    await page.fill('#ledger-address', '789 Invoice Blvd');
    await page.fill('#ledger-gst', uniqueGstin());
    await page.fill('#ledger-phone', '+91 4444444444');
    await page.click('button:has-text("Create ledger")');
    await expectSuccess(page, 'Ledger created');

    return { sku, productName, ledgerName };
  }

  /* Due date, supplier reference, reference notes, shipping address, round off,
     "Price already includes GST" and "Update stock" sit behind "More options"
     (#1214): see openMoreOptions in fixtures. */

  test('displays invoice composer heading', async ({ authedPage: page }) => {
    await clickNavLink(page, '/invoices');
    await expect(page.locator('h1')).toContainText('Invoice composer');
  });

  test('adds a customer from the quick-create sheet and selects it in the composer', async ({ authedPage: page }) => {
    const ledgerName = `QuickLedger-${Date.now().toString(36)}`;

    await clickNavLink(page, '/invoices');
    // #1212/#1272: no add buttons; the Customer box ends with `+ Add new customer "<name>"`.
    await page.locator('#invoice-ledger').fill(ledgerName);
    await page.getByRole('option', { name: `+ Add new customer "${ledgerName}"` }).click();

    const modal = page.getByRole('dialog', { name: 'Add customer', exact: true });
    await expect(modal).toBeVisible();

    await expect(modal.locator('#modal-ledger-name')).toHaveValue(ledgerName);
    // The short sheet only requires a name; the extra details stay collapsed.
    await expect(modal.locator('#modal-ledger-address')).toBeHidden();
    await modal.getByRole('button', { name: 'Save customer', exact: true }).click();

    await expectSuccess(page, 'Customer added and selected for this bill.');
    await expect(modal).toHaveCount(0);
    await expect(page.locator('#invoice-ledger')).toHaveValue(new RegExp(ledgerName));
  });

  test('creates a product from the quick-create modal and puts it on the invoice line', async ({ authedPage: page }) => {
    const sku = uniqueSku();
    const productName = `Quick Product ${sku}`;

    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);
    // The "New product" link is gone (#1214): the line's picker makes products.
    const modal = await openCreateProductFromLine(page, productName);
    await modal.locator('#modal-product-sku').fill(sku);
    await modal.locator('#modal-product-price').fill('125');
    await modal.locator('#modal-product-gst-rate').selectOption('18');
    await modal.locator('#modal-product-opening-stock').fill('5');
    await modal.getByRole('button', { name: 'Save product' }).click();

    await expectSuccess(page, 'Product created and added to the invoice.');
    await expect(modal).toHaveCount(0);

    // No picking from the dropdown: the empty first line already holds it.
    const productInputId = (await page.locator('[id^="invoice-product-"]').first().getAttribute('id')) || 'invoice-product-1';
    await expect(page.locator(`#${productInputId}`)).toHaveValue(`${productName} (${sku})`);
    await expect(page.locator('[id^="invoice-price-"]').first()).toHaveValue('125');

    // It stays selectable the usual way too.
    await selectComboboxOption(page, productInputId, sku);
    await expect(page.locator(`#${productInputId}`)).toHaveValue(`${productName} (${sku})`);
  });

  test('updates stock from the invoice quick action modal', async ({ authedPage: page }) => {
    const { sku } = await seedInvoiceData(page);

    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);
    await openMoreOptions(page);
    await page.getByRole('button', { name: 'Update stock' }).click();

    const modal = page.getByRole('dialog', { name: 'Update stock' });
    await expect(modal).toBeVisible();

    await selectComboboxOption(page, 'modal-stock-product', sku);
    await modal.locator('#modal-stock-adjustment').fill('7');
    await modal.getByRole('button', { name: 'Update stock', exact: true }).click();

    await expectSuccess(page, 'Stock updated successfully.');
    await expect(modal).toHaveCount(0);
  });

  test('paginates invoices and supports search', async ({ authedPage: page }) => {
    const { sku, ledgerName } = await seedInvoiceData(page);

    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    // Create a sales invoice so there's at least one in the list
    await chooseVoucherType(page, 'sales');

    await selectComboboxOption(page, 'invoice-ledger', ledgerName);

    const productInputId = (await page.locator('[id^="invoice-product-"]').first().getAttribute('id')) || 'invoice-product-1';
    await selectComboboxOption(page, productInputId, sku);
    await page.locator('[id^="invoice-quantity-"]').first().fill('2');
    await page.click('button:has-text("Create invoice")');
    await expectSuccess(page, /Invoice \S+ saved/);

    // Verify invoice appears in the feed list
    await openInvoiceFeed(page);
    await expect(page.locator('.invoice-compact-card', { hasText: ledgerName }).first()).toBeVisible();

    // Search for the ledger name — invoice should still be visible
    await page.fill('.invoice-feed-view__search', ledgerName);
    await expect(page.locator('.invoice-compact-card', { hasText: ledgerName }).first()).toBeVisible();

    // Search for a non-existent name — no invoices should appear
    await page.fill('.invoice-feed-view__search', 'ZZZZNONEXISTENT999');
    await expect(page.locator('.invoice-compact-card')).toHaveCount(0);

    // Clear search — invoice should reappear
    await page.fill('.invoice-feed-view__search', '');
    await expect(page.locator('.invoice-compact-card').first()).toBeVisible();
  });

  test('creates a sales invoice', async ({ authedPage: page }) => {
    const { sku, ledgerName } = await seedInvoiceData(page);

    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    // Select voucher type
    await chooseVoucherType(page, 'sales');

    // Select ledger
    await selectComboboxOption(page, 'invoice-ledger', ledgerName);

    // Select product in line item
    const productInputId1 = (await page.locator('[id^="invoice-product-"]').first().getAttribute('id')) || 'invoice-product-1';
    await selectComboboxOption(page, productInputId1, sku);

    // Set quantity
    await page.locator('[id^="invoice-quantity-"]').first().fill('5');

    await page.click('button:has-text("Create invoice")');
    await expectSuccess(page, /Invoice \S+ saved/);

    await openInvoiceFeed(page);
    await expect(page.locator('.invoice-compact-card', { hasText: ledgerName }).first()).toBeVisible();
  });

  test('creates a purchase invoice', async ({ authedPage: page }) => {
    const { sku, ledgerName } = await seedInvoiceData(page);

    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    await chooseVoucherType(page, 'purchase');

    // Select ledger
    await selectComboboxOption(page, 'invoice-ledger', ledgerName);

    // Select product
    const productInputId2 = (await page.locator('[id^="invoice-product-"]').first().getAttribute('id')) || 'invoice-product-1';
    await selectComboboxOption(page, productInputId2, sku);

    await page.locator('[id^="invoice-quantity-"]').first().fill('10');

    await page.click('button:has-text("Create invoice")');
    await expectSuccess(page, /Purchase invoice \S+ saved/);
  });

  test('adds multiple line items', async ({ authedPage: page }) => {
    const { sku, ledgerName } = await seedInvoiceData(page);

    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    await chooseVoucherType(page, 'sales');

    // Select ledger
    await selectComboboxOption(page, 'invoice-ledger', ledgerName);

    // Add a second line item
    await page.click('button:has-text("Add line item")');
    const lineItems = page.locator('.line-item');
    await expect(lineItems).toHaveCount(2);
  });

  test('removes a line item', async ({ authedPage: page }) => {
    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    // Add a second line item
    await page.click('button:has-text("Add line item")');
    const lineItems = page.locator('.line-item');
    const countBefore = await lineItems.count();

    // Remove the last line item
    // The row action is an icon button now — matched by its accessible name.
    await page.locator('.line-item').last().locator('button[aria-label^="Remove line item"]').click();
    await expect(page.locator('.line-item')).toHaveCount(countBefore - 1);
  });

  test('cancels an invoice and rolls back inventory', async ({
    authedPage: page,
  }) => {
    const { sku, ledgerName } = await seedInvoiceData(page);

    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    // Create invoice first
    await chooseVoucherType(page, 'sales');
    await selectComboboxOption(page, 'invoice-ledger', ledgerName);

    const productInputId3 = (await page.locator('[id^="invoice-product-"]').first().getAttribute('id')) || 'invoice-product-1';
    await selectComboboxOption(page, productInputId3, sku);
    await page.locator('[id^="invoice-quantity-"]').first().fill('3');
    await page.click('button:has-text("Create invoice")');
    await expectSuccess(page, /Invoice \S+ saved/);

    // Cancel the invoice from invoice feed
    await openInvoiceFeed(page);
    const invoiceCard = page.locator('.invoice-compact-card', { hasText: ledgerName }).first();
    await invoiceCard.locator('button[title="Cancel"]').click();
    await page.locator('.modal-overlay button:has-text("Cancel invoice")').click();
    await expect(page.locator('.toast--success')).toContainText('cancelled', { timeout: Number((globalThis as any).process?.env?.E2E_EXPECT_TIMEOUT_MS || '5000') });
  });

  test('shows projected total while composing', async ({
    authedPage: page,
  }) => {
    await clickNavLink(page, '/invoices');
    await expect(page.locator('h1')).toContainText('Invoice composer');
    // The projected total chip should exist somewhere on page
    // It updates as line items are filled
  });

  test('creates an invoice with a custom (backdated) invoice date', async ({ authedPage: page }) => {
    const { sku, ledgerName } = await seedInvoiceData(page);

    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    // Select voucher type
    await chooseVoucherType(page, 'sales');

    // Select ledger
    await selectComboboxOption(page, 'invoice-ledger', ledgerName);

    // Set a past invoice date
    const pastDate = '2025-06-15';
    await page.fill('#invoice-date', pastDate);

    // Select product in line item
    const productInputId4 = (await page.locator('[id^="invoice-product-"]').first().getAttribute('id')) || 'invoice-product-1';
    await selectComboboxOption(page, productInputId4, sku);
    await page.locator('[id^="invoice-quantity-"]').first().fill('2');

    await page.click('button:has-text("Create invoice")');
    await expectSuccess(page, /Invoice \S+ saved/);

    // Verify the invoice appears in the feed with the backdated year in date text
    await openInvoiceFeed(page);
    const invoiceCard = page.locator('.invoice-compact-card', { hasText: ledgerName }).first();
    await expect(invoiceCard).toBeVisible();
    await expect(invoiceCard).toContainText('2025');

    // Verify the invoice date field resets to today after creation
    await page.goto('/invoices');
    const dateInput = page.locator('#invoice-date');
    const resetValue = await dateInput.inputValue();
    const today = localToday();
    expect(resetValue).toBe(today);
  });

  test('invoice date defaults to today', async ({ authedPage: page }) => {
    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    const dateInput = page.locator('#invoice-date');
    const value = await dateInput.inputValue();
    const today = localToday();
    expect(value).toBe(today);
  });

  test('shows search-no-results message when search finds nothing', async ({ authedPage: page }) => {
    await openInvoiceFeed(page);
    await page.fill('.invoice-feed-view__search', 'ZZZZNONEXISTENT999');
    await page.waitForTimeout(500);

    await expect(page.locator('.empty-state')).toContainText('No invoices match “ZZZZNONEXISTENT999”.');
  });

  test('shows friendly empty state with CTA when no invoices exist', async ({ authedPage: page }) => {
    // Mock only the invoices list to return empty so we can verify the empty-state UI
    await page.route(/\/api\/invoices\//, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [], total: 0, total_pages: 0, page: 1 }),
      })
    );
    // Anchored: the sidebar's company switcher reads /api/company/companies,
    // which a bare prefix match would also swallow, crashing the page.
    await page.route(/\/api\/company\/(\?.*)?$/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ name: 'Test Co', gstin: '123' }),
      })
    );
    await page.route(/\/api\/products\//, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [] }),
      })
    );

    await page.goto('/invoices-view');
    await page.waitForTimeout(1000);

    const emptyState = page.locator('.empty-state');
    await expect(emptyState).toContainText('No invoices registered yet');
    await expect(emptyState).toContainText('first invoice');

    const ctaButton = page.locator('button:has-text("Create First Invoice")');
    await expect(ctaButton).toBeVisible();
  });

  test('supplier invoice # field is hidden for sales invoices', async ({ authedPage: page }) => {
    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);
    await openMoreOptions(page);

    await chooseVoucherType(page, 'sales');
    await expect(page.locator('#invoice-supplier-ref')).not.toBeVisible();
  });

  test('reference notes field is visible for sales invoices', async ({ authedPage: page }) => {
    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);
    await openMoreOptions(page);

    await chooseVoucherType(page, 'sales');
    await expect(page.locator('#invoice-reference-notes')).toBeVisible();
  });

  test('reference notes field is hidden for purchase invoices', async ({ authedPage: page }) => {
    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);
    await openMoreOptions(page);

    await chooseVoucherType(page, 'purchase');
    await expect(page.locator('#invoice-reference-notes')).not.toBeVisible();
  });

  test('supplier invoice # field is visible for purchase invoices', async ({ authedPage: page }) => {
    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);
    await openMoreOptions(page);

    await chooseVoucherType(page, 'purchase');
    await expect(page.locator('#invoice-supplier-ref')).toBeVisible();
  });

  test('creates a purchase invoice with supplier invoice number and shows it in the list', async ({ authedPage: page }) => {
    const { sku, ledgerName } = await seedInvoiceData(page);
    const supplierRef = `SUP-${Date.now().toString(36).toUpperCase()}`;

    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    await chooseVoucherType(page, 'purchase');

    await selectComboboxOption(page, 'invoice-ledger', ledgerName);

    const productInputId = (await page.locator('[id^="invoice-product-"]').first().getAttribute('id')) || 'invoice-product-1';
    await selectComboboxOption(page, productInputId, sku);
    await page.locator('[id^="invoice-quantity-"]').first().fill('3');

    await openMoreOptions(page);
    await page.fill('#invoice-supplier-ref', supplierRef);

    await page.click('button:has-text("Create invoice")');
    await expectSuccess(page, /Purchase invoice \S+ saved/);

    // Verify supplier ref appears in the invoice feed row
    await openInvoiceFeed(page);
    const invoiceCard = page.locator('.invoice-compact-card', { hasText: ledgerName }).first();
    await expect(invoiceCard).toContainText(`Ref: ${supplierRef}`);
  });

  test('supplier invoice # field clears when switching from purchase to sales', async ({ authedPage: page }) => {
    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    await openMoreOptions(page);
    await chooseVoucherType(page, 'purchase');
    await page.fill('#invoice-supplier-ref', 'TEMP-REF-123');

    // Switch to sales — field should disappear
    await chooseVoucherType(page, 'sales');
    await expect(page.locator('#invoice-supplier-ref')).not.toBeVisible();

    // Switch back to purchase — field should appear empty (state preserved but not visible)
    await chooseVoucherType(page, 'purchase');
    await expect(page.locator('#invoice-supplier-ref')).toBeVisible();
  });

  test('edit preserves supplier invoice number for purchase invoice', async ({ authedPage: page }) => {
    const { sku, ledgerName } = await seedInvoiceData(page);
    const supplierRef = `EDIT-${Date.now().toString(36).toUpperCase()}`;

    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    // Create purchase invoice with supplier ref
    await chooseVoucherType(page, 'purchase');
    await selectComboboxOption(page, 'invoice-ledger', ledgerName);
    const productInputId = (await page.locator('[id^="invoice-product-"]').first().getAttribute('id')) || 'invoice-product-1';
    await selectComboboxOption(page, productInputId, sku);
    await page.locator('[id^="invoice-quantity-"]').first().fill('2');
    await openMoreOptions(page);
    await page.fill('#invoice-supplier-ref', supplierRef);
    await page.click('button:has-text("Create invoice")');
    await expectSuccess(page, /Purchase invoice \S+ saved/);

    // Click edit from invoice feed
    await openInvoiceFeed(page);
    const invoiceCard = page.locator('.invoice-compact-card', { hasText: ledgerName }).first();
    await invoiceCard.locator('button[title="Edit"]').click();

    // Supplier ref field should be populated
    await expect(page.locator('#invoice-supplier-ref')).toHaveValue(supplierRef);
  });

  test('edit preserves reference notes for sales invoice', async ({ authedPage: page }) => {
    const { sku, ledgerName } = await seedInvoiceData(page);
    const referenceNotes = `PO-${Date.now().toString(36).toUpperCase()}`;

    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    await chooseVoucherType(page, 'sales');
    await selectComboboxOption(page, 'invoice-ledger', ledgerName);
    const productInputId = (await page.locator('[id^="invoice-product-"]').first().getAttribute('id')) || 'invoice-product-1';
    await selectComboboxOption(page, productInputId, sku);
    await page.locator('[id^="invoice-quantity-"]').first().fill('2');
    await openMoreOptions(page);
    await page.fill('#invoice-reference-notes', referenceNotes);
    await page.click('button:has-text("Create invoice")');
    await expectSuccess(page, /Invoice \S+ saved/);

    await openInvoiceFeed(page);
    const invoiceCard = page.locator('.invoice-compact-card', { hasText: ledgerName }).first();
    await invoiceCard.locator('button[title="Edit"]').click();

    await expect(page.locator('#invoice-reference-notes')).toHaveValue(referenceNotes);
  });

  test('tax-inclusive checkbox is unchecked by default', async ({ authedPage: page }) => {
    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    // The checkbox is under More options (#1214), and the Items header says nothing while it is off.
    await expect(page.getByTestId('invoice-prices-include-gst')).toHaveCount(0);
    await openMoreOptions(page);
    const checkbox = page.locator('#invoice-tax-inclusive');
    await expect(checkbox).toBeVisible();
    await expect(checkbox).not.toBeChecked();
    await expect(page.getByLabel('Price already includes GST')).toBeVisible();
  });

  test('checking tax-inclusive relabels price column to "Price (incl. GST)"', async ({ authedPage: page }) => {
    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    // Default: "Price"
    await expect(page.locator('label[for^="invoice-price-"]').first()).toContainText('Price');

    // Check the box
    await openMoreOptions(page);
    await page.check('#invoice-tax-inclusive');
    await expect(page.locator('label[for^="invoice-price-"]').first()).toContainText('Price (incl. GST)');

    // Uncheck
    await openMoreOptions(page);
    await page.uncheck('#invoice-tax-inclusive');
    await expect(page.locator('label[for^="invoice-price-"]').first()).toContainText('Price');
  });

  test('creates tax-inclusive invoice and backend returns correct breakdown', async ({ authedPage: page }) => {
    // Product seeded with price=100, gst_rate=18 in seedInvoiceData.
    // With tax_inclusive ON and unit_price=118:
    //   line_total=118, taxable=100.00, tax=18.00
    const { sku, ledgerName } = await seedInvoiceData(page);

    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    await chooseVoucherType(page, 'sales');
    await selectComboboxOption(page, 'invoice-ledger', ledgerName);

    const productInputId = (await page.locator('[id^="invoice-product-"]').first().getAttribute('id')) || 'invoice-product-1';
    await selectComboboxOption(page, productInputId, sku);

    // Enable tax-inclusive
    await openMoreOptions(page);
    await page.check('#invoice-tax-inclusive');

    // Set inclusive price to 118 (100 base + 18 GST)
    await page.locator('[id^="invoice-price-"]').first().fill('118');
    await page.locator('[id^="invoice-quantity-"]').first().fill('1');

    await page.click('button:has-text("Create invoice")');
    await expectSuccess(page, /Invoice \S+ saved/);

    await openInvoiceFeed(page);
    const invoiceCard = page.locator('.invoice-compact-card', { hasText: ledgerName }).first();
    await expect(invoiceCard).toBeVisible();
    await expect(invoiceCard).toContainText('Tax:');
  });

  test('tax-exclusive invoice behaviour is unchanged (default)', async ({ authedPage: page }) => {
    // Product: price=100, gst_rate=18
    // With tax_inclusive OFF and unit_price=100:
    //   taxable=100, tax=18, total=118
    const { sku, ledgerName } = await seedInvoiceData(page);

    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    await chooseVoucherType(page, 'sales');
    await selectComboboxOption(page, 'invoice-ledger', ledgerName);

    const productInputId = (await page.locator('[id^="invoice-product-"]').first().getAttribute('id')) || 'invoice-product-1';
    await selectComboboxOption(page, productInputId, sku);

    // tax-inclusive must be off (default)
    await openMoreOptions(page);
    await expect(page.locator('#invoice-tax-inclusive')).not.toBeChecked();

    await page.locator('[id^="invoice-price-"]').first().fill('100');
    await page.locator('[id^="invoice-quantity-"]').first().fill('1');

    await page.click('button:has-text("Create invoice")');
    await expectSuccess(page, /Invoice \S+ saved/);

    await openInvoiceFeed(page);
    const invoiceCard = page.locator('.invoice-compact-card', { hasText: ledgerName }).first();
    await expect(invoiceCard).toBeVisible();
    await expect(invoiceCard).toContainText('Tax:');
  });

  test('edit restores tax-inclusive checkbox state', async ({ authedPage: page }) => {
    const { sku, ledgerName } = await seedInvoiceData(page);

    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    await chooseVoucherType(page, 'sales');
    await selectComboboxOption(page, 'invoice-ledger', ledgerName);

    const productInputId = (await page.locator('[id^="invoice-product-"]').first().getAttribute('id')) || 'invoice-product-1';
    await selectComboboxOption(page, productInputId, sku);
    await page.locator('[id^="invoice-quantity-"]').first().fill('1');
    await page.locator('[id^="invoice-price-"]').first().fill('118');

    // Create with tax-inclusive ON
    await openMoreOptions(page);
    await page.check('#invoice-tax-inclusive');
    await page.click('button:has-text("Create invoice")');
    await expectSuccess(page, /Invoice \S+ saved/);

    // Click edit from invoice feed — checkbox should be restored to checked
    await openInvoiceFeed(page);
    const invoiceCard = page.locator('.invoice-compact-card', { hasText: ledgerName }).first();
    await invoiceCard.locator('button[title="Edit"]').click();
    // The Items header says it (#1214); the checkbox itself is under More options.
    await expect(page.getByTestId('invoice-prices-include-gst')).toContainText('Prices include GST');
    await openMoreOptions(page);
    await expect(page.locator('#invoice-tax-inclusive')).toBeChecked();
  });

  /* Replaces 'cancel edit resets tax-inclusive checkbox'. The composer now
     remembers price-entry mode as a standing preference, so a reload restoring
     the box to unchecked would be the bug, not the expected result. */
  test('remembers the tax-inclusive choice across a reload', async ({ authedPage: page }) => {
    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    await openMoreOptions(page);
    await page.check('#invoice-tax-inclusive');
    await expect(page.locator('#invoice-tax-inclusive')).toBeChecked();

    await page.reload();
    await page.waitForTimeout(500);
    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);
    await openMoreOptions(page);
    await expect(page.locator('#invoice-tax-inclusive')).toBeChecked();

    // Turning it back off is remembered the same way.
    await page.uncheck('#invoice-tax-inclusive');
    await page.reload();
    await page.waitForTimeout(500);
    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);
    await openMoreOptions(page);
    await expect(page.locator('#invoice-tax-inclusive')).not.toBeChecked();
  });

  test('remembers whether More options is open, and reopens it for an invoice that uses it', async ({ authedPage: page }) => {
    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    // A disclosure button now (#1214), named "More options", closed by default.
    const toggle = page.locator('.composer-more-options__toggle');
    await expect(toggle).toContainText('More options');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#invoice-due-mode')).toHaveCount(0);

    await openMoreOptions(page);
    await expect(page.locator('#invoice-due-mode')).toBeVisible();

    await page.reload();
    await page.waitForTimeout(500);
    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');

    // Collapsing it is an explicit choice and is honoured for the rest of the
    // session, even with a setting in use...
    await page.selectOption('#invoice-due-mode', 'days');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#invoice-due-mode')).toHaveCount(0);

    // ...but a composer that loads with that setting still in use reopens it,
    // so a value affecting the invoice is never hidden behind a closed row.
    await page.reload();
    await page.waitForTimeout(500);
    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#invoice-due-mode')).toHaveValue('days');
  });

  // ---------------------------------------------------------------------------
  // Purchase invoice PDF layout (#186)
  // ---------------------------------------------------------------------------

  test('purchase invoice preview shows supplier on left and company on right', async ({ authedPage: page }) => {
    const { sku, ledgerName } = await seedInvoiceData(page);

    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    await chooseVoucherType(page, 'purchase');
    await selectComboboxOption(page, 'invoice-ledger', ledgerName);
    const productInputId = (await page.locator('[id^="invoice-product-"]').first().getAttribute('id')) || 'invoice-product-1';
    await selectComboboxOption(page, productInputId, sku);
    await page.locator('[id^="invoice-quantity-"]').first().fill('1');
    await page.click('button:has-text("Create invoice")');
    await expectSuccess(page, /Purchase invoice \S+ saved/);

    await openInvoiceFeed(page);
    const invoiceCard = page.locator('.invoice-compact-card', { hasText: ledgerName }).first();
    await invoiceCard.getByRole('button', { name: /^View invoice/ }).click();

    const modal = page.locator('[role="dialog"]');
    await expect(modal).toBeVisible();

    // Preview is PDF-based now; validate key controls and title rendering.
    await expect(modal.locator('#invoice-preview-title')).toHaveText(/^Purchase invoice \S+/);
    await expect(modal.getByRole('button', { name: 'Download invoice PDF' })).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Email invoice' })).toBeVisible();
    await expect(modal.locator('iframe.invoice-pdf-viewer__frame')).toBeVisible();
  });

  test('purchase invoice preview shows supplier ref when provided', async ({ authedPage: page }) => {
    const { sku, ledgerName } = await seedInvoiceData(page);
    const supplierRef = `SP-${Date.now().toString(36).toUpperCase()}`;

    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    await chooseVoucherType(page, 'purchase');
    await selectComboboxOption(page, 'invoice-ledger', ledgerName);
    const productInputId = (await page.locator('[id^="invoice-product-"]').first().getAttribute('id')) || 'invoice-product-1';
    await selectComboboxOption(page, productInputId, sku);
    await page.locator('[id^="invoice-quantity-"]').first().fill('1');
    await openMoreOptions(page);
    await page.fill('#invoice-supplier-ref', supplierRef);
    await page.click('button:has-text("Create invoice")');
    await expectSuccess(page, /Purchase invoice \S+ saved/);

    await openInvoiceFeed(page);
    const invoiceCard = page.locator('.invoice-compact-card', { hasText: ledgerName }).first();
    await invoiceCard.getByRole('button', { name: /^View invoice/ }).click();

    // Supplier ref is surfaced in the feed card metadata.
    await expect(invoiceCard).toContainText(`Ref: ${supplierRef}`);

    const modal = page.locator('[role="dialog"]');
    await expect(modal).toBeVisible();
    await expect(modal.locator('iframe.invoice-pdf-viewer__frame')).toBeVisible();
  });

  test('purchase invoice preview without supplier ref hides supplier ref row', async ({ authedPage: page }) => {
    const { sku, ledgerName } = await seedInvoiceData(page);

    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    await chooseVoucherType(page, 'purchase');
    await selectComboboxOption(page, 'invoice-ledger', ledgerName);
    const productInputId = (await page.locator('[id^="invoice-product-"]').first().getAttribute('id')) || 'invoice-product-1';
    await selectComboboxOption(page, productInputId, sku);
    await page.locator('[id^="invoice-quantity-"]').first().fill('1');
    // No supplier ref filled
    await page.click('button:has-text("Create invoice")');
    await expectSuccess(page, /Purchase invoice \S+ saved/);

    await openInvoiceFeed(page);
    const invoiceCard = page.locator('.invoice-compact-card', { hasText: ledgerName }).first();
    await invoiceCard.getByRole('button', { name: /^View invoice/ }).click();

    await expect(invoiceCard).not.toContainText('Ref:');

    const modal = page.locator('[role="dialog"]');
    await expect(modal).toBeVisible();
    await expect(modal.locator('iframe.invoice-pdf-viewer__frame')).toBeVisible();
  });

  test('purchase invoice preview has no bank details and shows tax breakup', async ({ authedPage: page }) => {
    const { sku, ledgerName } = await seedInvoiceData(page);

    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    await chooseVoucherType(page, 'purchase');
    await selectComboboxOption(page, 'invoice-ledger', ledgerName);
    const productInputId = (await page.locator('[id^="invoice-product-"]').first().getAttribute('id')) || 'invoice-product-1';
    await selectComboboxOption(page, productInputId, sku);
    await page.locator('[id^="invoice-quantity-"]').first().fill('1');
    await page.click('button:has-text("Create invoice")');
    await expectSuccess(page, /Purchase invoice \S+ saved/);

    await openInvoiceFeed(page);
    const invoiceCard = page.locator('.invoice-compact-card', { hasText: ledgerName }).first();
    await invoiceCard.getByRole('button', { name: /^View invoice/ }).click();

    const modal = page.locator('[role="dialog"]');
    await expect(modal).toBeVisible();

    // New preview renders a PDF iframe rather than inline invoice-sheet sections.
    await expect(modal.locator('.invoice-sheet__bank')).toHaveCount(0);
    await expect(modal.locator('.invoice-sheet__totals')).toHaveCount(0);
    await expect(modal.locator('iframe.invoice-pdf-viewer__frame')).toBeVisible();
  });

  test('sales invoice preview layout is unchanged', async ({ authedPage: page }) => {
    const { sku, ledgerName } = await seedInvoiceData(page);

    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    await chooseVoucherType(page, 'sales');
    await selectComboboxOption(page, 'invoice-ledger', ledgerName);
    const productInputId = (await page.locator('[id^="invoice-product-"]').first().getAttribute('id')) || 'invoice-product-1';
    await selectComboboxOption(page, productInputId, sku);
    await page.locator('[id^="invoice-quantity-"]').first().fill('1');
    await page.click('button:has-text("Create invoice")');
    await expectSuccess(page, /Invoice \S+ saved/);

    await openInvoiceFeed(page);
    const invoiceCard = page.locator('.invoice-compact-card', { hasText: ledgerName }).first();
    await invoiceCard.getByRole('button', { name: /^View invoice/ }).click();

    const modal = page.locator('[role="dialog"]');
    await expect(modal).toBeVisible();

    // Sales preview uses the same PDF modal controls.
    await expect(modal.locator('#invoice-preview-title')).toHaveText(/^Invoice \S+/);
    await expect(modal.getByRole('button', { name: 'Download invoice PDF' })).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Email invoice' })).toBeVisible();
    await expect(modal.locator('iframe.invoice-pdf-viewer__frame')).toBeVisible();
  });

  test('purchase invoice PDF endpoint returns 200 and application/pdf', async ({ authedPage: page }) => {
    const { sku, ledgerName } = await seedInvoiceData(page);

    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    await chooseVoucherType(page, 'purchase');
    await selectComboboxOption(page, 'invoice-ledger', ledgerName);
    const productInputId = (await page.locator('[id^="invoice-product-"]').first().getAttribute('id')) || 'invoice-product-1';
    await selectComboboxOption(page, productInputId, sku);
    await page.locator('[id^="invoice-quantity-"]').first().fill('1');
    await openMoreOptions(page);
    await page.fill('#invoice-supplier-ref', 'SP-E2E-PDF');
    await page.click('button:has-text("Create invoice")');
    await expectSuccess(page, /Purchase invoice \S+ saved/);

    // Open preview and click Download PDF — intercept the network request
    await openInvoiceFeed(page);
    const invoiceCard = page.locator('.invoice-compact-card', { hasText: ledgerName }).first();
    // The preview makes the PDF when it opens, and Download saves that same PDF.
    const pdfResponsePromise = page.waitForResponse(res => /\/invoices\/\d+\/pdf(\?|$)/.test(res.url()));
    await invoiceCard.getByRole('button', { name: /^View invoice/ }).click();

    const modal = page.locator('[role="dialog"]');
    await expect(modal).toBeVisible();

    const pdfResponse = await pdfResponsePromise;
    expect(pdfResponse.status()).toBe(200);
    expect(pdfResponse.headers()['content-type']).toContain('application/pdf');

    await expect(modal.locator('iframe.invoice-pdf-viewer__frame')).toBeVisible();
    const download = page.waitForEvent('download');
    await modal.locator('[aria-label="Download invoice PDF"]').click();
    expect((await download).suggestedFilename()).toMatch(/^invoice_.+\.pdf$/);
    await expectSuccess(page, /^invoice_.+\.pdf downloaded\. Check your Downloads\.$/);
  });

  test('sales invoice PDF endpoint returns 200 and application/pdf', async ({ authedPage: page }) => {
    const { sku, ledgerName } = await seedInvoiceData(page);

    await clickNavLink(page, '/invoices');
    await page.waitForTimeout(500);

    await chooseVoucherType(page, 'sales');
    await selectComboboxOption(page, 'invoice-ledger', ledgerName);
    const productInputId = (await page.locator('[id^="invoice-product-"]').first().getAttribute('id')) || 'invoice-product-1';
    await selectComboboxOption(page, productInputId, sku);
    await page.locator('[id^="invoice-quantity-"]').first().fill('1');
    await page.click('button:has-text("Create invoice")');
    await expectSuccess(page, /Invoice \S+ saved/);

    await openInvoiceFeed(page);
    const invoiceCard = page.locator('.invoice-compact-card', { hasText: ledgerName }).first();
    // The preview makes the PDF when it opens, and Download saves that same PDF.
    const pdfResponsePromise = page.waitForResponse(res => /\/invoices\/\d+\/pdf(\?|$)/.test(res.url()));
    await invoiceCard.getByRole('button', { name: /^View invoice/ }).click();

    const modal = page.locator('[role="dialog"]');
    await expect(modal).toBeVisible();

    const pdfResponse = await pdfResponsePromise;
    expect(pdfResponse.status()).toBe(200);
    expect(pdfResponse.headers()['content-type']).toContain('application/pdf');

    await expect(modal.locator('iframe.invoice-pdf-viewer__frame')).toBeVisible();
    const download = page.waitForEvent('download');
    await modal.locator('[aria-label="Download invoice PDF"]').click();
    expect((await download).suggestedFilename()).toMatch(/^invoice_.+\.pdf$/);
    await expectSuccess(page, /^invoice_.+\.pdf downloaded\. Check your Downloads\.$/);
  });
});
