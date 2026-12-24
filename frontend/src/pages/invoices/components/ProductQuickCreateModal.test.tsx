import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import ProductQuickCreateModal, { MORE_FIELDS_LABEL, SerialTrackingHint, missingFieldsLine, productFormFromLine, productFormOnOpen, serialAndDecimalOptionsVisible } from './ProductQuickCreateModal';
import { HSN_ALL_ZEROS_ERROR, HSN_FIELD_ERROR, shownHsnError } from '../../catalogue/productFormRules';

/* Server rendering reads a zustand store's initial state, where the dialog is
   closed, so the store is swapped for one that has it open. */
vi.mock('../../../store/useInvoiceComposerStore', () => {
  const state = {
    showProductCreateModal: true,
    closeProductCreateModal: () => {},
    setFeedbackError: () => {},
    setFeedbackSuccess: () => {},
    productCreateName: '',
    productCreatePrice: '',
    setCreatedProduct: () => {},
  };
  return {
    useInvoiceComposerStore: (selector: (current: typeof state) => unknown) => selector(state),
  };
});

/* No DOM here, so the open dialog is read back from server-rendered markup. */
function renderOpenModal(countsStockByDefault: boolean, showSerialAndDecimalOptions = true) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <ProductQuickCreateModal countsStockByDefault={countsStockByDefault} showSerialAndDecimalOptions={showSerialAndDecimalOptions} />
    </QueryClientProvider>,
  );
}

function stockBox(html: string): string {
  const match = html.match(/<input[^>]*id="modal-product-maintain-inventory"[^>]*>/);
  if (!match) throw new Error('no Maintain inventory box');
  return match[0];
}

describe('ProductQuickCreateModal stock counting (issue 983)', () => {
  it('starts a new company’s product without stock counting, so its first invoice is not refused', () => {
    const html = renderOpenModal(false);
    expect(stockBox(html)).not.toContain('checked');
    expect(html).not.toContain('id="modal-product-opening-stock"');
    expect(html).toContain('you can bill this item in any quantity');
    expect(html).toContain('Starts off because this company does not count stock yet.');
  });

  it('keeps stock counting on, and asks for opening stock, where the company already counts stock', () => {
    const html = renderOpenModal(true);
    expect(stockBox(html)).toContain('checked');
    expect(html).toContain('Starts on because this company already counts stock.');
    expect(html).toMatch(/<input[^>]*id="modal-product-opening-stock"[^>]*required/);
  });
});

describe('serial tracking warning', () => {
  it('warns that billing needs serials in stock when tracking is checked', () => {
    const html = renderToStaticMarkup(<SerialTrackingHint tracked />);
    expect(html).toContain('class="field-warning" role="status"');
    expect(html).toContain('You can&#x27;t bill this product until you add its serial numbers (on a purchase entry, or with Update stock). Leave this off to bill it now.');
    expect(html).not.toContain('Receive the units on a purchase entry once the product is saved.');
  });

  it('keeps only the original hint when tracking is unchecked', () => {
    const html = renderToStaticMarkup(<SerialTrackingHint tracked={false} />);
    expect(html).not.toContain('role="status"');
    expect(html).toContain('Receive the units on a purchase entry once the product is saved.');
    expect(renderOpenModal(false)).not.toContain('Leave this off to bill it now.');
  });
});

describe('ProductQuickCreateModal field errors (issue 1153)', () => {
  it('turns the browser bubble off, so our own messages run', () => {
    expect(renderOpenModal(true)).toMatch(/<form[^>]*novalidate=""/);
  });

  it('shows no field message before Save was tapped', () => {
    expect(renderOpenModal(true)).not.toContain('field-error');
  });
});

describe('ProductQuickCreateModal tax hints (issue 1205)', () => {
  it('names the HSN field optional and links its supplier-bill hint', () => {
    const html = renderOpenModal(false);
    expect(html).toContain('<label for="modal-product-hsn-sac">HSN / SAC code (optional)</label>');
    expect(html).not.toContain('placeholder="8471 or 9983"');
    const input = html.match(/<input[^>]*id="modal-product-hsn-sac"[^>]*>/)?.[0] ?? '';
    expect(input).toContain('inputMode="numeric"');
    expect(input).toContain('aria-describedby="modal-product-hsn-sac-hint"');
    expect(html).toContain('<p class="field-hint" id="modal-product-hsn-sac-hint">4, 6 or 8 digits, on your supplier&#x27;s bill. You can add it later.</p>');
  });
});

