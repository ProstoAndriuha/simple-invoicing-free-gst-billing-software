import { missingSerialsMessage } from '../../utils/missingSerialsMessage';
import { shortItemName } from '../../components/typedItemMatch';
import formatCurrency from '../../utils/formatting';

/**
 * Why the composer can't save, one entry per field (#1100). The same list
 * feeds the message under each field and the strip beside the save button,
 * so the two never disagree.
 */
export type ComposerProblemKind =
  | 'customer'
  /** A name typed in the Customer box that isn't a saved customer (#1252). */
  | 'customer-unsaved'
  /** A name typed in the Customer box that is part of several saved customers (#1252). */
  | 'customer-ambiguous'
  /** The server lookup for a name typed in the Customer box failed (#1393). */
  | 'customer-lookup-failed'
  | 'product'
  /** A name typed on the line that isn't a saved item (#1297). */
  | 'item-unsaved'
  /** A name typed on the line that is part of several saved items (#1297). */
  | 'item-ambiguous'
  /** A name typed on the line that is still being typed or checked: nothing under the line (#1297). */
  | 'item-pending'
  | 'quantity-missing'
  | 'quantity-min'
  | 'quantity-positive'
  | 'quantity-whole'
  | 'quantity-max'
  /** A line's amount (including GST) or unit price reached the storage limit (#1518). */
  | 'line-amount-max'
  | 'quantity-check'
  | 'price-missing'
  | 'price-min'
  | 'price-check'
  | 'discount-min'
  | 'discount-max'
  | 'discount-line'
  | 'discount-check'
  | 'serial'
  | 'bill-discount-min'
  | 'bill-discount-max'
  | 'bill-discount-subtotal'
  | 'bill-discount-check'
  /** The whole bill or quotation total reached the storage limit (#1518). */
  | 'bill-total-max';

/**
 * `subtotal` is the formatted subtotal a flat bill discount went over
 * ('bill-discount-subtotal'). The bill discount kinds have no line: they sit in
 * the totals block under the lines (#1154), so they come after every line.
 */
export type ComposerProblem = {
  kind: ComposerProblemKind;
  line?: number;
  subtotal?: string;
  /** The formatted line amount before GST a flat line discount went over ('discount-line', #1277). */
  lineAmount?: string;
  /** The line's product, for the kinds that name it ('quantity-whole', #1243). */
  product?: ProblemProduct;
  /** The name typed on the line ('item-unsaved', 'item-ambiguous', #1297) or in the Customer box ('customer-unsaved', 'customer-ambiguous', #1252). */
  name?: string;
  /** How many saved items or customers the typed name is part of ('item-ambiguous', 'customer-ambiguous'). */
  count?: number;
  /** Formatted money limit in the company's currency ('line-amount-max', 'bill-total-max', #1518). */
  moneyLimit?: string;
  /** Document word for 'bill-total-max' ('bill' or 'quotation', #1518). */
  documentWord?: 'bill' | 'quotation';
};

/** What the whole-number message says about the line's product (#1243). */
export type ProblemProduct = {
  name: string;
  unit: string;
  trackSerials: boolean;
  /** The person may change the product (admin or manager), so they can be offered the fix. */
  canEdit: boolean;
};

export type BillDiscountProblemKind = Extract<ComposerProblemKind, `bill-discount-${string}`>;

export type LineField = 'product' | 'quantity' | 'price' | 'discount';

/** Order of a line's fields on the page. A line's serials come after them. */
const FIELD_RANK: Record<ComposerProblemKind, number> = {
  customer: 0,
  'customer-unsaved': 0,
  'customer-ambiguous': 0,
  'customer-lookup-failed': 0,
  product: 1,
  'item-unsaved': 1,
  'item-ambiguous': 1,
  'item-pending': 1,
  'quantity-missing': 2,
  'quantity-min': 2,
  'quantity-positive': 2,
  'quantity-whole': 2,
  'quantity-max': 2,
  'line-amount-max': 2,
  'quantity-check': 2,
  'price-missing': 3,
  'price-min': 3,
  'price-check': 3,
  'discount-min': 4,
  'discount-max': 4,
  'discount-line': 4,
  'discount-check': 4,
  serial: 5,
  'bill-discount-min': 6,
  'bill-discount-max': 6,
  'bill-discount-subtotal': 6,
  'bill-discount-check': 6,
  'bill-total-max': 7,
};

