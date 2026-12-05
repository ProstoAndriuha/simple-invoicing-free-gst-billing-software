import { forwardRef } from 'react';
import { canRetryPdf } from '../utils/pdfDownload';

type Props = {
  message: string;
  /** A retry is running: the button says so, keeps its width and focus. */
  retrying: boolean;
  onRetry: () => void;
};

/**
 * The sentence and "Try again" in the preview area. While retrying the button is `aria-disabled`
 * (not `disabled`), so keyboard focus stays on it, and it ignores clicks.
 */
const PdfLoadFailed = forwardRef<HTMLButtonElement, Props>(function PdfLoadFailed({ message, retrying, onRetry }, ref) {
  return (
    <div className="invoice-pdf-viewer__message">
      <p className="error-text">{message}</p>
      {canRetryPdf(message) ? (
        <button
          ref={ref}
          type="button"
          className="button button--ghost button--try-again"
          aria-disabled={retrying ? 'true' : undefined}
          aria-busy={retrying ? 'true' : undefined}
          onClick={() => { if (!retrying) onRetry(); }}
        >
          {retrying ? 'Trying again…' : 'Try again'}
        </button>
      ) : null}
    </div>
  );
});

export default PdfLoadFailed;