describe('ProductQuickCreateModal advanced options before the first invoice (issue 1267)', () => {
  const HINT = 'Serial numbers (IMEI) and decimal quantities can be turned on later in Catalogue → Products &amp; Stock.';

  it('hides both rows and shows the hint when the business has no invoice', () => {
    const html = renderOpenModal(false, false);
    expect(html).not.toContain('modal-product-allow-decimal');
    expect(html).not.toContain('modal-product-track-serials');
    expect(html).not.toContain('Track serial numbers / IMEI');
    expect(html).toContain(HINT);
    expect(html).toContain('modal-product-maintain-inventory');
  });

  it('shows both rows and no hint once the business has an invoice', () => {
    const html = renderOpenModal(false, true);
    expect(html).toContain('modal-product-allow-decimal');
    expect(html).toContain('modal-product-track-serials');
    expect(html).not.toContain('can be turned on later');
  });

  it('wires the prop: hidden while loading or false, shown on true or on a purchase', () => {
    expect(serialAndDecimalOptionsVisible(undefined, 'sales')).toBe(false);
    expect(serialAndDecimalOptionsVisible(false, 'sales')).toBe(false);
    expect(serialAndDecimalOptionsVisible(false, 'quotation')).toBe(false);
    expect(serialAndDecimalOptionsVisible(false, 'delivery_challan')).toBe(false);
    expect(serialAndDecimalOptionsVisible(true, 'sales')).toBe(true);
    expect(serialAndDecimalOptionsVisible(false, 'purchase')).toBe(true);
    expect(serialAndDecimalOptionsVisible(undefined, 'purchase')).toBe(true);
  });

  it('clears serials and decimals ticked on a purchase quick-add when a sales one opens before the first invoice', () => {
    const ticked = { name: 'Phone', sku: '', hsn_sac: '', price: '', gst_rate: '', unit: 'Pieces', allow_decimal: false, maintain_inventory: true, track_serials: true, initial_quantity: '' };
    const onSales = productFormOnOpen(ticked, false, false);
    expect(onSales.track_serials).toBe(false);
    expect(onSales.allow_decimal).toBe(false);
    expect(onSales.maintain_inventory).toBe(false);
    expect(onSales.name).toBe('Phone');
    expect(productFormOnOpen({ ...ticked, track_serials: false, allow_decimal: true }, true, false)).toMatchObject({ allow_decimal: false, maintain_inventory: true });
    // Where the rows are shown, the ticks are kept as before.
    expect(productFormOnOpen(ticked, false, true)).toMatchObject({ track_serials: true, maintain_inventory: true });
  });
});

describe('productFormFromLine, issue 1297', () => {
  const empty = { name: '', sku: '', hsn_sac: '', price: '', gst_rate: '', unit: 'Pieces', allow_decimal: false, maintain_inventory: false, track_serials: false, initial_quantity: '' };

  it('fills the name and the price typed on the line, and leaves GST % empty', () => {
    expect(productFormFromLine(empty, 'Tata Salt 1kg', '28', true)).toEqual({ ...empty, name: 'Tata Salt 1kg', price: '28' });
  });

  it('keeps the form\'s name when the line has none', () => {
    const typed = { ...empty, name: 'Kept', price: '12', gst_rate: '5' };
    expect(productFormFromLine(typed, '', '12', true)).toEqual(typed);
  });

  it('never keeps a price from an earlier line: from a line with no price, the price is empty', () => {
    const afterCancel = { ...empty, name: 'Tata Salt 1kg', price: '28' };
    expect(productFormFromLine(afterCancel, 'Rice', ' ', true)).toEqual({ ...empty, name: 'Rice', price: '' });
  });

  it('leaves the price alone when the sheet is not opened from a line', () => {
    const typed = { ...empty, price: '12' };
    expect(productFormFromLine(typed, '', '', false)).toEqual(typed);
  });
});

describe('ProductQuickCreateModal HSN field (issue 1440)', () => {
  it('shows no HSN error or skip button before a save is refused, and keeps the hint id', () => {
    const html = renderOpenModal(false);
    expect(html).not.toContain('modal-product-hsn-sac-error');
    expect(html).not.toContain('Save without HSN code');
    expect(html).toContain('aria-describedby="modal-product-hsn-sac-hint"');
  });
});

describe('ProductQuickCreateModal HSN field (issue 1525)', () => {
  it('refuses an all-zero code with the all-zeros message, while the length error keeps its wording', () => {
    expect(shownHsnError(true, '0000')).toBe(HSN_ALL_ZEROS_ERROR);
    expect(shownHsnError(true, ' 0000 ')).toBe(HSN_ALL_ZEROS_ERROR);
    expect(shownHsnError(true, '610')).toBe(HSN_FIELD_ERROR);
  });

  it('says the message under the field, with the skip button still there, because both sheets share the rule', () => {
    expect(modalSource).toMatch(/setHsnRefused\(true\);/);
    expect(modalSource).toMatch(/setReveal\(\{ id: 'modal-product-hsn-sac' \}\);/);
    expect(modalSource).toContain('{HSN_SKIP_LABEL}');
    expect(modalSource).toMatch(/aria-describedby=\{hsnError \? 'modal-product-hsn-sac-error modal-product-hsn-sac-hint' : 'modal-product-hsn-sac-hint'\}/);
  });
});

/* No DOM here, so the skip button's wiring is read from the source (#1440, Vikram's review on #1441). */
const modalSource = readFileSync(fileURLToPath(new URL('./ProductQuickCreateModal.tsx', import.meta.url)), 'utf8');

