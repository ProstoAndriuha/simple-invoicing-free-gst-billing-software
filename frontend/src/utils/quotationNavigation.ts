import { opensQuotationComposer } from './getStarted';

/** Genuine navigation resets only unsaved quotation entry; edits and other drafts keep their type. */
export function shouldResetQuotationEntry(
  previousKey: string,
  currentKey: string,
  action: string,
  params: URLSearchParams,
  openedAsQuote: boolean,
  composerLocked: boolean,
  state?: unknown,
): boolean {
  const keepQuoteEntry = state !== null && typeof state === 'object'
    && 'keepQuoteEntry' in state && state.keepQuoteEntry === true;
  return openedAsQuote && !composerLocked && previousKey !== currentKey && action !== 'POP' && !keepQuoteEntry && !opensQuotationComposer(params);
}
