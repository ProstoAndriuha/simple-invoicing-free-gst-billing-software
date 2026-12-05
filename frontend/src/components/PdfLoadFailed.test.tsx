import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PDF_DOWNLOAD_FAILED, canRetryPdf } from '../utils/pdfDownload';
import PdfLoadFailed from './PdfLoadFailed';

const render = (message: string, retrying: boolean) =>
  renderToStaticMarkup(<PdfLoadFailed message={message} retrying={retrying} onRetry={() => {}} />);

describe('PdfLoadFailed', () => {
  it('offers Try again under the sentence', () => {
    const html = render(PDF_DOWNLOAD_FAILED, false);
    expect(html).toContain('Couldn&#x27;t make the PDF. Check your internet and try again.');
    expect(html).toContain('>Try again</button>');
    expect(html).not.toContain('aria-disabled');
  });

  it('keeps the same button while retrying: aria-disabled and aria-busy, never disabled, new label', () => {
    const html = render(PDF_DOWNLOAD_FAILED, true);
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('>Trying again…</button>');
    expect(html).not.toMatch(/\sdisabled(=|\s|>)/);
  });

  it('hides Try again when the server gave a reason', () => {
    expect(canRetryPdf('Invoice not found')).toBe(false);
    expect(render('Invoice not found', false)).not.toContain('Try again');
    expect(canRetryPdf(PDF_DOWNLOAD_FAILED)).toBe(true);
  });
});
