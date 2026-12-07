import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AxiosError, type AxiosResponse } from 'axios';
import ConfirmDialog from './ConfirmDialog';
import { formatCancelBlockerError } from './InvoiceCancelDialog';

function blockedError(detail: unknown): AxiosError {
  const err = new AxiosError('Request failed', '400');
  err.response = {
    status: 400,
    statusText: 'Bad Request',
    headers: {},
    config: {} as AxiosResponse['config'],
    data: { detail },
  };
  return err;
}

describe('formatCancelBlockerError', () => {
  it('formats a single receipt blocker with ledger link', () => {
    const res = formatCancelBlockerError(blockedError({
      code: 'invoice_cancel_blocked',
      message: 'Remove this invoice from receipt PAY-2026-001 first',
      payments: [{ id: 182, number: 'PAY-2026-001', kind: 'receipt', ledger_id: 6878 }],
      credit_notes: [],
    }));
    expect(res.message).toBe(
      'This bill is part of payment receipt PAY-2026-001. Remove it from that receipt first, then cancel the bill.',
    );
    expect(res.links).toEqual([
      { key: 'payment-182', label: 'Open receipt PAY-2026-001', to: '/ledgers/6878?payment_id=182' },
    ]);
  });

  it('uses "payment" wording for purchase bills', () => {
    const res = formatCancelBlockerError(blockedError({
      code: 'invoice_cancel_blocked',
      message: 'Remove this invoice from payment PAY-2026-002 first',
      payments: [{ id: 19, number: 'PAY-2026-002', kind: 'payment', ledger_id: 42 }],
      credit_notes: [],
    }));
    expect(res.message).toBe(
      'This bill is part of payment PAY-2026-002. Remove it from that payment first, then cancel the bill.',
    );
    expect(res.links).toEqual([
      { key: 'payment-19', label: 'Open payment PAY-2026-002', to: '/ledgers/42?payment_id=19' },
    ]);
  });

  it('formats multiple credit notes with plural wording', () => {
    const res = formatCancelBlockerError(blockedError({
      code: 'invoice_cancel_blocked',
      message: 'This invoice has credit notes against it — cancel them first',
      payments: [],
      credit_notes: [
        { id: 78, number: 'CN-2026-001' },
        { id: 79, number: 'CN-2026-002' },
      ],
    }));
    expect(res.message).toBe(
      'This bill has credit notes CN-2026-001, CN-2026-002 against it. Cancel them first, then cancel the bill.',
    );
    expect(res.links).toEqual([
      { key: 'cn-78', label: 'Open credit note CN-2026-001', to: '/credit-notes?cn_id=78' },
      { key: 'cn-79', label: 'Open credit note CN-2026-002', to: '/credit-notes?cn_id=79' },
    ]);
  });

  it('formats combined receipt and credit note blockers', () => {
    const res = formatCancelBlockerError(blockedError({
      code: 'invoice_cancel_blocked',
      message: 'This invoice has credit notes against it — cancel them first',
      payments: [{ id: 182, number: 'PAY-2026-001', kind: 'receipt', ledger_id: 6878 }],
      credit_notes: [{ id: 78, number: 'CN-2026-001' }],
    }));
    expect(res.message).toBe(
      "This bill can't be cancelled yet. Clear both of these first, then cancel the bill.",
    );
    expect(res.links).toHaveLength(2);
  });

  it('falls back to plain API message when structured blockers are absent', () => {
    const res = formatCancelBlockerError(blockedError('Insufficient stock to reverse'));
    expect(res).toEqual({ message: 'Insufficient stock to reverse', links: [] });
  });
});

describe('ConfirmDialog error slot', () => {
  it('renders role=alert .form-error and custom actions when provided', () => {
    const html = renderToStaticMarkup(
      <ConfirmDialog
        title="Cancel invoice"
        message="Cancel invoice INV-1?"
        error="This bill is part of payment receipt PAY-2026-001."
        actions={<button type="button" className="button button--primary">Open receipt PAY-2026-001</button>}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(html).toContain('class="form-error"');
    expect(html).toContain('role="alert"');
    expect(html).toContain('Open receipt PAY-2026-001');
    expect(html).not.toContain('Cancel invoice INV-1?');
  });
});
