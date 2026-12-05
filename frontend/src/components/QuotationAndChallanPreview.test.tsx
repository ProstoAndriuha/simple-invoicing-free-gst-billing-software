import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { DeliveryChallan, Quotation } from '../types/api';
import DeliveryChallanPreview from './DeliveryChallanPreview';
import QuotationPreview from './QuotationPreview';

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

vi.mock('../api/quotationPdf', () => ({
  fetchQuotationPdf: vi.fn(() => Promise.resolve(new Blob())),
}));

vi.mock('../features/deliveryChallans/api', () => ({
  fetchDeliveryChallanPdf: vi.fn(() => Promise.resolve(new Blob())),
}));

describe('QuotationPreview and DeliveryChallanPreview retry support', () => {
  it.each([
    ['quotation', 'Download quotation PDF'],
    ['proforma', 'Download proforma invoice PDF'],
  ] as const)('renders QuotationPreview (%s) with expected Download title and loading state', (documentType, downloadTitle) => {
    const quotation = {
      id: 1,
      quotation_number: 'QTN-0001',
      document_type: documentType,
      status: 'open',
    } as Quotation;

    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <QuotationPreview quotation={quotation} onClose={() => {}} />
      </QueryClientProvider>,
    );
    expect(html).toContain(`title="${downloadTitle}"`);
    expect(html).toContain('Loading PDF preview...');
  });

  it('renders DeliveryChallanPreview with expected Download title and loading state', () => {
    const challan = {
      id: 2,
      challan_number: 'DC-0001',
      status: 'open',
    } as DeliveryChallan;

    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <DeliveryChallanPreview challan={challan} onClose={() => {}} />
      </QueryClientProvider>,
    );
    expect(html).toContain('title="Download delivery challan PDF"');
    expect(html).toContain('Loading PDF preview...');
  });

  it.each(['QuotationPreview.tsx', 'DeliveryChallanPreview.tsx'])('%s uses PdfLoadFailed and resets focusDownloadRef on error', (fileName) => {
    const source = readFileSync(resolve(__dirname, fileName), 'utf8');
    expect(source).toContain('<PdfLoadFailed message={pdfError} retrying={retrying} onRetry={handleRetry} />');
    expect(source).toContain('loadingPdf && !retrying');
    expect(source).toContain('focusDownloadRef.current = false');
  });
});