const isBillDiscount = (kind: ComposerProblemKind): kind is BillDiscountProblemKind => kind.startsWith('bill-discount-');
const isBillLevel = (kind: ComposerProblemKind): boolean => isBillDiscount(kind) || kind === 'bill-total-max';

/** A quantity must be less than this, as on the server (`backend/src/core/document_limits.py`). */
export const QUANTITY_LIMIT = 1_000_000_000;

/** A money amount must be less than this after rounding, as on the server (`backend/src/core/document_limits.py`). */
export const MONEY_LIMIT = 100_000_000;
export const MONEY_STORAGE_CUTOFF = MONEY_LIMIT - 0.005;

/** Format `MONEY_LIMIT` in the company's currency without trailing `.00` (e.g. `₹10,00,00,000`). */
export function formatMoneyLimit(currencyCode = 'INR'): string {
  const formatted = formatCurrency(MONEY_LIMIT, currencyCode);
  return formatted.endsWith('.00') ? formatted.slice(0, -3) : formatted;
}

/** True when an amount would reach or exceed `MONEY_LIMIT` after rounding to the paisa (#1518). */
export function isMoneyTooLarge(amount: number): boolean {
  return Math.abs(amount) >= MONEY_STORAGE_CUTOFF;
}

/** A line is too large when its amount (including GST) or unit price alone reaches the storage limit (#1518). */
export function lineAmountProblem(lineTotal: number, unitPrice: number): 'line-amount-max' | null {
  return isMoneyTooLarge(lineTotal) || isMoneyTooLarge(unitPrice) ? 'line-amount-max' : null;
}

/** The bill total is too large when it reaches the storage limit and no line is already flagged (#1518). */
export function billTotalProblem(total: number, hasLineAmountMax: boolean): 'bill-total-max' | null {
  if (hasLineAmountMax) return null;
  return isMoneyTooLarge(total) ? 'bill-total-max' : null;
}

/** True when a sales or purchase bill with at least one picked product adds up to zero (#1543). */
export function isZeroTotalBill(options: {
  voucherType: string;
  hasPickedLine: boolean;
  total: number;
}): boolean {
  if (options.voucherType !== 'sales' && options.voucherType !== 'purchase') return false;
  if (!options.hasPickedLine) return false;
  return options.total === 0;
}

/** Confirmation copy for saving a ₹0.00 bill, using the company's currency symbol (#1543). */
export function zeroTotalBillCopy(currencyCode = 'INR'): {
  title: string;
  message: string;
  confirmText: string;
  cancelText: string;
} {
  const zeroFull = formatCurrency(0, currencyCode);
  const zeroShort = zeroFull.endsWith('.00') ? zeroFull.slice(0, -3) : zeroFull;
  return {
    title: `Save a bill of ${zeroFull}?`,
    message: `Every line on this bill adds up to ${zeroShort}. That's fine for free samples. If a price or quantity is missing, go back and fix it.`,
    confirmText: `Save ${zeroShort} bill`,
    cancelText: 'Go back',
  };
}

export function quantityProblem(value: string, allowDecimal: boolean): ComposerProblemKind | null {
  if (value.trim() === '') return 'quantity-missing';
  const quantity = Number(value);
  if (!Number.isFinite(quantity)) return 'quantity-missing';
  if (allowDecimal) {
    if (quantity <= 0) return 'quantity-positive';
  } else {
    // Any non-whole quantity above 0 (0.5 included) gets the whole-number
    // message and its "Allow decimals" offer; 0 and below need 1 or more (#1257).
    if (quantity <= 0) return 'quantity-min';
    if (!Number.isInteger(quantity)) return 'quantity-whole';
  }
  if (quantity >= QUANTITY_LIMIT) return 'quantity-max';
  return null;
}

/**
 * A blank price saves at the catalogue price. When that is 0 the line would
 * go out at ₹0, so a blank price only passes when the catalogue has one.
 */
