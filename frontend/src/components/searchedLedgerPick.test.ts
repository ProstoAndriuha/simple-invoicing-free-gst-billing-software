import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isInterstatePlaceOfSupply, resolvePlaceOfSupply } from '../utils/gstStates';
import { withLedger } from '../utils/typedLedgerMatch';

/* #1351. The tests run without a DOM, so the wiring is read from the source. */
const source = (file: string) => readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8');
const box = source('./LedgerCombobox.tsx');
const composer = source('../pages/invoices/InvoicesPageView.tsx');
const modal = source('./CreateInvoiceModal.tsx');
const challan = source('../pages/DeliveryChallanFormPage.tsx');
const ledgerView = source('../pages/LedgerViewPage.tsx');

describe('a customer found only by the server search (#1351)', () => {
  it('LedgerCombobox hands the picked ledger to the page, not only its id', () => {
    expect(box).toContain('onChange: (ledgerId: string, ledger?: Ledger) => void;');
    const select = box.slice(box.indexOf('function handleSelect('), box.indexOf('useEffect(() => { latest.current'));
    expect(select).toContain('onChange(String(ledger.id), ledger);');
  });

  it('the composer adds the picked ledger to its list before it reads its GSTIN', () => {
    expect(composer).toContain('onChange={(ledgerId, ledger) => (ledger ? pickCustomer(ledger) : setSelectedLedgerId(ledgerId))}');
    const pick = composer.slice(composer.indexOf('function pickCustomer('), composer.indexOf('async function checkTypedCustomer'));
    expect(pick).toContain('setLedgers((current) => withLedger(current, ledger))');
  });

  it('the Create invoice window keeps the picked ledger in its list', () => {
    const change = modal.slice(modal.indexOf('onChange={(ledgerId, ledger) =>'), modal.indexOf('required\n                    disabled={!!preselectedLedgerId}'));
    expect(change).toContain('setLedgers((current) => withLedger(current, ledger))');
    expect(change).toContain('setSelectedLedgerId(ledgerId)');
  });

  it('the delivery challan form keeps the picked ledger in the list it reads the customer from', () => {
    expect(challan).toContain('const [searchedLedgers, setSearchedLedgers] = useState<Ledger[]>([]);');
    expect(challan).toContain('setSearchedLedgers((current) => withLedger(current, ledger))');
    expect(challan).toMatch(/const selectedLedger = ledgers\.find/);
    expect(challan.indexOf('const ledgers = useMemo')).toBeLessThan(challan.indexOf('const selectedLedger = ledgers.find'));
  });

  it('a ledger with its own GSTIN gives its own state and IGST, where a missing one fell back to the business state', () => {
    const company = '27ABCDE1234F1Z0';
    const searched = '29ABCDE1234F1Z5';
    expect(resolvePlaceOfSupply(null, '900', company, undefined)).toBe('27');
    expect(isInterstatePlaceOfSupply(resolvePlaceOfSupply(null, '900', company, undefined), company)).toBe(false);
    expect(resolvePlaceOfSupply(null, '900', company, searched)).toBe('29');
    expect(isInterstatePlaceOfSupply(resolvePlaceOfSupply(null, '900', company, searched), company)).toBe(true);
  });

  it('the Create invoice window opened from a customer past the first 500 keeps that customer after the load', () => {
    expect(ledgerView).toContain('preselectedLedger={ledger}');
    expect(modal).toContain('setLedgers(withLedger(ledgersRes.data.items, preselectedLedger));');
  });
});

describe('withLedger', () => {
  const first500 = [{ id: 1, gst: '27ABCDE1234F1Z0' }, { id: 2, gst: null }];
  const past = { id: 900, gst: '29ABCDE1234F1Z5' };

  it('adds a ledger that is not in the list, at the end', () => {
    expect(withLedger(first500, past)).toEqual([...first500, past]);
  });

  it('gives the same list back when the ledger is there already, or there is none', () => {
    expect(withLedger(first500, first500[1])).toBe(first500);
    expect(withLedger(first500, null)).toBe(first500);
    expect(withLedger(first500, undefined)).toBe(first500);
  });

  it('a customer past the first 500 gets its own state and IGST once added (the Create invoice window case)', () => {
    const company = '27ABCDE1234F1Z0';
    const lookup = (list: typeof first500) => list.find((entry) => entry.id === past.id)?.gst;
    const before = resolvePlaceOfSupply(null, '900', company, lookup(first500));
    const after = resolvePlaceOfSupply(null, '900', company, lookup(withLedger(first500, past)));
    expect(before).toBe('27');
    expect(isInterstatePlaceOfSupply(before, company)).toBe(false);
    expect(after).toBe('29');
    expect(isInterstatePlaceOfSupply(after, company)).toBe(true);
  });
});
