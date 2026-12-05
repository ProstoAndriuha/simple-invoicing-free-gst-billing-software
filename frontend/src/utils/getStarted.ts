import type { DashboardMetrics } from '../types/api';
import { getPageCompanyId } from '../lib/pageCompany';

export type GetStartedStepId = 'address' | 'customer' | 'product' | 'invoice' | 'bank';

export type GetStartedFacts = {
  /** Ledgers on the company. Null while unknown or if the lookup failed. */
  ledgerCount: number | null;
  /** Bank accounts. Null while unknown or if the lookup failed. */
  bankAccountCount: number | null;
  /** Current profile address; unknown lookups leave the reminder unfinished. */
  companyAddress?: string | null;
};

export type GetStartedStatus = Record<GetStartedStepId, boolean>;

/** Whether a company has posted an invoice in either book. */
export function hasPostedInvoices(metrics: Pick<DashboardMetrics, 'sales'>): boolean {
  return metrics.sales.sales_invoice_count + metrics.sales.purchase_invoice_count > 0;
}

/**
 * "First run" (#1134): the active company has no sales or purchase invoice at
 * all, in any financial year, cancelled ones included. This is the same rule as
 * hasPostedInvoices (no invoice yet), but read from the invoice list total with
 * cancelled shown, because the dashboard metrics count active invoices only.
 * `hasInvoice` is null or undefined until that is known: a loading or failed
 * lookup is never a first run, so returning users see no jump.
 */
export function isFirstRun(hasInvoice: boolean | null | undefined): boolean {
  return hasInvoice === false;
}

/** URL params that pick a document to open or make. They keep today's dropdown. */
export const COMPOSER_DOCUMENT_PARAMS = ['new', 'edit', 'duplicate', 'repeat', 'edit_quotation', 'from_quotation', 'from_challan'] as const;

export function hasComposerDocumentParam(params: Pick<URLSearchParams, 'has'>): boolean {
  return COMPOSER_DOCUMENT_PARAMS.some((key) => params.has(key));
}

/**
 * URL params that copy a saved bill (#1242). A copied or repeated sales bill is
 * still a new bill, so it keeps the "Bill type" row like a plain new invoice.
 */
export const COPY_DOCUMENT_PARAMS = ['duplicate', 'repeat'] as const;

/** Whether the URL picks the bill's type, which shows the dropdown instead of the row. */
export function urlPicksBillType(params: Pick<URLSearchParams, 'has'>): boolean {
  return COMPOSER_DOCUMENT_PARAMS.some(
    (key) => params.has(key) && !(COPY_DOCUMENT_PARAMS as readonly string[]).includes(key),
  );
}

/**
 * Whether the composer shows the "Bill type: Sales invoice / Change" row in
 * place of the Voucher type dropdown. First shown on a first run (#1134), now
 * for every plain new sales invoice (#1214): a URL that picks a document, a
 * preselected or locked voucher type, or a tap on Change all show the dropdown.
 */
export function showBillTypeRow({
  urlPicksDocument,
  voucherType,
  locked,
  changeChosen,
}: {
  urlPicksDocument: boolean;
  voucherType: string;
  locked: boolean;
  changeChosen: boolean;
}): boolean {
  return !urlPicksDocument && voucherType === 'sales' && !locked && !changeChosen;
}

export type VoucherTypeOption = { value: string; label: string };

/** Remember this entry context after the composer consumes the URL params. */
export function opensQuotationComposer(params: Pick<URLSearchParams, 'get' | 'has'>): boolean {
  return params.get('new') === 'quotation' || params.get('new') === 'proforma' || params.has('edit_quotation');
}

export function voucherTypeLabel({ openedAsQuote = false }: {
  openedAsQuote?: boolean;
  afterChange?: boolean;
}): string {
  return openedAsQuote ? 'Document type' : 'Bill type';
}

/**
 * A composer opened as a quotation keeps only the two offer types, including
 * when editing. After "Change" on a first run (#1145)
 * only bills and offers are listed, with "Sales invoice" to match the row it
 * replaces. Otherwise today's list: Quotation and proforma only when making a
 * new document (`allowOffers`).
 */
export function voucherTypeOptions({
  openedAsQuote = false,
  firstRunChange,
  allowOffers = true,
}: {
  openedAsQuote?: boolean;
  firstRunChange: boolean;
  allowOffers?: boolean;
}): VoucherTypeOption[] {
  const offers: VoucherTypeOption[] = [
    { value: 'quotation', label: 'Quotation' },
    { value: 'proforma', label: 'Proforma invoice' },
  ];
  if (openedAsQuote) return offers;
  if (firstRunChange) {
    return [{ value: 'sales', label: 'Sales invoice' }, { value: 'purchase', label: 'Purchase' }, ...offers];
  }
  return [
    { value: 'sales', label: 'Sales' },
    { value: 'purchase', label: 'Purchase' },
    { value: 'payment', label: 'Payment' },
    { value: 'receipt', label: 'Receipt' },
    ...(allowOffers ? offers : []),
  ];
}

export function getStartedStatus(metrics: DashboardMetrics, facts: GetStartedFacts): GetStartedStatus {
  const { catalog, inventory } = metrics;
  return {
    address: Boolean(facts.companyAddress?.trim()),
    customer: (facts.ledgerCount ?? 0) > 0,
    // Stock only matters for products that track it: a services-only catalogue has
    // no tracked products and nothing to enter.
    product: catalog.total_products > 0 && (inventory.tracked_products === 0 || inventory.total_units > 0),
    invoice: hasPostedInvoices(metrics),
    bank: (facts.bankAccountCount ?? 0) > 0,
  };
}

/** Bank details are optional. A missing address remains a reminder after the first invoice. */
export function isGetStartedComplete(status: GetStartedStatus): boolean {
  return status.address && status.customer && status.product && status.invoice;
}

/**
 * The card's title. Once an invoice exists, "Set up your first invoice" reads as
 * a bug to someone who has already made one (#996 UX check), so it says what is
 * left instead: "One more step" when the address is the only required item still
 * open, "Finish setting up" otherwise. The optional bank item does not count.
 */
export function getStartedTitle(status: GetStartedStatus): string {
  if (!status.invoice) return 'Set up your first invoice';
  const onlyAddressLeft = !status.address && status.customer && status.product;
  return onlyAddressLeft ? 'One more step' : 'Finish setting up';
}

/** Whether the checklist (and the lookups behind it) should run at all. */
export function shouldRunGetStarted(metrics: DashboardMetrics | null, dismissed: boolean, hasAddress: boolean | null = true): boolean {
  return metrics !== null && !dismissed && (!hasPostedInvoices(metrics) || hasAddress === false);
}

function dismissKey(companyId: string | null): string {
  return `get_started_dismissed_${companyId ?? 'none'}`;
}

/** localStorage can be missing or throw (privacy modes); the card is not worth breaking the dashboard. */
export function readGetStartedDismissed(companyId: string | null): boolean {
  try {
    return localStorage.getItem(dismissKey(companyId)) === 'true';
  } catch {
    return false;
  }
}

export function writeGetStartedDismissed(companyId: string | null): void {
  try {
    localStorage.setItem(dismissKey(companyId), 'true');
  } catch {
    /* ignore */
  }
}

/** This tab's company (see lib/pageCompany), not whatever another tab last stored. */
export function activeCompanyId(): string | null {
  return getPageCompanyId();
}
