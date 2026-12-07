import { describe, expect, it } from 'vitest';
import {
  lookupFailedCustomerMessage,
  lookupFailedCustomerSentence,
  addCustomerButtonLabel,
  addItemButtonLabel,
  ambiguousCustomerMessage,
  unsavedCustomerMessage,
  ambiguousItemMessage,
  billDiscountProblem,
  billTotalProblem,
  composerSubmitReason,
  discountProblem,
  fieldProblemMessage,
  formatMoneyLimit,
  inPageOrder,
  isMoneyTooLarge,
  isZeroTotalBill,
  lineAmountProblem,
  MONEY_LIMIT,
  priceProblem,
  quantityProblem,
  offersAllowDecimals,
  wholeQuantityAdminNote,
  unsavedItemMessage,
  unsavedItemsSentence,
  zeroTotalBillCopy,
  type ComposerProblem,
  type ProblemProduct,
} from './composerProblems';
import { computeLineTotal } from '../../utils/invoiceTotals';

describe('composerSubmitReason', () => {
  it('is empty when nothing stops the save', () => {
    expect(composerSubmitReason([])).toBe('');
  });

  it('states a single problem as a sentence', () => {
    expect(composerSubmitReason([{ kind: 'product', line: 2 }])).toBe('Pick an item for line 2.');
    expect(composerSubmitReason([{ kind: 'quantity-min', line: 1 }])).toBe('Enter a quantity of 1 or more for line 1.');
    expect(composerSubmitReason([{ kind: 'price-min', line: 1 }])).toBe("Price can't be less than 0 for line 1.");
    expect(composerSubmitReason([{ kind: 'customer' }])).toBe('Choose a customer.');
    expect(composerSubmitReason([{ kind: 'customer' }], 'supplier')).toBe('Choose a supplier.');
  });

  it('counts the rest when there are more', () => {
    expect(composerSubmitReason([{ kind: 'product', line: 2 }, { kind: 'quantity-min', line: 3 }]))
      .toBe('Pick an item for line 2, and 1 more to fix.');
    expect(composerSubmitReason([
      { kind: 'product', line: 2 },
      { kind: 'quantity-min', line: 3 },
      { kind: 'discount-max', line: 3 },
    ])).toBe('Pick an item for line 2, and 2 more to fix.');
  });

  it('leads with the first problem in page order, whatever order they come in', () => {
    const mixed: ComposerProblem[] = [
      { kind: 'serial', line: 1 },
      { kind: 'price-min', line: 2 },
      { kind: 'quantity-missing', line: 2 },
      { kind: 'product', line: 3 },
      { kind: 'customer' },
    ];
    expect(inPageOrder(mixed).map((problem) => problem.kind))
      .toEqual(['customer', 'serial', 'quantity-missing', 'price-min', 'product']);
    expect(composerSubmitReason(mixed)).toBe('Choose a customer, and 4 more to fix.');
    expect(composerSubmitReason(mixed.filter((problem) => problem.kind !== 'customer')))
      .toBe('Line 1 has no serial number yet. Add one to create the invoice, and 3 more to fix.');
    expect(composerSubmitReason(mixed.filter((problem) => problem.kind !== 'customer' && problem.kind !== 'serial')))
      .toBe('Enter a quantity for line 2, and 2 more to fix.');
  });

  it('keeps the wording of #1035 for serials, naming every line that needs them', () => {
    expect(composerSubmitReason([{ kind: 'serial', line: 1 }]))
      .toBe('Line 1 has no serial number yet. Add one to create the invoice.');
    expect(composerSubmitReason([{ kind: 'serial', line: 3 }, { kind: 'serial', line: 1 }]))
      .toBe('Lines 1 and 3 have no serial number yet. Add one to each to create the invoice.');
    expect(composerSubmitReason([{ kind: 'serial', line: 1 }, { kind: 'serial', line: 3 }, { kind: 'price-min', line: 2 }]))
      .toBe('Lines 1 and 3 have no serial number yet. Add one to each to create the invoice, and 1 more to fix.');
  });
});

