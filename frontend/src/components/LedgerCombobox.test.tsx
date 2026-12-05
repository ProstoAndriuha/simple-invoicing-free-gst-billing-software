import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import LedgerCombobox from './LedgerCombobox';

const noop = () => undefined;

describe('LedgerCombobox with no ledgers', () => {
  it('is disabled by default, as the other pickers expect', () => {
    const html = renderToString(<LedgerCombobox id="x" ledgers={[]} value="" onChange={noop} required />);
    expect(html).toContain('disabled=""');
    expect(html).toContain('No ledgers available');
  });

  it('stays enabled when asked, so the required check can stop the form', () => {
    const html = renderToString(
      <LedgerCombobox id="x" ledgers={[]} value="" onChange={noop} required keepEnabledWhenEmpty emptyPlaceholder="Type your customer’s name" />,
    );
    expect(html).not.toContain('disabled=""');
    expect(html).toContain('placeholder="Type your customer’s name"');
    expect(html).toContain('data-focus-on-error="true"');
  });
});

describe('LedgerCombobox create option wiring', () => {
  it('renders closed and quiet until the user types, with or without onCreateNew', () => {
    const html = renderToString(<LedgerCombobox id="x" ledgers={[]} value="" onChange={noop} onCreateNew={noop} noun="customer" emptyHint="Type a name to add your first customer" keepEnabledWhenEmpty />);
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('Add new customer');
    expect(html).not.toContain('Type a name to add your first customer');
  });
});

/* No DOM here, so the wiring of the blur is read from the source. The rules are in utils/typedLedgerMatch.test.ts (blurAction). */
describe('LedgerCombobox blur wiring', () => {
  const box = readFileSync(fileURLToPath(new URL('./LedgerCombobox.tsx', import.meta.url)), 'utf8');
  const blur = box.slice(box.indexOf('function handleBlur()'), box.indexOf('function handleFocus()'));

  it('matches only the page ledgers on blur, never the server results', () => {
    expect(blur).toContain('blurAction(query,');
    expect(blur).toMatch(/, ledgers\);/);
    expect(blur).not.toContain('serverResults');
  });

  it('runs the blur check also when a ledger is already picked, and puts its label back when the text is not one name', () => {
    expect(blur).not.toMatch(/if \(value &&? ?selectedLedger\)/);
    expect(blur).toContain("action.kind === 'restore'");
    expect(blur).toContain('setQuery(formatLedgerLabel(selectedLedger as Ledger))');
    expect(blur).toContain("onTextChange?.('')");
  });

  it('leaves the text to the blur while the input has focus, so a mouse click on Create invoice decides like Tab', () => {
    const outside = box.slice(box.indexOf('function handleOutside'), box.indexOf("document.addEventListener('mousedown'"));
    expect(outside).toContain('outsideMouseDownAction(document.activeElement === inputRef.current)');
    expect(outside.indexOf("=== 'close-only') return;")).toBeGreaterThan(-1);
    expect(outside.indexOf("=== 'close-only') return;")).toBeLessThan(outside.indexOf('setQuery(formatLedgerLabel(l))'));
  });

  it('does nothing on blur for a picked server row that is not in the page ledgers', () => {
    expect(blur).toContain('if (value && !selectedLedger) return;');
    expect(blur.indexOf('if (value && !selectedLedger) return;')).toBeLessThan(blur.indexOf('blurAction('));
  });

  it('tells the page the typed text is gone when Escape or an outside click puts the label back', () => {
    expect(box.match(/setQuery\(formatLedgerLabel\(l\)\); setTyped\(false\); onTextChange\?\.\(''\);/g)).toHaveLength(2);
  });
});

/* #1373, Vikram's must 1: the pick on blur can move the button being pressed, so a page can hold it until the press ends. */
describe('LedgerCombobox held pick on blur', () => {
  const box = readFileSync(fileURLToPath(new URL('./LedgerCombobox.tsx', import.meta.url)), 'utf8');
  const blur = box.slice(box.indexOf('function handleBlur()'), box.indexOf('function handleFocus()'));
  const select = blur.slice(blur.indexOf("action.kind === 'select'"), blur.indexOf("action.kind === 'restore'"));

  it('picks at once when the page gives no deferLeave (the other pages)', () => {
    expect(select).toContain('if (!deferLeave) { handleSelect(action.ledger); return; }');
  });

  it('runs the pick through deferLeave, checking the box as it is then against the blur', () => {
    expect(select).toContain('const at = { query, value };');
    expect(select).toContain('deferLeave(() => { if (deferredPickStillDue(at, latest.current)) latest.current.select(ledger); });');
    expect(box).toContain('useEffect(() => { latest.current = { query, value, select: handleSelect }; });');
  });

  it('never holds putting a picked label back, or handing typed text to the page', () => {
    const rest = blur.slice(blur.indexOf("action.kind === 'restore'"));
    expect(rest).not.toContain('deferLeave');
    expect(rest).toContain('setQuery(formatLedgerLabel(selectedLedger as Ledger))');
  });
});
