import { describe, expect, it } from 'vitest';
import { hasComposerDocumentParam, isFirstRun, opensQuotationComposer, showBillTypeRow, urlPicksBillType, voucherTypeLabel, voucherTypeOptions } from './getStarted';

describe('quotation entry context', () => {
  it.each(['new=quotation', 'new=proforma', 'edit_quotation=42', 'edit_quotation='])('restricts %s to offers, including a locked edit', (query) => {
    const openedAsQuote = opensQuotationComposer(new URLSearchParams(query));
    expect(openedAsQuote).toBe(true);
    expect(voucherTypeLabel({ openedAsQuote })).toBe('Document type');
    expect(voucherTypeOptions({ openedAsQuote, firstRunChange: false, allowOffers: !query.startsWith('edit_quotation') })).toEqual([
      { value: 'quotation', label: 'Quotation' },
      { value: 'proforma', label: 'Proforma invoice' },
    ]);
  });

  it.each(['', 'new=sales', 'new=purchase', 'edit=42', 'duplicate=42', 'from_quotation=42', 'from_challan=42'])('keeps invoice workflows unrestricted: %s', (query) => {
    expect(opensQuotationComposer(new URLSearchParams(query))).toBe(false);
  });

  it('preserves the labels for first-bill Change and normal invoices', () => {
    expect(voucherTypeLabel({ afterChange: true })).toBe('Bill type');
    expect(voucherTypeLabel({})).toBe('Bill type');
    expect(voucherTypeLabel({ openedAsQuote: true, afterChange: true })).toBe('Document type');
  });
});

const base = { urlPicksDocument: false, voucherType: 'sales', locked: false, changeChosen: false } as const;

describe('isFirstRun', () => {
  it('is true only when the company is known to have no invoice', () => {
    expect(isFirstRun(false)).toBe(true);
    expect(isFirstRun(true)).toBe(false);
  });

  it('is not a first run while loading or if the lookup failed', () => {
    expect(isFirstRun(undefined)).toBe(false);
    expect(isFirstRun(null)).toBe(false);
  });
});

describe('hasComposerDocumentParam', () => {
  it.each(['new', 'edit', 'duplicate', 'repeat', 'edit_quotation', 'from_quotation', 'from_challan'])('%s picks a document', (key) => {
    expect(hasComposerDocumentParam(new URLSearchParams(`${key}=1`))).toBe(true);
  });

  it('ignores params that pick nothing', () => {
    expect(hasComposerDocumentParam(new URLSearchParams(''))).toBe(false);
    expect(hasComposerDocumentParam(new URLSearchParams('add=product'))).toBe(false);
    expect(hasComposerDocumentParam(new URLSearchParams('add=customer'))).toBe(false);
  });
});

describe('urlPicksBillType', () => {
  /* #1242: a copied or repeated bill is a new bill, so it keeps the Bill type row. */
  it.each(['duplicate', 'repeat'])('%s does not pick the bill type', (key) => {
    expect(urlPicksBillType(new URLSearchParams(`${key}=12`))).toBe(false);
    expect(showBillTypeRow({ ...base, urlPicksDocument: urlPicksBillType(new URLSearchParams(`${key}=12`)) })).toBe(true);
  });

  it.each(['new', 'edit', 'edit_quotation', 'from_quotation', 'from_challan'])('%s picks the bill type', (key) => {
    expect(urlPicksBillType(new URLSearchParams(`${key}=1`))).toBe(true);
    expect(showBillTypeRow({ ...base, urlPicksDocument: urlPicksBillType(new URLSearchParams(`${key}=1`)) })).toBe(false);
  });

  it('a copied purchase bill still shows the dropdown', () => {
    expect(showBillTypeRow({ ...base, voucherType: 'purchase', urlPicksDocument: urlPicksBillType(new URLSearchParams('duplicate=7')) })).toBe(false);
  });
});

describe('showBillTypeRow', () => {
  /* #1214: every plain new sales invoice, not only a company's first one, so
     a returning user sees the row too and nothing waits on the invoice lookup. */
  it('shows the row for a plain new sales invoice, first run or not', () => {
    expect(showBillTypeRow(base)).toBe(true);
  });

  it('shows the dropdown when the URL picked a document', () => {
    expect(showBillTypeRow({ ...base, urlPicksDocument: true })).toBe(false);
  });

  it('shows the dropdown for a preselected or locked voucher type', () => {
    expect(showBillTypeRow({ ...base, voucherType: 'quotation' })).toBe(false);
    expect(showBillTypeRow({ ...base, voucherType: 'purchase' })).toBe(false);
    expect(showBillTypeRow({ ...base, locked: true })).toBe(false);
  });

  it('keeps the dropdown after Change', () => {
    expect(showBillTypeRow({ ...base, changeChosen: true })).toBe(false);
  });
});

describe('voucherTypeOptions', () => {
  it('after Change on a first run lists only bills and offers', () => {
    expect(voucherTypeOptions({ firstRunChange: true })).toEqual([
      { value: 'sales', label: 'Sales invoice' },
      { value: 'purchase', label: 'Purchase' },
      { value: 'quotation', label: 'Quotation' },
      { value: 'proforma', label: 'Proforma invoice' },
    ]);
  });

  it('normally lists today\'s six choices', () => {
    expect(voucherTypeOptions({ firstRunChange: false })).toEqual([
      { value: 'sales', label: 'Sales' },
      { value: 'purchase', label: 'Purchase' },
      { value: 'payment', label: 'Payment' },
      { value: 'receipt', label: 'Receipt' },
      { value: 'quotation', label: 'Quotation' },
      { value: 'proforma', label: 'Proforma invoice' },
    ]);
  });

  it('leaves out quotation and proforma when editing or converting', () => {
    expect(voucherTypeOptions({ firstRunChange: false, allowOffers: false }).map((o) => o.value)).toEqual(['sales', 'purchase', 'payment', 'receipt']);
  });
});