describe('line field rules', () => {
  it('reads the quantity', () => {
    expect(quantityProblem('', false)).toBe('quantity-missing');
    expect(quantityProblem('0', false)).toBe('quantity-min');
    expect(quantityProblem('-2', false)).toBe('quantity-min');
    expect(quantityProblem('1.5', false)).toBe('quantity-whole');
    expect(quantityProblem('0.5', false)).toBe('quantity-whole');
    expect(quantityProblem('0.001', false)).toBe('quantity-whole');
    expect(quantityProblem('3', false)).toBeNull();
    expect(quantityProblem('0.5', true)).toBeNull();
    expect(quantityProblem('0', true)).toBe('quantity-positive');
  });

  it('refuses a quantity of 100 crore or more, as the server does (#1146)', () => {
    expect(quantityProblem('1000000000', false)).toBe('quantity-max');
    expect(quantityProblem('1000000000', true)).toBe('quantity-max');
    expect(quantityProblem('999999999', false)).toBeNull();
    expect(quantityProblem('999999999.999', true)).toBeNull();
    expect(quantityProblem('0', false)).toBe('quantity-min');
    expect(quantityProblem('1000000000.5', false)).toBe('quantity-whole');
    expect(fieldProblemMessage('quantity-max')).toBe('Enter less than 100 crore');
    expect(composerSubmitReason([{ kind: 'quantity-max', line: 1 }]))
      .toBe('Enter a quantity of less than 100 crore for line 1.');
    expect(composerSubmitReason([{ kind: 'quantity-max', line: 3 }]))
      .toBe('Enter a quantity of less than 100 crore for line 3.');
  });

  it('reads the price, and a blank one only when the catalogue has no price', () => {
    expect(priceProblem('-5', 450)).toBe('price-min');
    expect(priceProblem('0', 0)).toBeNull();
    expect(priceProblem('', 450)).toBeNull();
    expect(priceProblem('', 0)).toBe('price-missing');
    expect(priceProblem('', null)).toBeNull();
  });

  it('reads the discount', () => {
    expect(discountProblem('', 'percentage')).toBeNull();
    expect(discountProblem('-1', 'net')).toBe('discount-min');
    expect(discountProblem('120', 'percentage')).toBe('discount-max');
    expect(discountProblem('120', 'net')).toBeNull();
  });

  describe('a flat line discount against the line amount (#1277)', () => {
    it('refuses a flat amount over the line, and allows equal and just under', () => {
      expect(discountProblem('200', 'net', 150)).toBe('discount-line');
      expect(discountProblem('150.01', 'net', 150)).toBe('discount-line');
      expect(discountProblem('150', 'net', 150)).toBeNull();
      expect(discountProblem('149.99', 'net', 150)).toBeNull();
      expect(discountProblem('100', 'net', 80)).toBe('discount-line');
    });

    it('compares in paise, with the amount before GST of a tax-inclusive line', () => {
      // Price 150 incl. 5% GST: the line before GST is 142.86.
      const before = computeLineTotal({ unitPrice: 150, quantity: 1, gstRate: 5, taxInclusive: true }).taxableAmount;
      expect(before).toBe(142.86);
      expect(discountProblem('145', 'net', before)).toBe('discount-line');
      expect(discountProblem('142.87', 'net', before)).toBe('discount-line');
      expect(discountProblem('142.86', 'net', before)).toBeNull();
      // Binary floats: 0.1 + 0.2 is a hair over 0.3, but the same paise.
      expect(discountProblem('0.3', 'net', 0.1 + 0.2)).toBeNull();
    });

    it('leaves a percentage, an unknown line amount and a blank value to the other rules', () => {
      expect(discountProblem('50', 'percentage', 10)).toBeNull();
      expect(discountProblem('150', 'percentage', 150)).toBe('discount-max');
      expect(discountProblem('200', 'net', null)).toBeNull();
      expect(discountProblem('', 'net', 0)).toBeNull();
      expect(discountProblem('-1', 'net', 150)).toBe('discount-min');
    });

    it('words the message and the strip, with and without a count', () => {
      expect(fieldProblemMessage('discount-line', '', undefined, '₹150.00')).toBe("Discount can't be more than the line amount (₹150.00)");
      const one: ComposerProblem[] = [{ kind: 'discount-line', line: 1, lineAmount: '₹150.00' }];
      expect(composerSubmitReason(one)).toBe("Discount can't be more than the line amount (₹150.00) for line 1.");
      const more: ComposerProblem[] = [...one, { kind: 'price-min', line: 2 }, { kind: 'discount-max', line: 2 }];
      expect(composerSubmitReason(more)).toBe("Discount can't be more than the line amount (₹150.00) for line 1, and 2 more to fix.");
    });

    it('puts the discount after the quantity of the same line, and the quantity of line 1 first', () => {
      const problems: ComposerProblem[] = [
        { kind: 'discount-line', line: 2, lineAmount: '₹80.00' },
        { kind: 'discount-line', line: 1, lineAmount: '₹150.00' },
        { kind: 'quantity-min', line: 1 },
      ];
      expect(inPageOrder(problems).map((problem) => `${problem.kind}:${problem.line}`))
        .toEqual(['quantity-min:1', 'discount-line:1', 'discount-line:2']);
      expect(composerSubmitReason([problems[0], problems[2]]))
        .toBe('Enter a quantity of 1 or more for line 1, and 1 more to fix.');
    });
  });

  it('words the message under each field', () => {
    expect(fieldProblemMessage('product')).toBe('Pick an item, or type a new name');
    expect(fieldProblemMessage('quantity-missing')).toBe('Enter a quantity');
    expect(fieldProblemMessage('quantity-min')).toBe('Enter 1 or more');
    expect(fieldProblemMessage('quantity-whole')).toBe('Use a whole number');
    expect(fieldProblemMessage('price-min')).toBe("Price can't be less than 0");
    expect(fieldProblemMessage('discount-min')).toBe("Discount can't be below 0");
    expect(fieldProblemMessage('discount-max')).toBe("Discount can't be more than 100%");
    expect(fieldProblemMessage('price-check')).toBeNull();
  });
});