export function priceProblem(value: string, catalogPrice: number | null): ComposerProblemKind | null {
  if (value.trim() === '') return catalogPrice === 0 ? 'price-missing' : null;
  return Number(value) < 0 ? 'price-min' : null;
}

/**
 * A line's discount (#1277). A flat amount comes off the line before GST, so it
 * can't be more than that line amount; equal to it is allowed, as on the server.
 * `lineAmount` is null while the line can't be worked out yet (no product, a
 * quantity or price still to fix), when only the other rules apply.
 */
export function discountProblem(value: string, type: string, lineAmount: number | null = null): ComposerProblemKind | null {
  if (value.trim() === '') return null;
  const discount = Number(value);
  if (discount < 0) return 'discount-min';
  if (type === 'percentage' && discount > 100) return 'discount-max';
  // Compared in paise, as the amount is taken to the paisa.
  if (type === 'net' && lineAmount !== null && Math.round(discount * 100) > Math.round(lineAmount * 100)) return 'discount-line';
  return null;
}

/**
 * The bill discount in the totals block (#1154). It comes off the subtotal before
 * GST, so a flat amount can't be more than the subtotal; equal to it is allowed.
 */
export function billDiscountProblem(value: string, type: string, subtotal: number): BillDiscountProblemKind | null {
  if (value.trim() === '') return null;
  const discount = Number(value);
  if (!Number.isFinite(discount)) return 'bill-discount-check';
  if (discount < 0) return 'bill-discount-min';
  if (type === 'percentage') return discount > 100 ? 'bill-discount-max' : null;
  // Compared in paise, as the amount is taken to the paisa.
  return Math.round(discount * 100) > Math.round(subtotal * 100) ? 'bill-discount-subtotal' : null;
}

/** The fallback when the browser refuses a value none of the rules above name (say a price with three decimals). */
export function checkProblem(field: LineField): ComposerProblemKind {
  if (field === 'quantity') return 'quantity-check';
  if (field === 'price') return 'price-check';
  if (field === 'discount') return 'discount-check';
  return 'product';
}

/** The message directly under the field. Null for the kinds that have their own (customer, serial) or keep the browser's (check). */
export function fieldProblemMessage(
  kind: ComposerProblemKind,
  subtotal = '',
  product?: ProblemProduct,
  lineAmount = '',
  moneyLimit = formatMoneyLimit(),
): string | null {
  if (kind === 'quantity-whole' && product) return wholeQuantityMessage(product);
  switch (kind) {
    case 'product': return 'Pick an item, or type a new name';
    case 'quantity-missing': return 'Enter a quantity';
    case 'quantity-min': return 'Enter 1 or more';
    case 'quantity-positive': return 'Enter more than 0';
    case 'quantity-whole': return 'Use a whole number';
    case 'quantity-max': return 'Enter less than 100 crore';
    case 'line-amount-max': return `Line is too large. Keep it under ${moneyLimit}`;
    case 'price-missing': return 'Enter a price';
    case 'price-min': return "Price can't be less than 0";
    case 'discount-min': return "Discount can't be below 0";
    case 'discount-max': return "Discount can't be more than 100%";
    case 'discount-line': return `Discount can't be more than the line amount (${lineAmount})`;
    case 'bill-discount-min': return "Discount can't be below 0";
    case 'bill-discount-max': return "Discount can't be more than 100%";
    case 'bill-discount-subtotal': return `Discount can't be more than the subtotal (${subtotal})`;
    default: return null;
  }
}

/** Under the item box when the typed name isn't a saved item (#1297). Long names are cut to 40 characters. */
export function unsavedItemMessage(name: string): string {
  return `“${shortItemName(name)}” isn't saved as an item yet.`;
}

/** The message after the server lookup for a typed name failed: nothing is known about the name, so no add button is offered. */
export function lookupFailedCustomerMessage(name: string): string {
  return `Couldn't check “${shortItemName(name)}”. Check your internet, then pick the customer from the list.`;
}

/** The bar's line for it: the field's first sentence, with no full stop (#1393). */
export function lookupFailedCustomerSentence(name: string): string {
  return `Couldn't check “${shortItemName(name)}”`;
}

