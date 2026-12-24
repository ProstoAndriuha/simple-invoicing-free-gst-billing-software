import { test as base, expect, Locator, Page } from '@playwright/test';

/** Default admin credentials – override via env vars if needed. */
const ADMIN_EMAIL = (globalThis as any).process?.env?.E2E_ADMIN_EMAIL || 'admin@simple.dev';
const ADMIN_PASSWORD = (globalThis as any).process?.env?.E2E_ADMIN_PASSWORD || 'Admin@123';

/**
 * Custom fixture that provides an already-authenticated page.
 * Logs in once and stores the auth token in localStorage so every
 * test starts on an authenticated session.
 */
export const test = base.extend<{ authedPage: Page }>({
  authedPage: async ({ page }, use) => {
    await page.goto('/login');
    await page.fill('#email', ADMIN_EMAIL);
    await page.fill('#password', ADMIN_PASSWORD);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL('/', { timeout: Number((globalThis as any).process?.env?.E2E_EXPECT_TIMEOUT_MS || '5000') });
    await use(page);
  },
});

export { expect };

/**
 * Helper: select an option from a combobox (ProductCombobox / LedgerCombobox).
 * Clears the input, types the search text, waits for a matching listbox option,
 * then clicks it.
 */
export async function selectComboboxOption(page: Page, inputId: string, searchText: string) {
  const input = page.locator(`#${inputId}`);
  await input.click();
  await input.selectText();
  await input.fill(searchText);
  // Not the "+ Add new …" row (#1272): it carries the typed text too.
  const option = page.locator(`#${inputId}-listbox [role="option"]:not([data-combobox-create])`, { hasText: searchText }).first();
  await expect(option).toBeVisible({ timeout: 5_000 });
  await option.click();
}

/**
 * Helper: create a product through the Catalogue's "New product" modal.
 *
 * The permanently-visible form the old Products page carried is gone: the
 * fields only exist while `ProductFormModal` is open and their ids are now
 * prefixed (`#product-sku`, not `#sku`). Assumes the page is already showing
 * /catalogue.
 */
export type NewProduct = {
  /** Left out, the app makes one from the name. */
  sku?: string;
  name: string;
  price: string;
  gstRate?: string;
  purchasePrice?: string;
  reorderLevel?: string;
  /** Opening stock. After creation, stock only moves through an adjustment. */
  openingQuantity?: string;
  description?: string;
  hsnSac?: string;
};

export async function createProduct(page: Page, product: NewProduct) {
  await page.getByRole('button', { name: 'New product' }).click();

  const modal = page.getByRole('dialog', { name: 'Add a product' });
  await expect(modal).toBeVisible({ timeout: Number((globalThis as any).process?.env?.E2E_EXPECT_TIMEOUT_MS || '5000') });

  await modal.locator('#product-name').fill(product.name);
  if (product.sku !== undefined) await modal.locator('#product-sku').fill(product.sku);
  await modal.locator('#product-price').fill(product.price);
  // The rate is a choice the form insists on; a test that does not care takes 0%, as the old default did.
  const gstRate = product.gstRate ?? '0';
  if (['0', '5', '12', '18', '28', '40'].includes(gstRate)) {
    await modal.locator('#product-gst').selectOption(gstRate);
  } else {
    await modal.locator('#product-gst').selectOption({ label: 'Other rate…' });
    await modal.locator('#product-gst-other').fill(gstRate);
  }
  if (product.purchasePrice !== undefined || product.reorderLevel !== undefined || product.description !== undefined) {
    await showMoreProductOptions(modal);
  }
  if (product.purchasePrice !== undefined) {
    await modal.locator('#product-purchase-price').fill(product.purchasePrice);
  }
  if (product.reorderLevel !== undefined) {
    await modal.locator('#product-reorder').fill(product.reorderLevel);
  }
  if (product.openingQuantity !== undefined) {
    await modal.locator('#product-initial-qty').fill(product.openingQuantity);
  }
  if (product.description !== undefined) {
    await modal.locator('#product-description').fill(product.description);
  }
  if (product.hsnSac !== undefined) await modal.locator('#product-hsn').fill(product.hsnSac);

  await modal.getByRole('button', { name: 'Create product' }).click();

  // The modal closing is the signal the POST landed; the toast names the row.
  await expectSuccess(page, `${product.name} created.`);
  await expect(modal).toBeHidden({ timeout: Number((globalThis as any).process?.env?.E2E_EXPECT_TIMEOUT_MS || '5000') });
}

