type QtyBox = { disabled?: boolean; focus: (options?: FocusOptions) => void; select?: () => void };

/**
 * After a new item is saved from a bill line (issue 1912), the cursor goes to
 * that line's Qty box with its text selected, the next thing to fill. Focusing
 * Qty also closes the item list, which opens when the item box gets focus.
 * A quantity that follows serial numbers is disabled and is left alone.
 * Returns whether the box took focus.
 */
export function focusLineQty(doc: { getElementById: (id: string) => QtyBox | null }, lineId: number): boolean {
  const box = doc.getElementById(`invoice-quantity-${lineId}`);
  if (!box || box.disabled) return false;
  box.focus();
  box.select?.();
  return true;
}
