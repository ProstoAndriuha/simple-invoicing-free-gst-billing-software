import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { Invoice } from '../types/api';
import InvoicePreview from './InvoicePreview';

vi.hoisted(() => {
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
      clear: () => undefined,
    },
    configurable: true,
  });
});

vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ isAdmin: false }) }));
vi.mock('../api/client', () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: new Blob() })),
  },
  getApiErrorMessage: vi.fn(() => 'error'),
}));

function preview(status: Invoice['status'], voucher_type: Invoice['voucher_type']) {
  const invoice = {
    id: 1, invoice_number: 'INV-000001', invoice_date: '2026-11-23',
    status, voucher_type, total_amount: 100, paid_amount: 0,
  } as Invoice;
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <InvoicePreview invoice={invoice} onClose={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('invoice preview delivery actions', () => {
  it.each(['sales', 'purchase'] as const)('keeps active %s sharing and email available', (kind) => {
    const html = preview('active', kind);
    expect(html).toContain('title="Share a link to this invoice"');
    expect(html).toContain('title="Email invoice"');
    expect(html.match(/title="Download invoice PDF"/g)).toHaveLength(1);
    expect(html).toContain('title="Print invoice"');
  });

  it.each(['sales', 'purchase'] as const)('offers download and print for cancelled %s invoices', (kind) => {
    const html = preview('cancelled', kind);
    expect(html).not.toContain('title="Share a link to this invoice"');
    expect(html).not.toContain('title="Email invoice"');
    expect(html.match(/title="Download invoice PDF"/g)).toHaveLength(1);
    expect(html).toContain('title="Print invoice"');
  });
});

describe('invoice preview overflow on phones', () => {
  it('marks Print and E-Way Bill to move into the menu on a phone, but keeps them in the desktop row', () => {
    const html = preview('active', 'sales');
    // Rendered outside a browser, so this is the desktop layout.
    expect(html).toContain('preview-header__actions');
    expect(html).toContain('title="Print invoice"');
    expect(html).not.toContain('preview-header--bar');
  });
});

describe('invoice preview corner controls on tablets', () => {
  it('keeps the menu in the toolbar and close directly beside it for the tablet CSS', () => {
    const html = preview('active', 'sales');
    // Neither control can gain another positioning wrapper: the tablet rules
    // anchor them to the sticky header rather than the wrapping action row.
    const withoutDivs = '(?:(?!</?div\\b)[\\s\\S])*';
    expect(html).toMatch(new RegExp(
      '<div class="preview-header__actions"><div class="button-row preview-toolbar">' +
      withoutDivs + '<div class="action-dropdown">' + withoutDivs +
      '</div></div><button[^>]*class="button button--ghost button--icon"' +
      '[^>]*aria-label="Close invoice preview"',
    ));
  });
});

describe('invoice preview share phone source', () => {
  it('passes the current customer phone from ledger.phone_number to ShareModal', async () => {
    const invoice = {
      id: 11,
      invoice_number: 'INV-000011',
      invoice_date: '2026-11-23',
      status: 'active',
      voucher_type: 'sales',
      total_amount: 100,
      paid_amount: 0,
      ledger_phone: '9000000000',
      ledger: { phone_number: '9111111111' },
    } as Invoice;

    vi.resetModules();
    vi.doMock('react', async (importOriginal) => {
      const actual = await importOriginal<typeof import('react')>();
      let useStateCall = 0;
      return {
        ...actual,
        useState: (initial: unknown) => {
          useStateCall += 1;
          if (useStateCall === 3) {
            return [true, vi.fn()];
          }
          return actual.useState(initial as never);
        },
      };
    });
    vi.doMock('./ShareModal', () => ({
      default: ({ phone }: { phone?: string | null }) => {
        const digits = (phone ?? '').replace(/\D/g, '');
        const waNumber = digits.length === 10 ? `91${digits}` : digits;
        return <a href={`https://wa.me/${waNumber}`}>Send on WhatsApp</a>;
      },
    }));
    vi.doMock('../context/AuthContext', () => ({ useAuth: () => ({ isAdmin: false }) }));
    vi.doMock('../api/client', () => ({
      default: { get: vi.fn(() => Promise.resolve({ data: new Blob() })) },
      getApiErrorMessage: vi.fn(() => 'error'),
    }));

    const { default: IsolatedInvoicePreview } = await import('./InvoicePreview');
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <IsolatedInvoicePreview invoice={invoice} onClose={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(html).toContain('wa.me/919111111111');
    expect(html).not.toContain('wa.me/919000000000');
  });
});