/**
 * Opens the product form's "More options" if it is closed. Purchase price,
 * reorder level, description and the tracking checkboxes live there, and the
 * open state is remembered per browser, so it may already be open.
 */
export async function showMoreProductOptions(modal: Locator) {
  const toggle = modal.locator('#product-more-options');
  if ((await toggle.count()) && !(await toggle.isChecked())) await toggle.check();
}

/** The catalogue's search box, which drives `?q=` and so the visible rows. */
export function catalogueSearch(page: Page) {
  return page.getByRole('searchbox', { name: 'Search the catalogue' });
}

/**
 * Helper: the catalogue row carrying a SKU or product name, as rendered.
 *
 * Rows are real `<tr class="catalogue-row">` now rather than `.table-row`
 * divs. A row being quick-edited holds its SKU in an input, where `hasText`
 * cannot see it — reach that one through `.catalogue-row--editing` instead.
 */
export function catalogueRow(page: Page, text: string) {
  return page.locator('tr.catalogue-row', { hasText: text }).first();
}

/**
 * Helper: move a product's stock from the Catalogue.
 *
 * Stock is no longer an editable cell anywhere in the app — the quantity is a
 * button that opens `StockAdjustModal`, which posts a signed delta to
 * /inventory/adjust so the movement is on the record. A removal will not
 * submit without a reason, so one is always supplied for a negative delta.
 *
 * Assumes the page is already showing /catalogue.
 */
export async function adjustInventory(page: Page, sku: string, quantity: string, reason = 'E2E stock adjustment') {
  await catalogueSearch(page).fill(sku);
  const row = catalogueRow(page, sku);
  await expect(row).toBeVisible({ timeout: 5_000 });

  // The stock button's accessible name is the quantity it is showing, so its
  // title is what identifies it — hence getByTitle rather than getByRole.
  await row.getByTitle(/^Adjust stock for /).click();

  const modal = page.getByRole('dialog', { name: 'Adjust stock' });
  await expect(modal).toBeVisible({ timeout: 5_000 });
  await modal.locator('#stock-adjust-delta').fill(quantity);
  if (Number(quantity) < 0) await modal.locator('#stock-adjust-reason').fill(reason);

  const apply = modal.getByRole('button', { name: /^Apply stock adjustment for / });
  await expect(apply).toBeEnabled({ timeout: 5_000 });
  await apply.click();
  await expect(modal).toBeHidden({ timeout: 5_000 });
}

/**
 * The first sentence of each invoice and challan toast (frontend/src/utils/invoiceToast.ts).
 * Wait for these, never the stock sentence after them: that one shows only when a
 * product has "Maintain inventory" on. The number is optional because it can be missing.
 */
export const INVOICE_TOAST = {
  salesSaved: /^Invoice( \S+)? saved\./,
  purchaseSaved: /^Purchase invoice( \S+)? saved\./,
  updated: /^(Purchase invoice|Invoice)( \S+)? updated\./,
  fromQuotation: /^Invoice( \S+)? created( from \S+)?\./,
  cancelled: /^(Purchase invoice|Invoice)( \S+)? cancelled\./,
  restored: /^(Purchase invoice|Invoice)( \S+)? restored\./,
  challanSavedOrUpdated: /^Delivery challan( \S+)? (saved|updated)\./,
} as const;

/**
 * Helper: wait for a success toast to appear and contain text.
 * Pass a RegExp when the toast embeds a generated number, e.g. the invoice
 * number in "Invoice INV-2026-010 saved." (see invoiceToast.ts).
 */
