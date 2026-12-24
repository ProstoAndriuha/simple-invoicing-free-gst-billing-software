import { describe, expect, it, vi } from 'vitest';
import { focusLineQty } from './focusLineQty';

function fakeBox(disabled = false) {
  return { disabled, focus: vi.fn(), select: vi.fn() };
}

describe('focus after saving a new item from a bill line (issue 1912)', () => {
  it('puts the cursor in that line\'s Qty box with its text selected', () => {
    const qty = fakeBox();
    const getElementById = vi.fn((id: string) => (id === 'invoice-quantity-7' ? qty : null));
    expect(focusLineQty({ getElementById }, 7)).toBe(true);
    expect(getElementById).toHaveBeenCalledWith('invoice-quantity-7');
    expect(qty.focus).toHaveBeenCalledTimes(1);
    expect(qty.select).toHaveBeenCalledTimes(1);
  });

  it('leaves a quantity that follows serial numbers alone', () => {
    const qty = fakeBox(true);
    expect(focusLineQty({ getElementById: () => qty }, 7)).toBe(false);
    expect(qty.focus).not.toHaveBeenCalled();
  });

  it('does nothing when the line is gone', () => {
    expect(focusLineQty({ getElementById: () => null }, 7)).toBe(false);
  });
});
