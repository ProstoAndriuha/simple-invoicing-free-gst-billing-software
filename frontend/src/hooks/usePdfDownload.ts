import { useCallback, useEffect, useRef, useState } from 'react';
import { beginOnce, pdfDownloadErrorMessage, pdfDownloadedMessage, saveFromUrl } from '../utils/pdfDownload';

type Options = {
  fileName: string;
  /** The PDF the preview already shows, if it is ready. Downloading it needs no second request. */
  readyUrl: string | null;
  /** Makes the PDF for the current copies and paper size. */
  fetchBlob: () => Promise<Blob>;
  onSuccess?: (message: string) => void;
  onError?: (message: string) => void;
};

/**
 * The Download button of a preview. While the server makes the PDF the button is busy and
 * further taps do nothing; when it is done a toast says where the file went. If the
 * preview already holds the PDF, it is saved at once with no new request. If the preview
 * is closed meanwhile, nothing is saved and no toast shows.
 */
export function usePdfDownload({ fileName, readyUrl, fetchBlob, onSuccess, onError }: Options) {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const download = useCallback(async () => {
    if (!beginOnce(running)) return;

    if (readyUrl) {
      // Not revoked: the preview still shows it.
      saveFromUrl(readyUrl, fileName);
      running.current = false;
      onSuccess?.(pdfDownloadedMessage(fileName));
      return;
    }

    setBusy(true);
    try {
      const blob = await fetchBlob();
      if (!mounted.current) return;
      const url = window.URL.createObjectURL(blob);
      saveFromUrl(url, fileName);
      window.URL.revokeObjectURL(url);
      onSuccess?.(pdfDownloadedMessage(fileName));
    } catch (err) {
      const message = await pdfDownloadErrorMessage(err);
      if (mounted.current) onError?.(message);
    } finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [fileName, readyUrl, fetchBlob, onSuccess, onError]);

  return { busy, download };
}
