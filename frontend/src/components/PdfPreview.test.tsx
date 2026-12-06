import { AxiosError, AxiosHeaders, type AxiosResponse } from 'axios';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PDF_DOWNLOAD_FAILED, PDF_REQUEST_TIMEOUT_MS } from '../utils/pdfDownload';
import type { PdfPreviewParams } from './PdfPreview';

/**
 * Minimal React hook runner for Node (Vitest runs without jsdom in this repo).
 * Preserves hook slots across re-renders without relying on fragile hardcoded indices,
 * runs effects whose dependency arrays changed, and executes cleanups on re-run/unmount.
 */
async function mountPdfPreviewHarness(options: {
  path: string;
  initialParams?: PdfPreviewParams;
  downloadTitle: string;
  onError?: (message: string) => void;
  apiGet: ReturnType<typeof vi.fn>;
}) {
  vi.resetModules();

  const downloadFocus = vi.fn();
  const downloadBtn = { focus: downloadFocus };
  const modalPanel = {
    querySelector: (selector: string) => (selector.includes(options.downloadTitle) ? downloadBtn : null),
  };
  const viewerDiv = {
    closest: (selector: string) => (selector === '.modal-panel' ? modalPanel : null),
  };

  vi.stubGlobal('window', {
    URL: {
      createObjectURL: vi.fn(() => 'blob:mock-pdf'),
      revokeObjectURL: vi.fn(),
    },
    open: vi.fn(),
  });

  vi.doMock('../api/client', () => ({
    default: { get: options.apiGet },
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

  const states: unknown[] = [];
  const refs: Array<{ current: unknown }> = [];
  const effects: Array<{ deps: unknown[] | undefined; cleanup?: () => void }> = [];
  let pendingEffects: Array<{ index: number; fn: () => void | (() => void) }> = [];
  let hookPos = 0;

  let currentParams = options.initialParams;
  let lastController!: ReturnType<typeof import('./PdfPreview').usePdfPreview>;
  let PdfPreviewComponent!: typeof import('./PdfPreview').default;
  let usePdfPreview!: typeof import('./PdfPreview').usePdfPreview;

  function RenderHarness() {
    hookPos = 0;
    pendingEffects = [];
    lastController = usePdfPreview({
      path: options.path,
      params: currentParams,
      onError: options.onError,
    });
    // Attach the viewerRef just like the mounted DOM div would.
    if (!lastController.viewerRef.current) {
      lastController.viewerRef.current = viewerDiv as unknown as HTMLDivElement;
    }
    for (const item of pendingEffects) {
      effects[item.index]?.cleanup?.();
      const cleanup = item.fn();
      effects[item.index] = {
        ...effects[item.index],
        cleanup: typeof cleanup === 'function' ? cleanup : undefined,
      };
    }
  }

  vi.doMock('react', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react')>();
    return {
      ...actual,
      useState: <T,>(initial: T | (() => T)) => {
        const idx = hookPos++;
        if (!(idx in states)) {
          states[idx] = typeof initial === 'function' ? (initial as () => T)() : initial;
        }
        const setState = (next: T | ((prev: T) => T)) => {
          states[idx] = typeof next === 'function' ? (next as (prev: T) => T)(states[idx] as T) : next;
          RenderHarness();
        };
        return [states[idx] as T, setState] as const;
      },
      useRef: <T,>(initial: T) => {
        const idx = hookPos++;
        if (!(idx in refs)) {
          refs[idx] = { current: initial };
        }
        return refs[idx] as { current: T };
      },
      useCallback: <T extends (...args: never[]) => unknown>(fn: T) => fn,
      useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
        const idx = hookPos++;
        const prev = effects[idx];
        const changed =
          !prev ||
          !deps ||
          !prev.deps ||
          deps.length !== prev.deps.length ||
          deps.some((dep, i) => !Object.is(dep, prev.deps![i]));
        if (changed) {
          effects[idx] = { deps, cleanup: prev?.cleanup };
          pendingEffects.push({ index: idx, fn });
        }
      },
    };
  });

  const mod = await import('./PdfPreview');
  PdfPreviewComponent = mod.default;
  usePdfPreview = mod.usePdfPreview;

  RenderHarness();

  return {
    get controller() {
      return lastController;
    },
    html: () => renderToStaticMarkup(<PdfPreviewComponent preview={lastController} title="PDF preview" />),
    setParams: (nextParams: PdfPreviewParams) => {
      currentParams = nextParams;
      RenderHarness();
    },
    flush: async () => {
      await new Promise((r) => setTimeout(r, 0));
      await new Promise((r) => setTimeout(r, 0));
    },
    downloadFocus,
    unmount: () => {
      for (const eff of effects) eff?.cleanup?.();
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('PdfPreview retry, focus, and timeout behavior (issue 1485)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('retries after timeout/offline failure, keeps error visible while retrying, and focuses Download on success', async () => {
    const first = deferred<{ data: Blob }>();
    const second = deferred<{ data: Blob }>();
    const apiGet = vi.fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const onError = vi.fn();

    const harness = await mountPdfPreviewHarness({
      path: '/company/invoice-design/preview',
      downloadTitle: 'Download sample bill PDF',
      onError,
      apiGet,
    });

    expect(harness.html()).toContain('Loading PDF preview...');
    expect(apiGet).toHaveBeenCalledWith(
      '/company/invoice-design/preview',
      expect.objectContaining({ responseType: 'blob', timeout: PDF_REQUEST_TIMEOUT_MS }),
    );

    first.reject(new AxiosError('timeout of 30000ms exceeded', 'ECONNABORTED', { headers: new AxiosHeaders() }));
    await harness.flush();

    expect(onError).toHaveBeenCalledWith(PDF_DOWNLOAD_FAILED);
    expect(harness.html()).toContain('invoice-pdf-viewer--message');
    expect(harness.html()).toContain("Couldn&#x27;t make the PDF. Check your internet and try again.");
    expect(harness.html()).toContain('>Try again</button>');
    expect(harness.downloadFocus).not.toHaveBeenCalled();

    // Trigger retry: second request is in-flight, error card stays visible with Trying again…
    harness.controller.retry();
    expect(apiGet).toHaveBeenCalledTimes(2);
    const retryingHtml = harness.html();
    expect(retryingHtml).toContain('invoice-pdf-viewer--message');
    expect(retryingHtml).toContain('>Trying again…</button>');
    expect(retryingHtml).not.toContain('Loading PDF preview...');

    // Retry succeeds -> renders iframe and moves focus to Download
    second.resolve({ data: new Blob(['%PDF-1.4']) });
    await harness.flush();

    const successHtml = harness.html();
    expect(successHtml).toContain('<iframe');
    expect(successHtml).not.toContain('Try again');
    expect(harness.downloadFocus).toHaveBeenCalledTimes(1);
    harness.unmount();
  });

  it('clears pending Download focus when retry fails so a later param change does not steal focus', async () => {
    const first = deferred<{ data: Blob }>();
    const retryReq = deferred<{ data: Blob }>();
    const paramChangeReq = deferred<{ data: Blob }>();
    const apiGet = vi.fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(retryReq.promise)
      .mockReturnValueOnce(paramChangeReq.promise);
    const onError = vi.fn();

    const harness = await mountPdfPreviewHarness({
      path: '/ledgers/1/statement/pdf',
      initialParams: { from_date: '2026-04-01', to_date: '2026-04-30' },
      downloadTitle: 'Download statement PDF',
      onError,
      apiGet,
    });

    first.reject(new AxiosError('Network Error', 'ERR_NETWORK', { headers: new AxiosHeaders() }));
    await harness.flush();

    harness.controller.retry();
    const server500 = new AxiosError(
      'Request failed with status code 500',
      'ERR_BAD_RESPONSE',
      { headers: new AxiosHeaders() },
      null,
      { data: new Blob(['<html>err</html>'], { type: 'text/html' }), status: 500, statusText: '', headers: {}, config: { headers: new AxiosHeaders() } } as AxiosResponse,
    );
    retryReq.reject(server500);
    await harness.flush();

    // Failed retry leaves error card up and does NOT focus Download
    expect(harness.html()).toContain('>Try again</button>');
    expect(harness.downloadFocus).not.toHaveBeenCalled();

    // Now the user changes period params and that new load succeeds: focus must NOT jump to Download!
    harness.setParams({ from_date: '2026-05-01', to_date: '2026-05-31' });
    paramChangeReq.resolve({ data: new Blob(['%PDF-1.4']) });
    await harness.flush();

    expect(harness.html()).toContain('<iframe');
    expect(harness.downloadFocus).not.toHaveBeenCalled();
    harness.unmount();
  });

  it('shows a readable 4xx server reason without Try again', async () => {
    const err = new AxiosError(
      'Request failed with status code 404',
      'ERR_BAD_RESPONSE',
      { headers: new AxiosHeaders() },
      null,
      { data: new Blob([JSON.stringify({ detail: 'Statement not found' })], { type: 'application/json' }), status: 404, statusText: '', headers: {}, config: { headers: new AxiosHeaders() } } as AxiosResponse,
    );
    const apiGet = vi.fn().mockRejectedValueOnce(err);
    const onError = vi.fn();

    const harness = await mountPdfPreviewHarness({
      path: '/ledgers/1/statement/pdf',
      downloadTitle: 'Download statement PDF',
      onError,
      apiGet,
    });
    await harness.flush();

    const html = harness.html();
    expect(html).toContain('Statement not found');
    expect(html).not.toContain('Try again');
    expect(onError).toHaveBeenCalledWith('Statement not found');
    harness.unmount();
  });
});
