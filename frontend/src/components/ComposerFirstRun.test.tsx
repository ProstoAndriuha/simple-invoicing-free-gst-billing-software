import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import {
  BILL_TYPE_HINT,
  BillTypeRow,
  ComposerInvoiceCount,
  FIRST_ITEM_HINT,
  FIRST_CUSTOMER_TEXT,
  FirstCustomerHint,
  FirstItemButton,
  QuotationsFirstRunNote,
  VoucherTypeSelect,
} from './ComposerFirstRun';
import { voucherTypeOptions } from '../utils/getStarted';

const noop = () => undefined;

describe('BillTypeRow', () => {
  it('shows Bill type, Sales invoice and a Change button, and no dropdown', () => {
    const html = renderToString(<BillTypeRow onChange={noop} />);
    expect(html).toContain('Bill type');
    expect(html).toContain('Sales invoice');
    expect(html).toContain('>Change</button>');
    expect(html).toContain('link-button link-button--tap');
    expect(html).not.toContain('<select');
    expect(html.indexOf('Bill type')).toBeLessThan(html.indexOf('Sales invoice'));
  });
});

describe('VoucherTypeSelect', () => {
  it.each(['quotation', 'proforma'])('selects %s initially and after switching, with only document options', (value) => {
    const html = renderToString(
      <VoucherTypeSelect openedAsQuote afterChange={false} value={value} disabled={false} onChange={noop}>
        {voucherTypeOptions({ openedAsQuote: true, firstRunChange: false }).map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </VoucherTypeSelect>,
    );
    expect(html).toContain('>Document type</label>');
    expect(html).toContain(`<option value="${value}" selected="">`);
    expect(html.match(/<option /g)).toHaveLength(2);
    expect(html).not.toContain('Payment');
    expect(html).not.toContain('Receipt');
    expect(html).not.toContain('field-hint');
  });

  it('keeps the document selector disabled on a saved quotation', () => {
    const html = renderToString(
      <VoucherTypeSelect openedAsQuote afterChange={false} value="quotation" disabled onChange={noop}>
        {voucherTypeOptions({ openedAsQuote: true, firstRunChange: false, allowOffers: false }).map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </VoucherTypeSelect>,
    );
    expect(html).toContain('disabled=""');
    expect(html).toContain('>Document type</label>');
    expect(html.match(/<option /g)).toHaveLength(2);
  });
  const render = (afterChange: boolean) => renderToString(
    <VoucherTypeSelect afterChange={afterChange} value="sales" disabled={false} onChange={noop}>
      <option value="sales">Sales</option>
    </VoucherTypeSelect>,
  );

  it('after Change, is the dropdown with the hint under it', () => {
    const html = render(true);
    expect(html).toContain('id="invoice-voucher-type"');
    expect(html).toContain(BILL_TYPE_HINT);
    expect(html).toContain('>Bill type</label>');
    expect(html).not.toContain('Voucher type');
    expect(BILL_TYPE_HINT).toBe('Purchase: a bill you got from a supplier. Quotation and proforma: offers, not bills.');
    expect(html).toContain('aria-describedby="invoice-voucher-type-hint"');
    expect(html.indexOf('<select')).toBeLessThan(html.indexOf('field-hint'));
  });

  it('is today\'s dropdown, labelled Bill type, without the hint, otherwise', () => {
    const html = render(false);
    expect(html).toContain('>Bill type</label>');
    expect(html).not.toContain('Voucher type');
    expect(html).not.toContain('field-hint');
  });
});

describe('ComposerInvoiceCount', () => {
  it.each(['quotation', 'proforma'] as const)('renders nothing for %s', (voucherType) => {
    expect(renderToString(<ComposerInvoiceCount voucherType={voucherType} total={6} />)).toBe('');
  });

  it.each(['sales', 'purchase', 'payment', 'receipt'] as const)('preserves the invoice count and phone hiding for %s', (voucherType) => {
    expect(renderToStaticMarkup(<ComposerInvoiceCount voucherType={voucherType} total={6} />)).toBe(
      '<div class="status-chip composer-hide-phone">6 invoices listed</div>',
    );
  });
});

describe('FirstItemButton', () => {
  it('is a full-width ghost button with the tour target and the hint', () => {
    const html = renderToString(<FirstItemButton id="invoice-product-1" onClick={noop} />);
    expect(html).toContain('class="button button--ghost first-item-button"');
    expect(html).toContain('data-tour="add-product"');
    expect(html).toContain('id="invoice-product-1"');
    expect(html).toContain('Add your first item');
    expect(html).toContain(FIRST_ITEM_HINT);
    expect(FIRST_ITEM_HINT).toBe('Name, price and GST %. It goes on this bill and is saved for next time.');
  });
});

describe('FirstCustomerHint', () => {
  it('is a plain hint under the Customer box, with no button and no box', () => {
    const html = renderToString(<FirstCustomerHint />);
    expect(html).toContain('class="field-hint"');
    expect(html).toContain('Only the name is needed. Phone, address and GSTIN can come later.');
    expect(FIRST_CUSTOMER_TEXT).toBe('Only the name is needed. Phone, address and GSTIN can come later.');
    expect(html).not.toContain('<button');
    expect(html).not.toContain('Add your first customer');
    expect(html).not.toContain('add-customer');
  });
});

describe('QuotationsFirstRunNote', () => {
  it('says a quotation is an offer and links to a new invoice', () => {
    const html = renderToString(<MemoryRouter><QuotationsFirstRunNote /></MemoryRouter>);
    expect(html).toContain('marketplace-note marketplace-note--emphasis');
    expect(html).toContain('A quotation is an offer, not a bill.');
    expect(html).toContain('It doesn&#x27;t count in your sales or GST. To bill a customer now, make an invoice.');
    expect(html).toContain('href="/invoices"');
    expect(html).toContain('button button--ghost button--small');
    expect(html).toContain('New invoice');
  });
});