/** The button after it, which opens the add-item sheet with the line's name and price. */
export function addItemButtonLabel(name: string): string {
  return `Add “${shortItemName(name)}” as a new item`;
}

/** Under the item box, and in the bar, when the typed name is part of several saved items. */
export function ambiguousItemMessage(name: string, count: number): string {
  if (count === 1) return `1 item matches “${shortItemName(name)}”. Pick it from the list.`;
  return `Pick one: ${count} items match “${shortItemName(name)}”.`;
}

/**
 * Under the Customer (or Supplier) box when the typed name isn't saved (#1252).
 * Long names are cut to 40 characters.
 */
export function unsavedCustomerMessage(name: string): string {
  return `“${shortItemName(name)}” isn't saved yet.`;
}

/** The button after it, which opens the add-customer sheet with the typed name. */
export function addCustomerButtonLabel(name: string, noun = 'customer'): string {
  return `Add “${shortItemName(name)}” as a new ${noun}`;
}

/** Under the box, and in the bar, when the typed name is part of several saved customers (`noun` is "customer" or "supplier"). One match is offered to pick, as an item is. */
export function ambiguousCustomerMessage(name: string, count: number, noun = 'customer'): string {
  if (count === 1) return `1 ${noun} matches “${shortItemName(name)}”. Pick it from the list.`;
  return `Pick one: ${count} ${noun}s match “${shortItemName(name)}”.`;
}

/** The bar's sentence when several lines' names aren't saved yet, naming every line. */
export function unsavedItemsSentence(lineNumbers: number[]): string {
  const lines = lineNumbers.length === 1
    ? `line ${lineNumbers[0]}`
    : `lines ${lineNumbers.slice(0, -1).join(', ')} and ${lineNumbers[lineNumbers.length - 1]}`;
  return `${lineNumbers.length} items aren't saved yet (${lines}).`;
}

/** Why a product takes whole numbers only (#1243). Serial-tracked products can never take decimals. */
export function wholeQuantityMessage(product: ProblemProduct): string {
  return product.trackSerials
    ? `${product.name} is counted in whole ${product.unit} because it tracks serial numbers.`
    : `${product.name} is sold in whole ${product.unit}.`;
}

/** The line under the message when the person can't allow decimals themselves. Null when they can, or when it is impossible. */
export function wholeQuantityAdminNote(product: ProblemProduct): string | null {
  return product.trackSerials || product.canEdit ? null : 'Ask your admin to allow decimals for this product.';
}

/** True when the message is followed by the "Allow decimals for this product" button. */
export function offersAllowDecimals(product: ProblemProduct): boolean {
  return !product.trackSerials && product.canEdit;
}

function wholeQuantityStrip(line: number, product: ProblemProduct): string {
  const lead = `Line ${line}: ${wholeQuantityMessage(product)}`;
  if (product.trackSerials) return lead.replace(/\.$/, '');
  return `${lead} Use a whole number or ${product.canEdit ? 'allow decimals' : 'ask your admin to allow decimals'}`;
}

