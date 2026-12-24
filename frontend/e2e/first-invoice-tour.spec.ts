import { test, expect, type Page } from '@playwright/test';
import { selectComboboxOption, openMoreItemFields } from './fixtures';

/**
 * The first-invoice walkthrough, start to finish, as a new owner meets it. Skipped
 * unless E2E_TOUR=1, because it needs a database with no company or invoices yet:
 * the answer it records stays on the account. Set E2E_TOUR_PHONE=1 to run it at
 * phone width, against another empty database.
 */
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const EMAIL = env.E2E_ADMIN_EMAIL || 'admin@simple.dev';
const PASSWORD = env.E2E_ADMIN_PASSWORD || 'Admin@123';
const SHOTS = env.E2E_TOUR_SHOTS;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

function coach(page: Page) {
  return page.getByTestId('tour-coach');
}

async function expectHighlight(page: Page, selector: string) {
  const target = page.locator(selector).first();
  await expect(target).toBeVisible();
  await expect(target).toHaveAttribute('data-tour-active', '');
}

async function expectStep(page: Page, step: number) {
  await expect(coach(page).locator('.eyebrow')).toHaveText(`Step ${step} of 3`);
  await expect(coach(page).locator('.tour-coach__dot')).toHaveCount(3);
  await expect(coach(page).locator('.tour-coach__dot--on')).toHaveCount(step);
}

async function savedStatus(page: Page) {
  return page.evaluate(async () => {
    const res = await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });
    return (await res.json()).first_invoice_tour_status;
  });
}