export async function expectSuccess(page: Page, substring: string | RegExp) {
  // Only the message text, so a pattern anchored with ^ starts at the message
  // (the toast also holds a hidden "Success notification" title).
  const banner = page.locator('.toast--success .toast__message').filter({ hasText: substring }).last();
  await expect(banner).toBeVisible({ timeout: Number((globalThis as any).process?.env?.E2E_EXPECT_TIMEOUT_MS || '5000') });
  await expect(banner).toContainText(substring);
}

/** Helper: wait for an error toast to appear. */
export async function expectError(page: Page, substring?: string) {
  const banner = page.locator('.toast--error');
  await expect(banner).toBeVisible({ timeout: Number((globalThis as any).process?.env?.E2E_EXPECT_TIMEOUT_MS || '5000') });
  if (substring) {
    await expect(banner).toContainText(substring);
  }
}

/** Generate a unique SKU for test isolation. */
export function uniqueSku() {
  return `TST-${Date.now().toString(36).toUpperCase()}`;
}

/**
 * Generate a valid, unique GSTIN.
 * Format: 2 digits + 5 uppercase letters + 4 digits + 1 letter + 1 alphanumeric + Z + 1 alphanumeric
 * Example: 27ABCDE1234F1Z0 (synthetic, with a valid check digit)
 */
export function uniqueGstin(stateCode = '27') {
  const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const pick = () => alpha[Math.floor(Math.random() * 26)];
  const digit = () => String(Math.floor(Math.random() * 10));
  // Generate the first 14 characters, then append their Luhn mod-36 check digit.
  const prefix = `${stateCode}${pick()}${pick()}${pick()}${pick()}${pick()}${digit()}${digit()}${digit()}${digit()}${pick()}1Z`;
  const alphabet = `0123456789${alpha}`;
  let total = 0;
  for (let i = 0; i < prefix.length; i++) {
    const product = alphabet.indexOf(prefix[i]) * (i % 2 === 0 ? 1 : 2);
    total += Math.floor(product / 36) + product % 36;
  }
  return prefix + alphabet[(36 - total % 36) % 36];
}

/**
 * Which rail section owns each primary nav link.
 *
 * Mirrors PRIMARY_NAV in src/config/navigation.ts. It is duplicated rather
 * than imported because these specs drive the app over HTTP and don't build
 * against its source — if a link moves to another section, move it here too.
 * Anything absent is either a top-level rail link ('/', '/ledgers') or lives
 * behind /settings, and needs no disclosure to reach.
 */
const NAV_SECTION_BY_HREF: Record<string, string> = {
  '/invoices': 'sales',
  '/quotations': 'sales',
  '/invoices-view': 'sales',
  '/invoice-dues': 'sales',
  '/credit-notes': 'sales',
  '/cash-bank': 'sales',
  '/catalogue': 'catalogue',
  '/produce-items': 'catalogue',
  '/analytics': 'reports',
  '/day-book': 'reports',
  '/tax-ledger': 'reports',
  '/tds': 'reports',
  '/gstr3b': 'reports',
  '/marketplace': 'marketplace',
  '/marketplace/listings': 'marketplace',
  '/marketplace/orders': 'marketplace',
};

/**
 * Helper: make a sidebar section's pages visible, unless they already are.
 *
 * The rail is an accordion: exactly one section is expanded at a time and a
 * closed section's children are not rendered at all. Since #1280 a section
 * header only toggles when it is the section of the current page; any other
 * header opens that section's first page (and closes the phone drawer), and
 * the route change then expands the section. So this helper may navigate:
 * after it returns you can be on the section's first page, not where you were.
 *
 * On a phone the header tap closes the drawer, so the drawer is reopened
 * until the section's pages are on screen in an open drawer.
 *
 * Expanded-rail only: in collapsed (`.app-shell--rail`) mode a section row is
 * a plain link and there is no disclosure button to press. On mobile, open the
 * drawer first.
 */