describe('the bill discount in the totals block (#1154)', () => {
  it('may not go over the subtotal; equal to it is allowed', () => {
    expect(billDiscountProblem('350', 'net', 300)).toBe('bill-discount-subtotal');
    expect(billDiscountProblem('300', 'net', 300)).toBeNull();
    expect(billDiscountProblem('300.01', 'net', 300)).toBe('bill-discount-subtotal');
    expect(billDiscountProblem('101', 'percentage', 300)).toBe('bill-discount-max');
    expect(billDiscountProblem('100', 'percentage', 300)).toBeNull();
    expect(billDiscountProblem('-1', 'net', 300)).toBe('bill-discount-min');
    expect(billDiscountProblem('', 'net', 300)).toBeNull();
  });

  it('says the same under the box and in the strip', () => {
    const problem: ComposerProblem = { kind: 'bill-discount-subtotal', subtotal: '₹300.00' };
    expect(fieldProblemMessage(problem.kind, problem.subtotal)).toBe("Discount can't be more than the subtotal (₹300.00)");
    expect(composerSubmitReason([problem])).toBe("Discount can't be more than the subtotal (₹300.00).");
    expect(composerSubmitReason([{ kind: 'bill-discount-max' }])).toBe("Discount can't be more than 100%.");
    expect(composerSubmitReason([{ kind: 'bill-discount-min' }])).toBe("Discount can't be below 0.");
  });

  it('comes after every line, as the block sits under them', () => {
    const problems: ComposerProblem[] = [
      { kind: 'bill-discount-max' },
      { kind: 'price-min', line: 3 },
      { kind: 'customer' },
    ];
    expect(inPageOrder(problems).map((problem) => problem.kind)).toEqual(['customer', 'price-min', 'bill-discount-max']);
    expect(composerSubmitReason([{ kind: 'bill-discount-max' }, { kind: 'serial', line: 2 }]))
      .toMatch(/^Line 2 has no serial number yet.*, and 1 more to fix\.$/);
  });
});

