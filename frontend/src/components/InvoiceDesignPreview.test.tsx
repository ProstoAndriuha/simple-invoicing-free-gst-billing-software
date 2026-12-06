import { AxiosError, AxiosHeaders } from 'axios';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InvoiceDesignChoice } from '../types/api';
import type { PreviewAction } from './PreviewToolbar';
import { PDF_BUSY_LABEL, PDF_BUSY_TITLE, PDF_DOWNLOAD_FAILED, PDF_REQUEST_TIMEOUT_MS } from '../utils/pdfDownload';
import { EMPTY_TEXT_STYLES } from '../utils/invoiceTextStyles';

const choice: InvoiceDesignChoice = {
  invoice_design: 'classic',
  invoice_accent: 'blue',
  invoice_logo_position: 'left',
  invoice_text_styles: EMPTY_TEXT_STYLES,
};

let capturedSecondary: PreviewAction[] = [];
let mockPreviewState = {
  pdfUrl: 'blob:sample-preview' as string | null,
  loading: false,
  error: '',
  previewFailed: false,
  canPrint: true,
  iframeRef: { current: null },
  print: vi.fn(),
  openInNewTab: vi.fn(),
  markPreviewFailed: vi.fn(),
};

vi.mock('./PreviewToolbar', () => ({
  default: (props: { secondary?: PreviewAction[] }) => {
    capturedSecondary = props.secondary ?? [];
    return null;
  },
}));

vi.mock('./PdfPreview', () => ({
  default: () => null,
  usePdfPreview: () => mockPreviewState,
}));

const apiGetMock = vi.hoisted(() => vi.fn());
vi.mock('../api/client', () => ({
  default: { get: apiGetMock },
  getApiErrorMessage: vi.fn((_e: unknown, fallback: string) => fallback),
  getBlobErrorMessage: vi.fn((_e: unknown, fallback: string) => fallback),
}));

import InvoiceDesignPreview from './InvoiceDesignPreview';

describe('InvoiceDesignPreview download feedback (issue 1468)', () => {
  const clickSpy = vi.fn();
  const createdLinks: Array<{ href: string; download: string; click: () => void }> = [];

  beforeEach(() => {
    capturedSecondary = [];
    apiGetMock.mockReset();
    clickSpy.mockReset();
    createdLinks.length = 0;
    mockPreviewState = {
      ...mockPreviewState,
      pdfUrl: 'blob:sample-preview',
      loading: false,
    };

    vi.stubGlobal('document', {
      createElement: () => {
        const el = { href: '', download: '', click: clickSpy };
        createdLinks.push(el);
        return el;
      },
    });
    vi.stubGlobal('window', {
      URL: {
        createObjectURL: vi.fn(() => 'blob:downloaded-sample'),
        revokeObjectURL: vi.fn(),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('wires busy label and title onto the Download toolbar action', () => {
    renderToStaticMarkup(<InvoiceDesignPreview choice={choice} onClose={() => {}} />);
    const download = capturedSecondary.find((a) => a.label === 'Download');
    expect(download).toBeDefined();
    expect(download?.busyLabel).toBe(PDF_BUSY_LABEL);
    expect(download?.busyTitle).toBe(PDF_BUSY_TITLE);
    expect(download?.busy).toBe(false);
  });

  it('saves the ready preview PDF without a second network request and reports success', async () => {
    const onSuccess = vi.fn();
    renderToStaticMarkup(<InvoiceDesignPreview choice={choice} onClose={() => {}} onSuccess={onSuccess} />);
    const download = capturedSecondary.find((a) => a.label === 'Download')!;
    await download.onClick();

    expect(apiGetMock).not.toHaveBeenCalled();
    expect(createdLinks[0]).toMatchObject({ href: 'blob:sample-preview', download: 'sample-bill.pdf' });
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledWith('sample-bill.pdf downloaded. Check your Downloads.');
  });

  it('fetches with 30s timeout when preview is not ready, saves sample-bill.pdf, and reports success', async () => {
    mockPreviewState = { ...mockPreviewState, pdfUrl: null, loading: true };
    apiGetMock.mockResolvedValue({ data: new Blob(['%PDF-1.4']) });
    const onSuccess = vi.fn();

    renderToStaticMarkup(<InvoiceDesignPreview choice={choice} onClose={() => {}} onSuccess={onSuccess} />);
    const download = capturedSecondary.find((a) => a.label === 'Download')!;
    download.onClick();
    download.onClick();
    await new Promise((r) => setTimeout(r, 0));

    expect(apiGetMock).toHaveBeenCalledTimes(1);
    expect(apiGetMock).toHaveBeenCalledWith(
      '/company/invoice-design/preview',
      expect.objectContaining({
        responseType: 'blob',
        timeout: PDF_REQUEST_TIMEOUT_MS,
      }),
    );
    expect(createdLinks[0]?.download).toBe('sample-bill.pdf');
    expect(onSuccess).toHaveBeenCalledWith('sample-bill.pdf downloaded. Check your Downloads.');
  });

  it('reports the plain failure sentence on network error so the user can retry', async () => {
    mockPreviewState = { ...mockPreviewState, pdfUrl: null, loading: false };
    apiGetMock.mockRejectedValue(new AxiosError('Network Error', 'ERR_NETWORK', { headers: new AxiosHeaders() }));
    const onError = vi.fn();
    const onSuccess = vi.fn();

    renderToStaticMarkup(<InvoiceDesignPreview choice={choice} onClose={() => {}} onSuccess={onSuccess} onError={onError} />);
    const download = capturedSecondary.find((a) => a.label === 'Download')!;
    download.onClick();
    await new Promise((r) => setTimeout(r, 0));

    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(PDF_DOWNLOAD_FAILED);
  });
});
