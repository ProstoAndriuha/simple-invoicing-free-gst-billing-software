/**
 * Typing an invoice line from the keyboard (#1219): Enter moves along the line
 * and on to the next one, and never submits the bill. A line added that way and
 * left empty is dropped on save. Pure, so the rules can be tested without a DOM.
 */
import type { InvoiceFormItem } from './types';

/** The line fields Enter moves between. Any other input on a line ("other") only stops the submit. */
export type LineEnterField = 'quantity' | 'price' | 'discount' | 'other';

export type LineEnterAction =
  /** Focus this field of the line at `index` (0-based). */
  | { kind: 'focus'; field: 'price' | 'product'; index: number }
  /** Add a line after the last one and focus its item box. */
  | { kind: 'add-line' }
  /** Stay put: Enter here does nothing but must not submit the form. */
  | { kind: 'stay' };

/** Which line field an input is, from its id (`invoice-quantity-3`, `invoice-price-3`, `item-disc-value-3`). */
export function lineEnterField(inputId: string): LineEnterField {
  if (inputId.startsWith('invoice-quantity-')) return 'quantity';
  if (inputId.startsWith('invoice-price-')) return 'price';
  if (inputId.startsWith('item-disc-value-')) return 'discount';
  return 'other';
}

/**
 * Enter in Qty goes to Price. Enter in Price, or in an open discount box, goes
 * to the next line's item box, and on the last line adds a line first.
 */
export function lineEnterAction(field: LineEnterField, index: number, lineCount: number): LineEnterAction {
  if (field === 'quantity') return { kind: 'focus', field: 'price', index };
  if (field === 'price' || field === 'discount') {
    return index >= lineCount - 1 ? { kind: 'add-line' } : { kind: 'focus', field: 'product', index: index + 1 };
  }
  return { kind: 'stay' };
}

/**
 * A line nobody has started: no item, price, discount, note or serial, and no
 * item that was typed over (#1374). The quantity is left out, as a new line
 * starts at 1.
 */
export function lineIsBlank(
  item: Pick<InvoiceFormItem, 'productId' | 'unit_price' | 'description' | 'discount_value' | 'serials' | 'droppedPick'>,
): boolean {
  return !item.productId
    && !item.droppedPick
    && item.unit_price.trim() === ''
    && item.description.trim() === ''
    && item.discount_value.trim() === ''
    && item.serials.length === 0;
}

/**
 * The lines a save sends. Blank lines are dropped, so adding a line with Enter
 * never blocks saving, unless every line is blank: then they stay, and the
 * missing item is marked on the line as before.
 */
export function linesToSave<T extends Parameters<typeof lineIsBlank>[0]>(items: readonly T[]): T[] {
  const started = items.filter((item) => !lineIsBlank(item));
  return started.length > 0 ? started : [...items];
}

/**
 * A blank line that the save will drop, so its item box is not required.
 * `started` counts more as a start than the line's fields: on the invoice, a
 * name typed in the item box (#1297), so that line is never dropped unsaid.
 */
export function lineDroppedOnSave<T extends Parameters<typeof lineIsBlank>[0]>(
  item: T,
  items: readonly T[],
  started: (line: T) => boolean = () => false,
): boolean {
  const blank = (line: T) => lineIsBlank(line) && !started(line);
  return blank(item) && items.some((other) => !blank(other));
}

/**
 * The composer holds a bill someone has started (#1313): a customer is picked,
 * or a line has anything in it beyond what the composer filled in by itself
 * (`autoFilled`), including a name typed in its item box.
 */
export function billHasUnsavedWork(
  ledgerId: string,
  items: readonly (Parameters<typeof lineIsBlank>[0] & Pick<InvoiceFormItem, 'autoFilled' | 'typedName'>)[],
): boolean {
  if (ledgerId) return true;
  return items.some((item) => (!lineIsBlank(item) && !item.autoFilled) || (item.typedName ?? '').trim() !== '');
}