describe('the whole-number message names the product and the way out (#1243)', () => {
  const rice: ProblemProduct = { name: 'Basmati Rice 5kg bag', unit: 'Pieces', trackSerials: false, canEdit: true };

  it('says why, with the product name and unit', () => {
    expect(fieldProblemMessage('quantity-whole', '', rice)).toBe('Basmati Rice 5kg bag is sold in whole Pieces.');
    expect(fieldProblemMessage('quantity-whole', '', { ...rice, name: 'Cloth', unit: 'Metres' })).toBe('Cloth is sold in whole Metres.');
  });

  it('keeps the short wording when no product is known', () => {
    expect(fieldProblemMessage('quantity-whole')).toBe('Use a whole number');
  });

  it('offers the button only to someone who can change products, on a product that can take decimals', () => {
    expect(offersAllowDecimals(rice)).toBe(true);
    expect(wholeQuantityAdminNote(rice)).toBeNull();
  });

  it('a serial-tracked product says so, with no button and no admin note', () => {
    const phone = { ...rice, name: 'Phone X', unit: 'Pieces', trackSerials: true };
    expect(fieldProblemMessage('quantity-whole', '', phone)).toBe('Phone X is counted in whole Pieces because it tracks serial numbers.');
    expect(offersAllowDecimals(phone)).toBe(false);
    expect(wholeQuantityAdminNote(phone)).toBeNull();
  });

  it('without rights: no button, and the admin is named', () => {
    const staff = { ...rice, canEdit: false };
    expect(fieldProblemMessage('quantity-whole', '', staff)).toBe('Basmati Rice 5kg bag is sold in whole Pieces.');
    expect(offersAllowDecimals(staff)).toBe(false);
    expect(wholeQuantityAdminNote(staff)).toBe('Ask your admin to allow decimals for this product.');
  });

  it('words the bar by Create invoice', () => {
    expect(composerSubmitReason([{ kind: 'quantity-whole', line: 1, product: rice }]))
      .toBe('Line 1: Basmati Rice 5kg bag is sold in whole Pieces. Use a whole number or allow decimals.');
    expect(composerSubmitReason([{ kind: 'quantity-whole', line: 2, product: rice }, { kind: 'price-min', line: 2 }]))
      .toBe('Line 2: Basmati Rice 5kg bag is sold in whole Pieces. Use a whole number or allow decimals. 1 more to fix.');
  });

  it('words the bar for serial-tracked and no-rights lines without promising a fix they cannot use', () => {
    expect(composerSubmitReason([{ kind: 'quantity-whole', line: 1, product: { ...rice, trackSerials: true } }]))
      .toBe('Line 1: Basmati Rice 5kg bag is counted in whole Pieces because it tracks serial numbers.');
    expect(composerSubmitReason([{ kind: 'quantity-whole', line: 1, product: { ...rice, canEdit: false } }]))
      .toBe('Line 1: Basmati Rice 5kg bag is sold in whole Pieces. Use a whole number or ask your admin to allow decimals.');
  });

  it('gives the count its own sentence after a two-sentence lead, and keeps ", and" after one sentence (#1257)', () => {
    const more = { kind: 'price-min' as const, line: 1 };
    expect(composerSubmitReason([{ kind: 'quantity-whole', line: 1, product: { ...rice, canEdit: false } }, more]))
      .toBe('Line 1: Basmati Rice 5kg bag is sold in whole Pieces. Use a whole number or ask your admin to allow decimals. 1 more to fix.');
    expect(composerSubmitReason([{ kind: 'quantity-whole', line: 1, product: { ...rice, trackSerials: true } }, more]))
      .toBe('Line 1: Basmati Rice 5kg bag is counted in whole Pieces because it tracks serial numbers, and 1 more to fix.');
    expect(composerSubmitReason([{ kind: 'quantity-whole', line: 1 }, more]))
      .toBe('Use a whole number for line 1, and 1 more to fix.');
  });

  it('half a kilo on a whole-number product gets the whole-number message, not "1 or more" (#1257)', () => {
    expect(quantityProblem('0.5', false)).toBe('quantity-whole');
    expect(composerSubmitReason([{ kind: quantityProblem('0.5', false)!, line: 1, product: rice }]))
      .toBe('Line 1: Basmati Rice 5kg bag is sold in whole Pieces. Use a whole number or allow decimals.');
  });

  it('falls back to the old bar sentence with no product', () => {
    expect(composerSubmitReason([{ kind: 'quantity-whole', line: 1 }])).toBe('Use a whole number for line 1.');
  });
});

