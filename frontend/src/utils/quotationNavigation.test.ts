import { expect, it } from 'vitest';
import { shouldResetQuotationEntry } from './quotationNavigation';

it.each([
  ['old', 'new', 'PUSH', '', true],
  ['old', 'new', 'REPLACE', '', true],
  ['old', 'new', 'POP', '', false],
  ['same', 'same', 'PUSH', '', false],
  ['old', 'new', 'PUSH', 'new=quotation', false],
  ['old', 'new', 'PUSH', 'new=proforma', false],
  ['old', 'new', 'PUSH', 'edit_quotation=42', false],
] as const)('navigation %s → %s %s ?%s resets restriction: %s', (previous, current, action, query, expected) => {
  expect(shouldResetQuotationEntry(previous, current, action, new URLSearchParams(query), true, false)).toBe(expected);
});

it.each(['quotation', 'proforma'])('preserves marked %s cleanup', () => {
  expect(shouldResetQuotationEntry('old', 'new', 'REPLACE', new URLSearchParams(), true, false, { keepQuoteEntry: true })).toBe(false);
});

it.each([
  ['saved quotation sidebar', true, true, ''],
  ['saved proforma sidebar', true, true, ''],
  ['saved sales edit on POP', false, true, 'edit=42'],
  ['saved purchase sidebar', false, true, ''],
  ['purchase draft sidebar', false, false, ''],
  ['duplicate purchase loading', false, false, 'duplicate=42'],
  ['duplicate purchase URL cleanup', false, false, ''],
  ['purchase edit URL cleanup', false, false, ''],
] as const)('preserves %s', (_case, openedAsQuote, locked, query) => {
  expect(shouldResetQuotationEntry('old', 'new', 'REPLACE', new URLSearchParams(query), openedAsQuote, locked)).toBe(false);
});

it.each(['PUSH', 'REPLACE', 'POP'])('keeps marked URL cleanup and locked edits on %s', (action) => {
  const params = new URLSearchParams();
  expect(shouldResetQuotationEntry('before', 'cleanup', action, params, true, false, { keepQuoteEntry: true })).toBe(false);
  expect(shouldResetQuotationEntry('cleanup', 'sidebar', action, params, true, true)).toBe(false);
});

it('resets an unsaved offer once, without replaying it after type initialization', () => {
  const params = new URLSearchParams();
  expect(shouldResetQuotationEntry('entry', 'cleanup', 'REPLACE', params, true, false, { keepQuoteEntry: true })).toBe(false);
  expect(shouldResetQuotationEntry('cleanup', 'sidebar', 'REPLACE', params, true, false)).toBe(true);
  expect(shouldResetQuotationEntry('sidebar', 'sidebar', 'REPLACE', params, false, false)).toBe(false);
  expect(shouldResetQuotationEntry('sidebar', 'back', 'POP', params, false, false)).toBe(false);
});
it('does not replay a locked navigation after editing ends', () => {
  const params = new URLSearchParams();
  expect(shouldResetQuotationEntry('old', 'new', 'REPLACE', params, true, true)).toBe(false);
  expect(shouldResetQuotationEntry('new', 'new', 'REPLACE', params, true, false)).toBe(false);
});