function stripSentence(problem: ComposerProblem, noun: string): string {
  const line = problem.line ?? 1;
  switch (problem.kind) {
    case 'customer': return `Choose a ${noun}`;
    case 'customer-unsaved': return unsavedCustomerMessage(problem.name ?? '').replace(/\.$/, '');
    case 'customer-ambiguous': return ambiguousCustomerMessage(problem.name ?? '', problem.count ?? 2, noun).replace(/\.$/, '');
    case 'customer-lookup-failed': return lookupFailedCustomerSentence(problem.name ?? '');
    case 'product': return `Pick an item for line ${line}`;
    case 'item-pending': return `Pick an item for line ${line}`;
    case 'item-unsaved': return `“${shortItemName(problem.name ?? '')}” isn't saved yet`;
    case 'item-ambiguous': return ambiguousItemMessage(problem.name ?? '', problem.count ?? 2).replace(/\.$/, '');
    case 'quantity-missing': return `Enter a quantity for line ${line}`;
    case 'quantity-min': return `Enter a quantity of 1 or more for line ${line}`;
    case 'quantity-positive': return `Enter a quantity of more than 0 for line ${line}`;
    case 'quantity-whole': return problem.product ? wholeQuantityStrip(line, problem.product) : `Use a whole number for line ${line}`;
    case 'quantity-max': return `Enter a quantity of less than 100 crore for line ${line}`;
    case 'line-amount-max': return `Line ${line} is too large: keep it under ${problem.moneyLimit || formatMoneyLimit()}. Lower the quantity or price`;
    case 'quantity-check': return `Check the quantity for line ${line}`;
    case 'price-missing': return `Enter a price for line ${line}`;
    case 'price-min': return `Price can't be less than 0 for line ${line}`;
    case 'price-check': return `Check the price for line ${line}`;
    case 'discount-min': return `Discount can't be below 0 for line ${line}`;
    case 'discount-max': return `Discount can't be more than 100% for line ${line}`;
    case 'discount-line': return `${fieldProblemMessage('discount-line', '', undefined, problem.lineAmount)} for line ${line}`;
    case 'discount-check': return `Check the discount for line ${line}`;
    case 'serial': return missingSerialsMessage([line]).replace(/\.$/, '');
    case 'bill-discount-check': return 'Check the discount';
    case 'bill-total-max': {
      const doc = problem.documentWord ?? 'bill';
      return `This ${doc} is too large: the total must stay under ${problem.moneyLimit || formatMoneyLimit()}. Lower a quantity or price, or split it into two ${doc}s`;
    }
    default: return fieldProblemMessage(problem.kind, problem.subtotal, problem.product) ?? 'Check the discount';
  }
}

/** Customer first, then line by line, each line's fields left to right and its serials last, then the bill discount. */
export function inPageOrder(problems: ComposerProblem[]): ComposerProblem[] {
  const lineOf = (problem: ComposerProblem) => {
    if (problem.kind === 'customer' || problem.kind === 'customer-unsaved' || problem.kind === 'customer-ambiguous' || problem.kind === 'customer-lookup-failed') return 0;
    if (isBillLevel(problem.kind)) return Number.POSITIVE_INFINITY;
    return problem.line ?? 0;
  };
  return [...problems].sort((a, b) => {
    const lineA = lineOf(a);
    const lineB = lineOf(b);
    return lineA - lineB || FIELD_RANK[a.kind] - FIELD_RANK[b.kind];
  });
}

/**
 * The text of the strip beside the save button: the first problem in page
 * order, and how many more there are. Empty when there is nothing to fix.
 * Missing serials keep #1035's wording, and when they come first, one
 * sentence names every line that needs them. Typed item names that aren't
 * saved do the same when two or more lines have one (#1297).
 */
export function composerSubmitReason(problems: ComposerProblem[], noun = 'customer'): string {
  if (problems.length === 0) return '';
  const ordered = inPageOrder(problems);
  const first = ordered[0];
  let sentence: string;
  let covered = 1;
  if (first.kind === 'serial') {
    const serialLines = ordered.filter((problem) => problem.kind === 'serial').map((problem) => problem.line ?? 1);
    sentence = missingSerialsMessage(serialLines).replace(/\.$/, '');
    covered = serialLines.length;
  } else if (first.kind === 'item-unsaved' && ordered.filter((problem) => problem.kind === 'item-unsaved').length > 1) {
    /* Like the serials: one sentence names every line whose typed name isn't saved (#1297). */
    const unsavedLines = ordered.filter((problem) => problem.kind === 'item-unsaved').map((problem) => problem.line ?? 1);
    sentence = unsavedItemsSentence(unsavedLines).replace(/\.$/, '');
    covered = unsavedLines.length;
  } else {
    sentence = stripSentence(first, noun);
  }
  const more = ordered.length - covered;
  if (more === 0) return `${sentence}.`;
  // The whole-number strip is already two sentences, so the count gets its own (#1257).
  const twoSentences = first.kind === 'quantity-whole' && first.product !== undefined && !first.product.trackSerials;
  return twoSentences ? `${sentence}. ${more} more to fix.` : `${sentence}, and ${more} more to fix.`;
}