describe('a name typed on a line and not picked (#1297)', () => {
  it('words the line: empty box, not saved, several', () => {
    expect(fieldProblemMessage('product')).toBe('Pick an item, or type a new name');
    expect(unsavedItemMessage('Basmati Rice 5kg')).toBe('“Basmati Rice 5kg” isn\'t saved as an item yet.');
    expect(addItemButtonLabel('Basmati Rice 5kg')).toBe('Add “Basmati Rice 5kg” as a new item');
    expect(ambiguousItemMessage('Rice', 2)).toBe('Pick one: 2 items match “Rice”.');
    expect(ambiguousItemMessage('Toor', 1)).toBe('1 item matches “Toor”. Pick it from the list.');
  });

  it('names the one unsaved line in the bar', () => {
    expect(composerSubmitReason([{ kind: 'item-unsaved', line: 2, name: 'Basmati Rice 5kg' }]))
      .toBe('“Basmati Rice 5kg” isn\'t saved yet.');
    expect(composerSubmitReason([{ kind: 'item-unsaved', line: 2, name: 'Basmati Rice 5kg' }, { kind: 'quantity-min', line: 3 }]))
      .toBe('“Basmati Rice 5kg” isn\'t saved yet, and 1 more to fix.');
  });

  it('names two or more unsaved lines in one sentence, like the missing serials', () => {
    const three: ComposerProblem[] = [
      { kind: 'item-unsaved', line: 4, name: 'Parle-G 800g' },
      { kind: 'item-unsaved', line: 2, name: 'Tata Salt 1kg' },
      { kind: 'item-unsaved', line: 3, name: 'Fortune Oil 1L' },
    ];
    expect(composerSubmitReason(three)).toBe('3 items aren\'t saved yet (lines 2, 3 and 4).');
    expect(composerSubmitReason(three.slice(1))).toBe('2 items aren\'t saved yet (lines 2 and 3).');
    expect(composerSubmitReason([...three, { kind: 'price-min', line: 3 }, { kind: 'discount-max', line: 5 }]))
      .toBe('3 items aren\'t saved yet (lines 2, 3 and 4), and 2 more to fix.');
    expect(unsavedItemsSentence([2, 3, 4])).toBe('3 items aren\'t saved yet (lines 2, 3 and 4).');
  });

  it('says "Pick one" in the bar when several items match first', () => {
    expect(composerSubmitReason([{ kind: 'item-ambiguous', line: 2, name: 'Rice', count: 2 }]))
      .toBe('Pick one: 2 items match “Rice”.');
    expect(composerSubmitReason([{ kind: 'item-ambiguous', line: 2, name: 'Rice', count: 2 }, { kind: 'item-unsaved', line: 3, name: 'Tata Salt 1kg' }]))
      .toBe('Pick one: 2 items match “Rice”, and 1 more to fix.');
  });

  it('says "Pick an item" for an empty box, and for a name still being checked', () => {
    expect(composerSubmitReason([{ kind: 'product', line: 4 }])).toBe('Pick an item for line 4.');
    expect(composerSubmitReason([{ kind: 'item-pending', line: 4 }])).toBe('Pick an item for line 4.');
  });

  it('cuts a long name to 40 characters in the bar too', () => {
    expect(composerSubmitReason([{ kind: 'item-unsaved', line: 2, name: `${'A'.repeat(40)}BCD` }]))
      .toBe(`“${'A'.repeat(40)}…” isn't saved yet.`);
  });

  it('keeps a line\'s item problem before its quantity and price', () => {
    expect(inPageOrder([{ kind: 'price-min', line: 2 }, { kind: 'item-unsaved', line: 2, name: 'X' }]).map((problem) => problem.kind))
      .toEqual(['item-unsaved', 'price-min']);
  });
});