export async function openSidebarSection(page: Page, sectionId: string) {
  const toggle = page.locator(
    `.sidebar__section-toggle[aria-controls="nav-section-${sectionId}"]`,
  );
  const items = page.locator(`#nav-section-${sectionId}`);
  const sidebar = page.locator('.sidebar');
  const drawerToggle = page.locator('.sidebar-toggle');

  // Wrapped in toPass rather than read once: arriving on a route auto-opens
  // *that* route's section, which can land a beat after the navigation that
  // triggered it. A single sample of aria-expanded taken in that window can be
  // of the pre-effect DOM, and the section would then be re-closed under us.
  // toPass retries the whole read-and-click, so it converges instead.
  await expect(async () => {
    // Phone layout: the drawer is closed after a header tap navigated.
    const isPhone = await drawerToggle.isVisible();
    const drawerOpen = async () => /\bsidebar--open\b/.test((await sidebar.getAttribute('class')) ?? '');
    if (isPhone && !(await drawerOpen())) {
      await drawerToggle.click();
      await expect(sidebar).toHaveClass(/sidebar--open/, { timeout: 1_000 });
    }
    await expect(toggle).toBeVisible({ timeout: 1_000 });
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
      await toggle.click();
    }
    await expect(items).toBeVisible({ timeout: 1_000 });
    if (isPhone) await expect(sidebar).toHaveClass(/sidebar--open/, { timeout: 500 });
  }).toPass({ timeout: 10_000 });
}

/**
 * Helper: navigate by clicking a sidebar link, expanding its owning section
 * first when the link is a section child.
 *
 * Prefer this over `page.click('[href="…"]')`. Since the sidebar redesign a
 * link is only in the DOM while its section is open, and navigating auto-opens
 * the *destination's* section — so which links exist depends on where the test
 * happens to be, which is exactly the sort of implicit state a spec shouldn't
 * carry. Scoped to `.sidebar` so an in-page link to the same route can't be
 * clicked by accident. Opening the section may pass through its first page
 * (see openSidebarSection); the leaf click then lands on `href`.
 */
export async function clickNavLink(page: Page, href: string) {
  const sectionId = NAV_SECTION_BY_HREF[href];
  if (sectionId) {
    await openSidebarSection(page, sectionId);
  }
  await page.locator(`.sidebar a.sidebar__link[href="${href}"]`).click();
}

/**
 * Helper: go to Credit / Debit Notes and open the create dialog. The form is
 * not on the page until "New credit note" is pressed.
 */
export async function openNewCreditNote(page: Page) {
  await clickNavLink(page, '/credit-notes');
  await page.getByRole('button', { name: 'New credit note' }).first().click();
}

/**
 * Labels of the company's financial years ("2031-32"), read from the API.
 *
 * The sidebar FY switcher loads its list asynchronously, so an instant
 * `isVisible()` on an option can say "missing" before the list arrives, and a
 * helper then tries to create a year that already exists ("already exists").
 * The API answer doesn't race.
 */
export async function financialYearLabels(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const token = localStorage.getItem('token');
    const response = await fetch('/api/financial-years/', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) throw new Error(`/financial-years/ -> ${response.status}`);
    const years = (await response.json()) as Array<{ label: string }>;
    return years.map((year) => year.label);
  });
}

/**
 * Helper: make sure a financial year exists, without activating it.
 * Seeds it through the API, not the New FY box: the box only adds a year
 * right next to the existing ones (#1689), and the years these tests set up
 * are far in the future on purpose. Returns true when it created the year.
 * Callers that show the FY switcher must reload after a create.
 */
export async function ensureFY(page: Page, startYear: number, label: string): Promise<boolean> {
  if ((await financialYearLabels(page)).includes(label)) return false;
  await page.evaluate(
    async ({ startYear: year, label: yearLabel }) => {
      const token = localStorage.getItem('token');
      const response = await fetch('/api/financial-years/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          label: yearLabel,
          start_date: `${year}-04-01`,
          end_date: `${year + 1}-03-31`,
        }),
      });
      if (!response.ok) throw new Error(`/financial-years/ -> ${response.status}`);
    },
    { startYear, label },
  );
  return true;
}

/**
 * Helper: make sure a financial year exists and make it the active one,
 * through the sidebar switcher. Creates the year through the API if it is
 * missing, then waits for its option to load before clicking it. The
 * dropdown is closed when this returns, so it is safe to call repeatedly.
 *
 * It returns only after the server has made the year active. The switcher's
 * PUT /financial-years/<id>/activate leaves the browser a moment after the
 * click, because the API client's request interceptor is async (#1313), so a
 * page.goto straight after the click could cancel it before it was sent. The
 * year then stayed inactive and the next page showed the old year's data.
 */
