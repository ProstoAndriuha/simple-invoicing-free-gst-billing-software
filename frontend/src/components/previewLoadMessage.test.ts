import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import api from '../api/client';
import { fetchQuotationPdf } from '../api/quotationPdf';
import { fetchDeliveryChallanPdf } from '../features/deliveryChallans/api';
import { PDF_DOWNLOAD_FAILED, pdfDownloadErrorMessage } from '../utils/pdfDownload';

// The quotation and challan previews load with the PDF_DOWNLOAD_FAILED fallback and show
// pdfDownloadErrorMessage(err) in the grey area and the toast (#1392).
const config = { headers: {} } as InternalAxiosRequestConfig;
const answer = (status: number, body: string, type: string) => new AxiosError(
  `Request failed with status code ${status}`, 'ERR_BAD_RESPONSE', config, null,
  { data: new Blob([body], { type }), status, statusText: '', headers: {}, config } as AxiosResponse,
);

const loaders = {
  quotation: () => fetchQuotationPdf(7, PDF_DOWNLOAD_FAILED),
  challan: () => fetchDeliveryChallanPdf(7, 1, PDF_DOWNLOAD_FAILED),
};

async function shown(load: () => Promise<Blob>) {
  try {
    await load();
  } catch (err) {
    return pdfDownloadErrorMessage(err);
  }
  throw new Error('expected the load to fail');
}

describe.each(Object.entries(loaders))('%s preview load message', (_name, load) => {
  afterEach(() => vi.restoreAllMocks());

  it('says the plain sentence when offline', async () => {
    vi.spyOn(api, 'get').mockRejectedValue(new AxiosError('Network Error', 'ERR_NETWORK', config));
    await expect(shown(load)).resolves.toBe(PDF_DOWNLOAD_FAILED);
  });

  it('says the plain sentence when the wait ran out', async () => {
    vi.spyOn(api, 'get').mockRejectedValue(new AxiosError('timeout of 30000ms exceeded', 'ECONNABORTED', config));
    await expect(shown(load)).resolves.toBe(PDF_DOWNLOAD_FAILED);
  });

  it('says the plain sentence for a 5xx, with or without a message', async () => {
    vi.spyOn(api, 'get').mockRejectedValue(answer(502, JSON.stringify({ detail: 'upstream connect error' }), 'application/json'));
    await expect(shown(load)).resolves.toBe(PDF_DOWNLOAD_FAILED);
    vi.spyOn(api, 'get').mockRejectedValue(answer(500, '<html>', 'text/html'));
    await expect(shown(load)).resolves.toBe(PDF_DOWNLOAD_FAILED);
  });

  it('keeps the reason of a 4xx, and says the sentence for an unreadable 4xx', async () => {
    vi.spyOn(api, 'get').mockRejectedValue(answer(404, JSON.stringify({ detail: 'Not found' }), 'application/json'));
    await expect(shown(load)).resolves.toBe('Not found');
    vi.spyOn(api, 'get').mockRejectedValue(answer(400, '<html>', 'text/html'));
    await expect(shown(load)).resolves.toBe(PDF_DOWNLOAD_FAILED);
  });
});