test.describe.serial('First invoice walkthrough', () => {
  test.skip(env.E2E_TOUR !== '1', 'set E2E_TOUR=1 against an empty database');
  if (env.E2E_TOUR_PHONE === '1') test.use({ viewport: { width: 390, height: 844 } });

  let page: Page;

  test.beforeAll(async ({ browser }) => {
    page = await (await browser.newContext(
      env.E2E_TOUR_PHONE === '1' ? { viewport: { width: 390, height: 844 } } : { viewport: { width: 1440, height: 900 } },
    )).newPage();
  });

  test('company settings stay free of the offer while a GST-registered owner fills them in', async () => {
    await page.goto('/login');
    await page.fill('#email', EMAIL);
    await page.fill('#password', PASSWORD);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 15_000 });

    await page.goto('/settings/company');
    await expect(page.locator('#company-name')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('tour-offer')).toHaveCount(0);
    await page.fill('#company-name', 'Rao Traders');
    await page.fill('#company-address', '1 MG Road, Pune');
    await page.fill('#company-gst', '27ABCDE1234F1Z0');
    await page.getByRole('button', { name: /save company details/i }).click();
    await expect(page.getByText(/saved|updated/i).first()).toBeVisible({ timeout: 10_000 });
    await page.goto('/');
  });

  test('the dashboard offers it, and skipping is remembered', async () => {
    const offer = page.getByTestId('tour-offer');
    await expect(offer).toBeVisible({ timeout: 10_000 });
    await shot(page, '01-offer');
    expect(await savedStatus(page)).toBeNull();

    await offer.getByRole('button', { name: 'Skip for now' }).click();
    await expect(offer).toHaveCount(0);
    await expect.poll(() => savedStatus(page)).toBe('skipped');

    await page.reload();
    await expect(page.locator('.get-started')).toBeVisible({ timeout: 10_000 });
    await expect(offer).toHaveCount(0);
  });

  test('it can be started again from the checklist, and left again', async () => {
    await page.getByRole('button', { name: 'Walk me through it' }).click();
    await expect(page).toHaveURL(/\/invoices$/);
    await expect(coach(page)).toContainText('Add your customer');

    await coach(page).getByRole('button', { name: 'Exit walkthrough' }).click();
    await expect(coach(page)).toHaveCount(0);
    expect(await savedStatus(page)).toBe('skipped');
  });

  test('it guides a customer through the real form', async () => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Walk me through it' }).click();
    await expectStep(page, 1);
    await expectHighlight(page, '#invoice-ledger');
    await shot(page, '02-add-customer');

    await page.locator('#invoice-ledger').fill('Asha Stores');
    await page.locator('#invoice-ledger-listbox [data-combobox-create]').click();
    await expect(page.locator('#modal-ledger-name')).toHaveValue('Asha Stores');
    await expect(coach(page)).toContainText('Customer name');
    await expectHighlight(page, '#modal-ledger-name');
    await shot(page, '03-customer-name');

    await page.locator('#modal-ledger-name').press('Tab');
    await expect(coach(page)).toContainText('Save the customer');
    await expectHighlight(page, '[data-tour="save-customer"]');
    await shot(page, '04-save-customer');

    await page.locator('[data-tour="save-customer"]').click();
    await expectStep(page, 2);
    await expectHighlight(page, '[data-tour="add-product"]');
  });

  test('a reload picks up where it stopped', async () => {
    await page.reload();
    await expect(coach(page)).toContainText('Add what you sold', { timeout: 10_000 });
  });

  test('it guides a product through the real form', async () => {
    await page.locator('[data-tour="add-product"]').click();
    await expect(coach(page)).toContainText('Product name');
    await page.locator('#modal-product-name').fill('Canvas Bag');
    // Name, price and GST % come first; the item code is under More and is not asked for.
    await expect(coach(page)).toContainText('Price');
    await page.locator('#modal-product-price').focus();
    await page.locator('#modal-product-price').fill('1200');
    await page.locator('#modal-product-gst-rate').selectOption({ index: 1 });
    // A new company's first product does not count stock, so it asks for no
    // opening stock and its first invoice is never refused (#983). Counting it
    // here keeps the stock-shortage guide below covered.
    await expect(page.locator('#modal-product-maintain-inventory')).toBeHidden();
    await openMoreItemFields(page.getByRole('dialog', { name: 'Create product' }));
    await expect(page.locator('#modal-product-maintain-inventory')).not.toBeChecked();
    await expect(page.locator('#modal-product-opening-stock')).toHaveCount(0);
    await page.locator('#modal-product-maintain-inventory').check();
    await page.locator('#modal-product-opening-stock').focus();
    await expect(coach(page)).toContainText('Stock you have now');
    await expectHighlight(page, '#modal-product-opening-stock');
    await shot(page, '05-opening-stock');

    // Left at zero on purpose: the first invoice then runs out of stock.
    await page.locator('#modal-product-opening-stock').fill('0');
    await page.locator('#modal-product-opening-stock').blur();
    await expect(coach(page)).toContainText('Stock you have now');
    await page.locator('[data-tour="save-product"]').click();
    await expectStep(page, 3);
  });

  test('leaving the page offers the way back', async () => {
    await page.keyboard.press('Alt+o');
    const strip = page.getByTestId('tour-paused-strip');
    await expect(strip).toContainText('Step 3 of 3 · Walkthrough paused');
    await expect(strip).toContainText('Your invoice is waiting');
    await shot(page, '06-away');
    await strip.getByRole('button', { name: 'Finish your first bill' }).click();
    await expect(page).toHaveURL(/\/invoices$/);
    await expectStep(page, 3);
  });

  test('it guides the invoice, a stock shortage, and saves completed', async () => {
    const ledger = await page.locator('#invoice-ledger').inputValue();
    if (!ledger) {
      await expect(coach(page)).toContainText('Pick the customer');
      await expectHighlight(page, '#invoice-ledger');
      await selectComboboxOption(page, 'invoice-ledger', 'Asha');
    }
    await expect(coach(page)).toContainText('Pick what you sold');
    await expectHighlight(page, 'input[id^="invoice-product-"]');
    await shot(page, '07-pick-product');
    const productInput = await page.locator('input[id^="invoice-product-"]').first().getAttribute('id');
    await selectComboboxOption(page, productInput as string, 'Canvas');

    await expectStep(page, 3);
    await expectHighlight(page, '[data-tour="create-invoice"]');
    await shot(page, '08-create');
    await page.locator('[data-tour="create-invoice"]').click();

    await expect(coach(page)).toContainText('Add the missing stock');
    await expectStep(page, 3);
    await expectHighlight(page, '[data-tour="add-stock"]');
    await shot(page, '09-shortage');
    expect(await savedStatus(page)).toBe('skipped');

    await page.locator('[data-tour="add-stock"]').click();
    await expect(coach(page)).toContainText('Save the stock');
    await expectStep(page, 3);
    await page.locator('[data-tour="save-stock"]').click();
    await expect(coach(page)).toContainText('Create the invoice');
    await page.locator('[data-tour="create-invoice"]').click();

    await expect(coach(page)).toContainText('Your first invoice is ready', { timeout: 10_000 });
    await shot(page, '10-done');
    await expect.poll(() => savedStatus(page)).toBe('completed');

    await coach(page).getByRole('button', { name: 'Finish' }).click();
    await expect(coach(page)).toHaveCount(0);
  });

  test('it never comes back', async () => {
    await page.goto('/');
    await expect(page.locator('.stats-grid')).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(800);
    await expect(page.getByTestId('tour-offer')).toHaveCount(0);
    await expect(coach(page)).toHaveCount(0);
    expect(await savedStatus(page)).toBe('completed');
  });
});