describe('Save without HSN code sends a blank code (issue 1440)', () => {
  it('saves with an empty code instead of the refused one', () => {
    expect(modalSource).toMatch(/hsn_sac: ''\s*\}\)\);\s*void save\(''\);/);
    expect(modalSource).toContain('const hsnCode = hsnOverride ?? productForm.hsn_sac;');
  });

  it('puts that code, not the typed one, in the request and the saved note', () => {
    expect(modalSource).toContain('hsn_sac: hsnCode.trim(),');
    expect(modalSource).not.toContain('hsn_sac: productForm.hsn_sac.trim()');
    expect(modalSource).toContain('hsnSavedNote(hsnCode, created.data.hsn_warning)');
  });
});

/* Issue 1912: the form asks for name, price and GST % first; the rest is under More. */
describe('the refusal line under the header (issue 1912)', () => {
  it('names one empty field', () => {
    expect(missingFieldsLine(['gst'])).toBe('Add the GST % to save.');
  });

  it('names two empty fields in form order, joined with "and"', () => {
    expect(missingFieldsLine(['gst', 'price'])).toBe('Add the unit price and GST % to save.');
  });

  it('names three in form order', () => {
    expect(missingFieldsLine(['stock', 'name', 'gst'])).toBe('Add the product name, GST % and opening stock to save.');
  });

  it('says nothing once nothing is missing', () => {
    expect(missingFieldsLine([])).toBe('');
  });

  it('shows the line with role alert and the field-error style, only after a refused Save', () => {
    expect(modalSource).toMatch(/<p className="field-error field-error--block product-quick-create__refusal" role="alert">\{refusalLine\}<\/p>/);
    expect(renderOpenModal(false)).not.toContain('product-quick-create__refusal');
  });
});

describe('More: HSN code, unit, stock (issue 1912)', () => {
  const idsInOrder = (html: string, ids: string[]) => ids.map((id) => html.indexOf(`id="${id}"`));

  it('asks for the name, price and GST % first, then the link', () => {
    const html = renderOpenModal(false);
    const order = idsInOrder(html, ['modal-product-name', 'modal-product-price', 'modal-product-gst-rate', 'product-quick-create-more']);
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html.indexOf(MORE_FIELDS_LABEL)).toBeGreaterThan(order[2]);
    expect(html.indexOf(MORE_FIELDS_LABEL)).toBeLessThan(order[3]);
  });

  it('starts closed: the link says More and aria-expanded is false, the rest is hidden', () => {
    const html = renderOpenModal(false);
    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*aria-controls="product-quick-create-more"[^>]*>More: HSN code, unit, stock<\/button>/);
    expect(html).toMatch(/<div id="product-quick-create-more"[^>]*hidden=""/);
  });

  it('starts open, saying Less, when the company already counts stock', () => {
    const html = renderOpenModal(true);
    expect(html).toMatch(/<button[^>]*aria-expanded="true"[^>]*>Less<\/button>/);
    expect(html).not.toMatch(/<div id="product-quick-create-more"[^>]*hidden/);
    expect(html).toContain('id="modal-product-opening-stock"');
  });

  it('keeps the optional fields in this order inside More: HSN, unit, stock, SKU, serials and decimals', () => {
    const html = renderOpenModal(true);
    const order = idsInOrder(html, ['modal-product-hsn-sac', 'modal-product-unit', 'modal-product-maintain-inventory', 'modal-product-opening-stock', 'modal-product-sku', 'modal-product-allow-decimal', 'modal-product-track-serials']);
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('leaves the optional fields in the page while closed, so closing never clears what was typed', () => {
    const html = renderOpenModal(false);
    expect(html).toContain('id="modal-product-hsn-sac"');
    expect(html).toContain('id="modal-product-sku"');
    expect(modalSource).toMatch(/onClick=\{\(\) => setMoreOpen\(\(open\) => !open\)\}/);
  });

  it('opens by itself when a hidden field is refused', () => {
    expect(modalSource).toMatch(/if \(missing\.includes\('stock'\)\) setMoreOpen\(true\);/);
    expect(modalSource).toMatch(/setHsnRefused\(true\);\s*setMoreOpen\(true\);/);
    expect(modalSource).toMatch(/setMoreOpen\(true\);\s*setReveal\(\{ id: FIELD_IDS\.stock \}\)/);
  });

  it('shows Toor Dal 1kg as the example name', () => {
    const html = renderOpenModal(false);
    expect(html).toContain('placeholder="e.g. Toor Dal 1kg"');
    expect(html).not.toContain('Widget Pro');
  });

  it('clears the bill\'s error toast when the form opens', () => {
    expect(modalSource).toMatch(/if \(showProductCreateModal\) \{\s*submitGuard\.release\(\);[\s\S]*?setFeedbackError\(''\);[\s\S]*?setMoreOpen\(countsStockByDefault\);/);
  });

  it('puts the cursor in Product name on opening (a phone skips it, as the dialog hook decides)', () => {
    expect(modalSource).toContain('initialFocus: nameInputRef');
  });
});