/* #1252: a name typed in the Customer (or Supplier) box and not picked. */
describe('typed customer name', () => {
  it('words the unsaved name, its button and the matches', () => {
    expect(unsavedCustomerMessage('Sharma Ji')).toBe('“Sharma Ji” isn\'t saved yet.');
    expect(addCustomerButtonLabel('Sharma Ji')).toBe('Add “Sharma Ji” as a new customer');
    expect(addCustomerButtonLabel('Sharma Ji', 'supplier')).toBe('Add “Sharma Ji” as a new supplier');
    expect(ambiguousCustomerMessage('Ramesh', 2)).toBe('Pick one: 2 customers match “Ramesh”.');
    expect(ambiguousCustomerMessage('Ramesh', 3, 'supplier')).toBe('Pick one: 3 suppliers match “Ramesh”.');
    expect(ambiguousCustomerMessage('Gupta', 1)).toBe('1 customer matches “Gupta”. Pick it from the list.');
  });

  it('cuts a long name to 40 characters and an ellipsis', () => {
    const long = 'A'.repeat(45);
    expect(unsavedCustomerMessage(long)).toBe(`“${'A'.repeat(40)}…” isn't saved yet.`);
  });

  it('says the same in the bar, short, with the count of the rest', () => {
    expect(composerSubmitReason([{ kind: 'customer-unsaved', name: 'Sharma Ji' }])).toBe('“Sharma Ji” isn\'t saved yet.');
    expect(composerSubmitReason([{ kind: 'customer-unsaved', name: 'Sharma Ji' }, { kind: 'product', line: 1 }]))
      .toBe('“Sharma Ji” isn\'t saved yet, and 1 more to fix.');
    expect(composerSubmitReason([{ kind: 'customer-ambiguous', name: 'Ramesh', count: 2 }, { kind: 'product', line: 1 }]))
      .toBe('Pick one: 2 customers match “Ramesh”, and 1 more to fix.');
    expect(composerSubmitReason([{ kind: 'customer-ambiguous', name: 'Ramesh', count: 2 }], 'supplier'))
      .toBe('Pick one: 2 suppliers match “Ramesh”.');
  });

  it('keeps the bar of an empty box as it was', () => {
    expect(composerSubmitReason([{ kind: 'customer' }])).toBe('Choose a customer.');
  });

  it('puts the customer first, before the lines', () => {
    const order = inPageOrder([{ kind: 'price-min', line: 1 }, { kind: 'customer-unsaved', name: 'X' }, { kind: 'product', line: 1 }]);
    expect(order.map((problem) => problem.kind)).toEqual(['customer-unsaved', 'product', 'price-min']);
  });
});

