import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Gstr1FilingPage, { CompanyGstinCallout, Gstr1ValidationIssues } from './Gstr1FilingPage';
import type { Gstr1ValidationError } from '../types/api';

vi.mock('../context/FYContext', () => ({
  useFY: () => ({ activeFY: { start_date: '2026-04-01', end_date: '2027-03-31' } }),
}));

afterEach(() => vi.useRealTimers());

describe('Gstr1FilingPage', () => {
  it('offers only month and quarter filing presets, even when a financial year is active', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 15));
    const client = new QueryClient();
    try {
      const html = renderToStaticMarkup(
        <QueryClientProvider client={client}>
          <StaticRouter location="/gstr1"><Gstr1FilingPage /></StaticRouter>
        </QueryClientProvider>,
      );
      const labels = [...html.matchAll(/<button[^>]*class="scope-preset[^"]*"[^>]*>([^<]+)<\/button>/g)]
        .map((match) => match[1]);
      expect(labels).toEqual(['Last month', 'This month', 'Last quarter', 'This quarter']);
      expect(html).toMatch(/aria-pressed="true"[^>]*>Last month<\/button>/);
    } finally {
      client.clear();
    }
  });

  describe('validation issues', () => {
    const missingGstin: Gstr1ValidationError = {
      invoice_number: '',
      field: 'Company GSTIN',
      message: 'Your company GSTIN is missing. GSTR-1 needs it to work out your state.',
      severity: 'error',
    };
    const invoiceIssue: Gstr1ValidationError = {
      invoice_number: 'INV-7',
      field: 'HSN',
      message: 'HSN code is missing.',
      severity: 'error',
    };
    const render = (errors: Gstr1ValidationError[]) => renderToStaticMarkup(
      <StaticRouter location="/gstr1"><Gstr1ValidationIssues errors={errors} /></StaticRouter>,
    );

    it('shows a missing company GSTIN above the table, with a link to company settings', () => {
      const html = render([missingGstin, invoiceIssue]);
      const callout = html.indexOf('<div class="form-error" role="alert">');
      expect(callout).toBeGreaterThanOrEqual(0);
      expect(callout).toBeLessThan(html.indexOf('<table'));
      expect(html).toContain(
        '<a class="link-button link-button--tap" href="/settings/company?focus=gstin">Open company settings →</a>',
      );
      // The table keeps the invoice rows but no longer repeats the company GSTIN row.
      expect(html).toContain('INV-7');
      expect(html.slice(html.indexOf('<table'))).not.toContain('Company GSTIN');
    });

    it('hides the table and the all-clear when the company GSTIN is the only issue', () => {
      const html = render([missingGstin]);
      expect(html).toContain('Open company settings →');
      expect(html).not.toContain('<table');
      expect(html).not.toContain('No issues found');
    });

    it('keeps the all-clear when there are no issues, and invoice rows without a callout', () => {
      expect(render([])).toContain('No issues found');
      const html = render([invoiceIssue]);
      expect(html).toContain('<table');
      expect(html).not.toContain('form-error');
    });

    it('sorts errors ahead of warnings, shows count chips, and uses amber warning chips', () => {
      const b2csWarning: Gstr1ValidationError = {
        invoice_number: '',
        field: 'B2CS',
        message: 'State 27 row is negative.',
        severity: 'warning',
      };
      const hsnWarning: Gstr1ValidationError = {
        invoice_number: '',
        field: 'HSN summary',
        message: 'HSN 8471 row is negative.',
        severity: 'warning',
      };
      const html = render([b2csWarning, invoiceIssue, hsnWarning]);
      expect(html).toContain('status-chip status-chip--error">1 error to fix<');
      expect(html).toContain('status-chip status-chip--attention">2 warnings to check<');
      expect(html).not.toContain('max-height:480');
      expect(html).not.toContain('invoice-type-badge--sales');
      const errPos = html.indexOf('INV-7');
      const b2csPos = html.indexOf('State 27 row is negative.');
      const hsnPos = html.indexOf('HSN 8471 row is negative.');
      expect(errPos).toBeGreaterThan(0);
      expect(errPos).toBeLessThan(b2csPos);
      expect(b2csPos).toBeLessThan(hsnPos);
    });

    it('groups no-GSTIN warning rows into one collapsible box and keeps bad-GSTIN errors in the table', () => {
      const noGstin = (n: number): Gstr1ValidationError => ({
        invoice_number: `INV-${n}`,
        field: 'GSTIN',
        message: 'Customer has no GSTIN (will be filed as B2C)',
        severity: 'warning',
      });
      const badGstin: Gstr1ValidationError = {
        invoice_number: 'INV-BAD',
        field: 'GSTIN',
        message: 'Customer GSTIN is invalid.',
        severity: 'error',
      };
      const html = render([noGstin(1), noGstin(2), badGstin]);
      expect(html).toContain('2 bills have no customer GSTIN.');
      expect(html).toContain('They are filed as B2C sales. That is fine for walk-in customers.');
      expect(html).toContain('aria-expanded="false"');
      expect(html).toContain('Show bills');
      expect(html).toContain('INV-BAD');
      expect(html).not.toContain('INV-1');
      expect(html).not.toContain('INV-2');

      const singleOnly = render([noGstin(1)]);
      expect(singleOnly).toContain('No problems to fix.');
      expect(singleOnly).toContain('1 bill has no customer GSTIN.');
      expect(singleOnly).not.toContain('<table');
      expect(singleOnly).not.toContain('No issues found');

      const companyBadWithNoGstin: Gstr1ValidationError = {
        invoice_number: '',
        field: 'Company GSTIN',
        message: "Your company GSTIN 'ABC' is not valid. A GSTIN has 15 characters.",
        severity: 'error',
      };
      const withCompanyErr = render([companyBadWithNoGstin, noGstin(1)]);
      expect(withCompanyErr).toContain('Open company settings');
      expect(withCompanyErr).toContain('1 bill has no customer GSTIN.');
      expect(withCompanyErr).not.toContain('No problems to fix.');
    });
  });

  describe('company GSTIN callout for the exports', () => {
    it('shows the message with a link to company settings, as Validate does', () => {
      const html = renderToStaticMarkup(
        <StaticRouter location="/gstr1">
          <CompanyGstinCallout message="Your company GSTIN 'ABC' is not valid. A GSTIN has 15 characters." />
        </StaticRouter>,
      );
      expect(html).toBe(
        '<div class="form-error" role="alert">'
        + '<div>Your company GSTIN &#x27;ABC&#x27; is not valid. A GSTIN has 15 characters.</div>'
        + '<a class="link-button link-button--tap" href="/settings/company?focus=gstin">Open company settings →</a>'
        + '</div>',
      );
    });

    it('is not on the page until an export is refused', () => {
      const client = new QueryClient();
      try {
        const html = renderToStaticMarkup(
          <QueryClientProvider client={client}>
            <StaticRouter location="/gstr1"><Gstr1FilingPage /></StaticRouter>
          </QueryClientProvider>,
        );
        expect(html).not.toContain('Open company settings');
      } finally {
        client.clear();
      }
    });
  });
});
