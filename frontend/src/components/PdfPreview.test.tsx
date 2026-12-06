import { AxiosError, AxiosHeaders, type AxiosResponse } from 'axios';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PDF_DOWNLOAD_FAILED, PDF_REQUEST_TIMEOUT_MS } from '../utils/pdfDownload';
import PdfPreview, { usePdfPreview, type PdfPreviewController } from './PdfPreview';

function controller(overrides: Partial<PdfPreviewController> = {}): PdfPreviewController {
  return {
    pdfUrl: null,
    loading: false,
    error: '',
    retrying: false,
    previewFailed: false,
    canPrint: false,
    iframeRef: { current: null },
    viewerRef: { current: null },
    print: vi.fn(),
    retry: vi.fn(),
    openInNewTab: vi.fn(),
    markPreviewFailed: vi.fn(),
    ...overrides,
  };
}

describe('PdfPreview failure and retry rendering (issue 1485)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders Loading PDF preview... during initial load', () => {
    const html = renderToStaticMarkup(<PdfPreview preview={controller({ loading: true })} title="Sample bill PDF preview" />);
    expect(html).toContain('Loading PDF preview...');
    expect(html).not.toContain('invoice-pdf-viewer--message');
  });

  it('renders PdfLoadFailed with Try again and message modifier on failure', () => {
    const html = renderToStaticMarkup(
      <PdfPreview preview={controller({ error: PDF_DOWNLOAD_FAILED })} title="Sample bill PDF preview" />,
    );
    expect(html).toContain('invoice-pdf-viewer--message');
    expect(html).toContain("Couldn&#x27;t make the PDF. Check your internet and try again.");
    expect(html).toContain('>Try again</button>');
  });

  it('keeps the failure card visible with Trying again… while retrying', () => {
    const html = renderToStaticMarkup(
      <PdfPreview preview={controller({ loading: true, retrying: true, error: PDF_DOWNLOAD_FAILED })} title="Statement PDF preview" />,
    );
    expect(html).toContain('invoice-pdf-viewer--message');
    expect(html).toContain('>Trying again…</button>');
    expect(html).not.toContain('Loading PDF preview...');
  });

  it('hides Try again when the server gave a 4xx reason', () => {
    const html = renderToStaticMarkup(
      <PdfPreview preview={controller({ error: 'Ledger not found' })} title="Statement PDF preview" />,
    );
    expect(html).toContain('Ledger not found');
    expect(html).not.toContain('Try again');
  });
});

describe('usePdfPreview request timeout and error handling (issue 1485)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function runEffectForError(err: unknown) {
    vi.resetModules();
    const setError = vi.fn();
    const setLoading = vi.fn();
    const setRetrying = vi.fn();
    const setReloadKey = vi.fn();
    const onError = vi.fn();
    const effects: Array<() => unknown> = [];

    vi.doMock('react', async (importOriginal) => {
      const actual = await importOriginal<typeof import('react')>();
      let stateIdx = 0;
      return {
        ...actual,
        useEffect: (fn: () => unknown) => {
          effects.push(fn);
        },
        useRef: <T,>(initial: T) => ({ current: initial }),
        useCallback: <T,>(fn: T) => fn,
        useState: (initial: unknown) => {
          stateIdx += 1;
          if (stateIdx === 2) return [true, setLoading];
          if (stateIdx === 3) return ['', setError];
          if (stateIdx === 4) return [false, setRetrying];
          if (stateIdx === 5) return [0, setReloadKey];
          return [initial, vi.fn()];
        },
      };
    });

    const getSpy = vi.fn().mockRejectedValue(err);
    vi.doMock('../api/client', () => ({
      default: { get: getSpy },
      getApiErrorMessage: vi.fn((_e: unknown, fallback: string) => fallback),
      getBlobErrorMessage: async (error: AxiosError<Blob>, fallback: string) => {
        const text = await error.response?.data?.text();
        try {
          const parsed = text ? (JSON.parse(text) as { detail?: string }) : null;
          return parsed?.detail || fallback;
        } catch {
          return fallback;
        }
      },
    }));

    const { usePdfPreview: freshHook } = await import('./PdfPreview');
    const ctrl = freshHook({ path: '/company/invoice-design/preview', onError });
    // effects[1] is the fetch effect (effects[0] syncs onErrorRef).
    await effects[1]();
    await new Promise((r) => setTimeout(r, 0));
    return { ctrl, getSpy, setError, setLoading, setRetrying, setReloadKey, onError };
  }

  it.each([
    ['timeout', new AxiosError('timeout of 30000ms exceeded', 'ECONNABORTED', { headers: new AxiosHeaders() })],
    ['offline', new AxiosError('Network Error', 'ERR_NETWORK', { headers: new AxiosHeaders() })],
    [
      '500',
      new AxiosError(
        'Request failed with status code 500',
        'ERR_BAD_RESPONSE',
        { headers: new AxiosHeaders() },
        null,
        { data: new Blob(['<html>error</html>'], { type: 'text/html' }), status: 500, statusText: '', headers: {}, config: { headers: new AxiosHeaders() } } as AxiosResponse,
      ),
    ],
  ])('uses 30s timeout and passes friendly message on %s', async (_label, err) => {
    const { getSpy, setError, onError } = await runEffectForError(err);
    expect(getSpy).toHaveBeenCalledWith(
      '/company/invoice-design/preview',
      expect.objectContaining({
        responseType: 'blob',
        timeout: PDF_REQUEST_TIMEOUT_MS,
      }),
    );
    expect(setError).toHaveBeenCalledWith(PDF_DOWNLOAD_FAILED);
    expect(onError).toHaveBeenCalledWith(PDF_DOWNLOAD_FAILED);
  });

  it('keeps a readable 4xx server reason and triggers reload on retry()', async () => {
    const err = new AxiosError(
      'Request failed with status code 404',
      'ERR_BAD_RESPONSE',
      { headers: new AxiosHeaders() },
      null,
      { data: new Blob([JSON.stringify({ detail: 'Statement not found' })], { type: 'application/json' }), status: 404, statusText: '', headers: {}, config: { headers: new AxiosHeaders() } } as AxiosResponse,
    );
    const { ctrl, setError, onError, setRetrying, setReloadKey } = await runEffectForError(err);
    expect(setError).toHaveBeenCalledWith('Statement not found');
    expect(onError).toHaveBeenCalledWith('Statement not found');

    ctrl.retry();
    expect(setRetrying).toHaveBeenCalledWith(true);
    expect(setReloadKey).toHaveBeenCalledTimes(1);
  });

  it('exposes PDF_REQUEST_TIMEOUT_MS as 30000 and imports usePdfPreview cleanly', () => {
    expect(PDF_REQUEST_TIMEOUT_MS).toBe(30000);
    expect(typeof usePdfPreview).toBe('function');
  });
});