/* #1393 point 6: the bar says what the field says when the customer lookup failed. Agent notes, test 5. */
describe('a failed customer lookup in the bar', () => {
  it('is the field\'s first sentence, as the other bar lines', () => {
    expect(composerSubmitReason([{ kind: 'customer-lookup-failed', name: 'Patel Brothers' }])).toBe('Couldn\'t check “Patel Brothers”.');
    expect(lookupFailedCustomerMessage('Patel Brothers').startsWith(`${lookupFailedCustomerSentence('Patel Brothers')}.`)).toBe(true);
  });

  it('comes first, with the customer\'s other problems', () => {
    const order = inPageOrder([{ kind: 'product', line: 1 }, { kind: 'customer-lookup-failed', name: 'X' }]);
    expect(order.map((problem) => problem.kind)).toEqual(['customer-lookup-failed', 'product']);
  });

  it('a supplier bill says the same', () => {
    expect(composerSubmitReason([{ kind: 'customer-lookup-failed', name: 'Patel Brothers' }], 'supplier')).toBe('Couldn\'t check “Patel Brothers”.');
  });
});

describe('line and bill totals at or above ₹10 crore (#1518)', () => {
  it('flags amounts at or above MONEY_LIMIT - 0.005 and allows amounts just below', () => {
    expect(MONEY_LIMIT).toBe(100_000_000);
    expect(isMoneyTooLarge(99_999_999.16)).toBe(false);
    expect(isMoneyTooLarge(99_999_999.99)).toBe(false);
    expect(isMoneyTooLarge(99_999_999.994)).toBe(false);
    expect(isMoneyTooLarge(99_999_999.995)).toBe(true);
    expect(isMoneyTooLarge(100_000_000)).toBe(true);
    expect(isMoneyTooLarge(117_999_998.82)).toBe(true);
  });

  it('flags a line when its amount or unit price alone is too large', () => {
    // 84,745,762 at ₹1 + 18% GST = ₹9,99,99,999.16 (just under)
    const under = computeLineTotal({ unitPrice: 1, quantity: 84_745_762, gstRate: 18, taxInclusive: false }).lineTotal;
    expect(lineAmountProblem(under, 1)).toBeNull();

    // 99,999,999 at ₹1 + 18% GST = ₹11,79,99,998.82 (over)
    const over = computeLineTotal({ unitPrice: 1, quantity: 99_999_999, gstRate: 18, taxInclusive: false }).lineTotal;
    expect(lineAmountProblem(over, 1)).toBe('line-amount-max');

    // Price 99,999,999 with qty 1 + 18% GST -> lineTotal over limit
    const highPriceWithGst = computeLineTotal({ unitPrice: 99_999_999, quantity: 1, gstRate: 18, taxInclusive: false }).lineTotal;
    expect(lineAmountProblem(highPriceWithGst, 99_999_999)).toBe('line-amount-max');

    // Unit price alone at the limit even when lineTotal is under (e.g. fractional qty 0.5)
    expect(lineAmountProblem(50_000_000, 100_000_000)).toBe('line-amount-max');
    expect(lineAmountProblem(50_000_000, 99_999_999.995)).toBe('line-amount-max');
    expect(lineAmountProblem(50_000_000, 99_999_999.994)).toBeNull();
  });

  it('flags the bill total only when no line already has line-amount-max', () => {
    expect(billTotalProblem(99_999_999.994, false)).toBeNull();
    expect(billTotalProblem(99_999_999.995, false)).toBe('bill-total-max');
    expect(billTotalProblem(118_000_000, false)).toBe('bill-total-max');
    expect(billTotalProblem(118_000_000, true)).toBeNull();
  });

  it('formats the limit without .00 in INR and other currencies', () => {
    expect(formatMoneyLimit('INR')).toBe('₹10,00,00,000');
    expect(formatMoneyLimit('USD')).toBe('$100,000,000');
  });

  it('words line-amount-max under Quantity and in the strip', () => {
    expect(fieldProblemMessage('line-amount-max')).toBe('Line is too large. Keep it under ₹10,00,00,000');
    expect(composerSubmitReason([{ kind: 'line-amount-max', line: 1 }]))
      .toBe('Line 1 is too large: keep it under ₹10,00,00,000. Lower the quantity or price.');
    expect(composerSubmitReason([
      { kind: 'line-amount-max', line: 1 },
      { kind: 'price-min', line: 2 },
    ])).toBe('Line 1 is too large: keep it under ₹10,00,00,000. Lower the quantity or price, and 1 more to fix.');

    const usd = formatMoneyLimit('USD');
    expect(fieldProblemMessage('line-amount-max', '', undefined, '', usd))
      .toBe('Line is too large. Keep it under $100,000,000');
    expect(composerSubmitReason([{ kind: 'line-amount-max', line: 2, moneyLimit: usd }]))
      .toBe('Line 2 is too large: keep it under $100,000,000. Lower the quantity or price.');
  });

  it('words bill-total-max for bills and quotations, in INR and other currencies', () => {
    expect(fieldProblemMessage('bill-total-max')).toBeNull();
    expect(composerSubmitReason([{ kind: 'bill-total-max' }]))
      .toBe('This bill is too large: the total must stay under ₹10,00,00,000. Lower a quantity or price, or split it into two bills.');
    expect(composerSubmitReason([{ kind: 'bill-total-max', documentWord: 'quotation' }]))
      .toBe('This quotation is too large: the total must stay under ₹10,00,00,000. Lower a quantity or price, or split it into two quotations.');
    expect(composerSubmitReason([{ kind: 'bill-total-max', moneyLimit: formatMoneyLimit('USD') }]))
      .toBe('This bill is too large: the total must stay under $100,000,000. Lower a quantity or price, or split it into two bills.');
  });

  it('sorts line-amount-max at rank 2 and bill-total-max after every line and bill discount', () => {
    const problems: ComposerProblem[] = [
      { kind: 'bill-total-max' },
      { kind: 'bill-discount-max' },
      { kind: 'price-min', line: 1 },
      { kind: 'line-amount-max', line: 1 },
      { kind: 'product', line: 1 },
    ];
    expect(inPageOrder(problems).map((problem) => problem.kind))
      .toEqual(['product', 'line-amount-max', 'price-min', 'bill-discount-max', 'bill-total-max']);
  });
});