export async function ensureAndActivateFY(page: Page, startYear: number, label: string) {
  const created = await ensureFY(page, startYear, label);
  const fyButton = page.getByTestId('fy-switcher');
  const listbox = page.locator('[role="listbox"]');
  if (created) {
    // Reload so the switcher fetches its list again with the new year in it.
    await page.reload();
  }
  await fyButton.click();
  await expect(listbox).toBeVisible({ timeout: 5_000 });

  // Waits for the list to load: the option is there once the switcher has fetched it.
  const option = listbox.locator(`button:has-text("${label}")`).first();
  await expect(option).toBeVisible({ timeout: 10_000 });
  const activated = page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      /\/financial-years\/\d+\/activate$/.test(new URL(response.url()).pathname),
  );
  await option.click();
  const activation = await activated;
  expect(activation.ok(), `activating FY ${label} -> ${activation.status()}`).toBe(true);
  await expect(fyButton).toContainText(label);
  if (await listbox.isVisible()) {
    await page.locator('h1').first().click();
  }
}

/**
 * Helper: tick "Search all FY" on the invoice feed.
 *
 * The checkbox lives in the Filters panel, which is collapsed until the
 * "Filters" toolbar button is pressed, so it cannot be ticked straight away.
 * Assumes the page is already showing /invoices-view.
 */
export async function searchAllFY(page: Page) {
  const filters = page.getByRole('button', { name: /^Filters/ });
  if ((await filters.getAttribute('aria-expanded')) !== 'true') {
    await filters.click();
  }
  await page.locator('label.invoice-feed-view__checkbox', { hasText: 'Search all FY' }).locator('input').check();
}

/**
 * Today as YYYY-MM-DD in the browser's local zone, which is what the app's date
 * inputs default to. `new Date().toISOString()` is UTC and disagrees with it
 * for a few hours either side of midnight anywhere but UTC.
 */
export function localToday() {
  return localDateString(new Date());
}