describe('zero-total bill confirmation (#1543)', () => {
  it('opens at ₹0.00 for sales and purchase bills, not at ₹0.01, and not for quotations', () => {
    expect(isZeroTotalBill({ voucherType: 'sales', hasPickedLine: true, total: 0 })).toBe(true);
    expect(isZeroTotalBill({ voucherType: 'purchase', hasPickedLine: true, total: 0 })).toBe(true);
    expect(isZeroTotalBill({ voucherType: 'sales', hasPickedLine: true, total: 0.01 })).toBe(false);
    expect(isZeroTotalBill({ voucherType: 'sales', hasPickedLine: false, total: 0 })).toBe(false);
    expect(isZeroTotalBill({ voucherType: 'quotation', hasPickedLine: true, total: 0 })).toBe(false);
    expect(isZeroTotalBill({ voucherType: 'proforma', hasPickedLine: true, total: 0 })).toBe(false);
    expect(isZeroTotalBill({ voucherType: 'receipt', hasPickedLine: true, total: 0 })).toBe(false);
    expect(isZeroTotalBill({ voucherType: 'payment', hasPickedLine: true, total: 0 })).toBe(false);
  });

  it('formats the dialog copy with the company currency symbol', () => {
    expect(zeroTotalBillCopy('INR')).toEqual({
      title: 'Save a bill of ₹0.00?',
      message: "Every line on this bill adds up to ₹0. That's fine for free samples. If a price or quantity is missing, go back and fix it.",
      confirmText: 'Save ₹0 bill',
      cancelText: 'Go back',
    });
    expect(zeroTotalBillCopy('USD')).toEqual({
      title: 'Save a bill of $0.00?',
      message: "Every line on this bill adds up to $0. That's fine for free samples. If a price or quantity is missing, go back and fix it.",
      confirmText: 'Save $0 bill',
      cancelText: 'Go back',
    });
  });
});