/** A Date as YYYY-MM-DD from its local parts (never via toISOString, which is UTC). */
export function localDateString(d: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** First day of the current month as YYYY-MM-DD, in the browser's local zone. */
export function localStartOfMonth() {
  const d = new Date();
  return localDateString(new Date(d.getFullYear(), d.getMonth(), 1));
}

/** The same day one year ago as YYYY-MM-DD, in the browser's local zone. */
export function localYearAgo() {
  const d = new Date();
  return localDateString(new Date(d.getFullYear() - 1, d.getMonth(), d.getDate()));
}

let salesDataSeeded = false;

/**
 * Helper: make sure the database holds at least one product, one ledger and
 * one sales invoice dated today, by creating them through the UI.
 *
 * It does not check what already exists: the first call in each worker always
 * seeds one product, one ledger and one invoice (names are unique, so this is
 * safe on a populated database), and later calls in that worker are no-ops. The
 * flag lives in module state, so a restarted worker (for example after a test
 * failure) seeds again.
 *
 * Specs that pick "the first option" of a combobox or measure a populated
 * report table cannot assume another spec (or a demo seed) ran first: a
 * database seeded as CONTRIBUTING.md describes holds only the admin user.
 */
export async function ensureSalesData(page: Page) {
  if (salesDataSeeded) return;
  const sku = uniqueSku();
  const ledgerName = `SeedLedger-${Date.now().toString(36)}`;

  await clickNavLink(page, '/catalogue');
  await createProduct(page, { sku, name: `SeedProd ${sku}`, price: '100', gstRate: '18' });
  await adjustInventory(page, sku, '10');

  await clickNavLink(page, '/ledgers');
  await page.click('button:has-text("Create ledger")');
  await page.fill('#ledger-name', ledgerName);
  await page.fill('#ledger-address', '1 Seed Street');
  await page.fill('#ledger-gst', uniqueGstin());
  await page.fill('#ledger-phone', '+91 9000000002');
  await page.click('button:has-text("Create ledger")');
  await expectSuccess(page, 'Ledger created');

  await clickNavLink(page, '/invoices');
  await expect(page.locator('#invoice-ledger')).not.toBeDisabled({ timeout: 5_000 });
  await chooseVoucherType(page, 'sales');
  await selectComboboxOption(page, 'invoice-ledger', ledgerName);
  await selectComboboxOption(page, 'invoice-product-1', sku);
  await page.locator('[id^="invoice-quantity-"]').first().fill('1');
  await page.click('button:has-text("Create invoice")');
  await expectSuccess(page, /Invoice \S+ saved/);

  // Creating an invoice pops the PDF preview over the whole page.
  const preview = page.locator('.modal-panel--invoice-preview');
  await expect(preview).toBeVisible({ timeout: 10_000 });
  await preview.getByRole('button', { name: 'Close invoice preview' }).click();
  await expect(preview).not.toBeVisible();

  salesDataSeeded = true;
}

/**
 * Picks a voucher type in the composer. A company with no invoice yet shows a
 * "Bill type: Sales invoice / Change" row (#1134) until Change is tapped, so
 * wait for that to settle, tap Change if the row is there, then pick.
 */
export async function chooseVoucherType(page: Page, value: string) {
  await page.locator('#invoice-voucher-type, [data-testid="invoice-bill-type-row"]').first().waitFor();
  await page.waitForLoadState('networkidle');
  await showVoucherTypeDropdown(page);
  await page.selectOption('#invoice-voucher-type', value);
}

/** Opens the Voucher type dropdown when the first-run row stands in for it. */
export async function showVoucherTypeDropdown(page: Page) {
  await page.locator('#invoice-voucher-type, [data-testid="invoice-bill-type-row"]').first().waitFor();
  await page.waitForLoadState('networkidle');
  const row = page.getByTestId('invoice-bill-type-row');
  if (await row.count()) await row.getByRole('button', { name: 'Change' }).click();
  await expect(page.locator('#invoice-voucher-type')).toBeVisible();
}

/**
 * Opens the composer's "More options" disclosure (#1214, was "Advanced
 * options"): due date, reference, shipping, round off, "Price already includes
 * GST" and "Update stock". It opens itself when a loaded invoice uses one of
 * them, and stays open once opened, so this is a no-op then.
 */
export async function openMoreOptions(page: Page) {
  const toggle = page.locator('.composer-more-options__toggle');
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

/**
 * Shows the place-of-supply dropdown. Once a customer is chosen the composer
 * says the place of supply in one line with "Change" (#1214); the dropdown
 * shows after Change, or by itself when a choice is needed.
 */
export async function showPlaceOfSupplyField(page: Page) {
  const field = page.locator('#invoice-place-of-supply');
  const line = page.getByTestId('invoice-place-of-supply-line');
  await expect(field.or(line).first()).toBeVisible();
  if (await line.isVisible()) await line.getByRole('button', { name: 'Change place of supply' }).click();
  await expect(field).toBeVisible();
  return field;
}

/**
 * Opens "More: HSN code, unit, stock" in the quick-add item form if it is closed
 * (issue 1912). It starts open when the company counts stock.
 */
export async function openMoreItemFields(modal: Locator) {
  const toggle = modal.locator('button[aria-controls="product-quick-create-more"]');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

/**
 * Opens "Create product" from Line 1, the way the composer makes a product now
 * that the "New product" link is gone (#1214): type the name in the picker and
 * pick `+ Add new item "…"`. A company with no products shows "Add your first
 * item" on Line 1 instead. The sheet opens with the name filled in.
 */
export async function openCreateProductFromLine(page: Page, name: string) {
  const first = page.locator('[id^="invoice-product-"]').first();
  await first.waitFor();
  if ((await first.evaluate((el) => el.tagName)) === 'BUTTON') {
    await first.click();
  } else {
    await first.click();
    await first.fill(name);
    await page.getByRole('option', { name: `+ Add new item "${name}"` }).click();
  }
  const modal = page.getByRole('dialog', { name: 'Create product' });
  await expect(modal).toBeVisible();
  await modal.locator('#modal-product-name').fill(name);
  return modal;
}
