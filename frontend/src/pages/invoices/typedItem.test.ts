import { describe, expect, it } from 'vitest';
import { autoPickedPrice, itemNotice, itemProblem, linePickedWith, lineUnpicked, nextUnsavedLineId, pickReturned, priceAfterAdd, priceAfterUnpick, recheckTypedLines, sheetPriceFromLine } from './typedItem';

/* #1297: what a bill line says under its item box. */
describe('itemProblem', () => {
  it('has none once an item is picked', () => {
    expect(itemProblem('7', 'Tata Salt 1kg', { name: 'Tata Salt 1kg', result: 'unsaved' })).toBeNull();
  });

  it('is the empty-box problem when nothing is typed', () => {
    expect(itemProblem('', '', undefined)).toEqual({ kind: 'product' });
    expect(itemProblem('', '   ', undefined)).toEqual({ kind: 'product' });
    expect(itemProblem('', undefined, undefined)).toEqual({ kind: 'product' });
  });

  it('names the typed text once the box was left with it', () => {
    expect(itemProblem('', 'Tata Salt 1kg ', { name: 'Tata Salt 1kg', result: 'unsaved' }))
      .toEqual({ kind: 'item-unsaved', name: 'Tata Salt 1kg' });
    expect(itemProblem('', 'Rice', { name: 'Rice', result: 'several', count: 2 }))
      .toEqual({ kind: 'item-ambiguous', name: 'Rice', count: 2 });
  });

  it('says nothing yet while the name is being typed, changed, or checked with the server', () => {
    expect(itemProblem('', 'Tata Salt', undefined)).toEqual({ kind: 'item-pending' });
    expect(itemProblem('', 'Tata Salt 1kg', { name: 'Tata Salt', result: 'unsaved' })).toEqual({ kind: 'item-pending' });
    expect(itemProblem('', 'Tata Salt 1kg', { name: 'Tata Salt 1kg', result: 'pending' })).toEqual({ kind: 'item-pending' });
  });
});

describe('itemNotice: hint before Create invoice, error after', () => {
  const unsaved = { kind: 'item-unsaved', name: 'Tata Salt 1kg' } as const;
  const several = { kind: 'item-ambiguous', name: 'Rice', count: 2 } as const;

  it('is a grey hint when the box is left with a name that is not saved, before any save', () => {
    expect(itemNotice(unsaved, false)).toEqual({ tone: 'hint', problem: unsaved });
    expect(itemNotice(several, false)).toEqual({ tone: 'hint', problem: several });
  });

  it('turns into the red error, same text, once Create invoice was refused for the line', () => {
    expect(itemNotice(unsaved, true)).toEqual({ tone: 'error', problem: unsaved });
    expect(itemNotice(several, true)).toEqual({ tone: 'error', problem: several });
  });

  it('shows the empty-box message only after a refused save', () => {
    expect(itemNotice({ kind: 'product' }, false)).toBeNull();
    expect(itemNotice({ kind: 'product' }, true)).toEqual({ tone: 'error', problem: { kind: 'product' } });
  });

  it('shows nothing while the name is still being typed or checked', () => {
    expect(itemNotice({ kind: 'item-pending' }, false)).toBeNull();
    expect(itemNotice({ kind: 'item-pending' }, true)).toBeNull();
    expect(itemNotice(null, true)).toBeNull();
  });
});

describe('nextUnsavedLineId', () => {
  const lines = [
    { id: 1, unsaved: false },
    { id: 2, unsaved: true },
    { id: 3, unsaved: true },
    { id: 4, unsaved: false },
    { id: 5, unsaved: true },
  ];

  it('goes to the next line after the saved one that still has an unsaved name', () => {
    expect(nextUnsavedLineId(lines, 2)).toBe(3);
    expect(nextUnsavedLineId(lines, 3)).toBe(5);
    expect(nextUnsavedLineId(lines, 4)).toBe(5);
  });

  it('goes back to an earlier one when none is left after it', () => {
    expect(nextUnsavedLineId(lines, 5)).toBe(2);
  });

  it('never picks the line just saved, and is null when none is left', () => {
    expect(nextUnsavedLineId([{ id: 2, unsaved: true }], 2)).toBeNull();
    expect(nextUnsavedLineId([{ id: 1, unsaved: false }, { id: 2, unsaved: false }], 1)).toBeNull();
  });
});

/* Vikram's review of #1298. */
describe('autoPickedPrice', () => {
  it('keeps a price typed on the line when the page picks the item itself', () => {
    expect(autoPickedPrice('30', 28)).toBe('30');
    expect(autoPickedPrice('45', '50')).toBe('45');
  });

  it('takes the item\'s price when the line has none', () => {
    expect(autoPickedPrice('', 28)).toBe('28');
    expect(autoPickedPrice('  ', '28.50')).toBe('28.50');
  });
});

describe('sheetPriceFromLine', () => {
  it('carries the line\'s price on sales bills, quotations and proformas', () => {
    expect(sheetPriceFromLine({ productId: '', unit_price: '28' }, true)).toBe('28');
  });

  it('never carries a purchase line\'s cost into the selling price', () => {
    expect(sheetPriceFromLine({ productId: '', unit_price: '80' }, false)).toBe('');
  });

  it('never carries the price of an item picked earlier on the line', () => {
    expect(sheetPriceFromLine({ productId: '7', unit_price: '50' }, true)).toBe('');
  });
});

describe('recheckTypedLines', () => {
  const salt = { id: 9, name: 'Tata Salt 1kg', sku: 'SALT1', price: 28 };
  const rice = [{ id: 1, name: 'Basmati Rice', sku: 'R1', price: 90 }, { id: 2, name: 'Sona Rice', sku: 'R2', price: 60 }];
  const line = (id: number, typedName: string, unit_price: string, productId = '') => ({ id, productId, typedName, unit_price });

  it('picks another line typed with the new item\'s name, keeping that line\'s price, and drops its "isn\'t saved"', () => {
    const lines = [line(2, '', '28', '9'), line(5, 'tata salt 1kg', '30'), line(6, 'Tata Salt 1kg', '')];
    const checks = { 5: { name: 'tata salt 1kg', result: 'unsaved' as const }, 6: { name: 'Tata Salt 1kg', result: 'unsaved' as const } };
    const result = recheckTypedLines(lines, checks, [salt, ...rice]);
    expect(result.picked).toEqual([5, 6]);
    expect(result.lines[1]).toMatchObject({ productId: '9', unit_price: '30', typedName: '' });
    expect(result.lines[2]).toMatchObject({ productId: '9', unit_price: '28', typedName: '' });
    expect(result.checks).toEqual({});
  });

  it('leaves a line whose name still matches nothing as it was', () => {
    const lines = [line(3, 'Maggi', '14')];
    const checks = { 3: { name: 'Maggi', result: 'unsaved' as const } };
    const result = recheckTypedLines(lines, checks, [salt]);
    expect(result.picked).toEqual([]);
    expect(result.lines[0]).toBe(lines[0]);
    expect(result.checks).toEqual(checks);
  });

  it('turns a left line into "Pick one" when the new item makes its name match several', () => {
    const lines = [line(4, 'Rice', '')];
    const checks = { 4: { name: 'Rice', result: 'unsaved' as const } };
    expect(recheckTypedLines(lines, checks, rice).checks[4]).toEqual({ name: 'Rice', result: 'several', count: 2 });
  });

  it('says nothing new on a line whose box was never left', () => {
    expect(recheckTypedLines([line(4, 'Rice', '')], {}, rice).checks).toEqual({});
  });
});

/* Vikram's follow-ups on #1298. */
describe('priceAfterAdd', () => {
  it('keeps the cost typed on a purchase line after the item is added', () => {
    expect(priceAfterAdd('80', 120, false)).toBe('80');
  });

  it('fills an empty purchase line with the sheet\'s price', () => {
    expect(priceAfterAdd('', 120, false)).toBe('120');
  });

  it('takes the sheet\'s price when the line held another item (name typed over it)', () => {
    expect(priceAfterAdd('50', 120, false, true)).toBe('120');
  });

  it('takes the sheet\'s selling price on sales bills, quotations and proformas', () => {
    expect(priceAfterAdd('28', 30, true)).toBe('30');
  });
});

describe('linePickedWith', () => {
  const line = { id: 1, productId: '', unit_price: '45', typedName: 'Rice 1kg', autoFilled: true };
  const product = { id: 7, price: 50 };

  it('keeps a typed price when the page picks the item', () => {
    expect(linePickedWith(line, product, true)).toMatchObject({ productId: '7', unit_price: '45', typedName: '', autoFilled: false });
  });

  it('takes the item\'s price when the person picks it from the list', () => {
    expect(linePickedWith(line, product, false).unit_price).toBe('50');
  });
});

/* #1374: the name was typed over a picked item. With the pick dropped, the line is a typed name (#1297). */
describe('a name typed over a picked item', () => {
  it('is an unsaved name once the pick is dropped, not nothing', () => {
    expect(itemProblem('', 'Moong Dal 1kg', { name: 'Moong Dal 1kg', result: 'unsaved' })).toEqual({ kind: 'item-unsaved', name: 'Moong Dal 1kg' });
  });

  it('says how many items match, when several do', () => {
    expect(itemProblem('', 'Moong', { name: 'Moong', result: 'several', count: 3 })).toEqual({ kind: 'item-ambiguous', name: 'Moong', count: 3 });
  });

  it('shows nothing until the box is checked or the server has answered', () => {
    expect(itemProblem('', 'Moong Dal 1kg', undefined)).toEqual({ kind: 'item-pending' });
    expect(itemProblem('', 'Moong Dal 1kg', { name: 'Moong Dal 1kg', result: 'pending' })).toEqual({ kind: 'item-pending' });
  });

  it('is red once Create invoice was refused, with the same wording', () => {
    const problem = itemProblem('', 'Moong Dal 1kg', { name: 'Moong Dal 1kg', result: 'unsaved' });
    expect(itemNotice(problem, true)?.tone).toBe('error');
    expect(itemNotice(problem, false)?.tone).toBe('hint');
  });

  it('empties a price that is still the old item\'s catalogue price', () => {
    expect(priceAfterUnpick('140', 140)).toBe('');
    expect(priceAfterUnpick('140', '140.00')).toBe('');
    expect(priceAfterUnpick(' 140 ', 140)).toBe('');
  });

  it('keeps a price the person typed or changed, and an empty one', () => {
    expect(priceAfterUnpick('150', 140)).toBe('150');
    expect(priceAfterUnpick('', 140)).toBe('');
  });

  it('gives the item its catalogue price again when Escape puts it back on a line with the price emptied', () => {
    const line = { unit_price: priceAfterUnpick('140', 140), typedName: 'Moong' };
    expect(linePickedWith(line, { id: 3, price: 140 }, true)).toMatchObject({ productId: '3', unit_price: '140', typedName: '' });
  });

  it('keeps a typed price when Escape puts the item back', () => {
    expect(linePickedWith({ unit_price: priceAfterUnpick('150', 140), typedName: 'Moong' }, { id: 3, price: 140 }, true).unit_price).toBe('150');
  });
});

/* #1374 (Vikram's must 1): a saved line whose item isn't in the loaded products. */
describe('typing over an item that isn\'t known', () => {
  it('keeps the line\'s price, as it was saved', () => {
    expect(priceAfterUnpick('120', null)).toBe('120');
    expect(priceAfterUnpick('120', undefined)).toBe('120');
  });

  it('still drops the item, keeping it aside', () => {
    const line = { productId: '777', unit_price: '120', serials: [] as string[] };
    expect(lineUnpicked(line, null)).toEqual({ productId: '', unit_price: '120', serials: [], droppedPick: { productId: '777', serials: [] } });
  });
});

/* #1374 (Vikram's must 2): a price is kept when the box puts an item back (Escape, the name typed back). */
describe('the price when the box picks the item, after a pick was dropped', () => {
  it('keeps a saved price that differs from the catalogue price', () => {
    const saved = priceAfterUnpick('120', 140);
    expect(saved).toBe('120');
    expect(autoPickedPrice(saved, 140)).toBe('120');
  });

  it('takes the catalogue price back when the price was the catalogue\'s and was emptied', () => {
    expect(autoPickedPrice(priceAfterUnpick('140', 140), 140)).toBe('140');
  });

  it('keeps a typed price when another exact name is typed over the pick', () => {
    expect(autoPickedPrice(priceAfterUnpick('150', 140), 90)).toBe('150');
  });
});

/* #1374 (Vikram's must 4): serials stay with the dropped pick, per line. */
describe('serials of an item typed over', () => {
  const imeis = ['356938035643809', '356938035643810'];
  const line = { id: 2, productId: '7', unit_price: '140', serials: imeis, typedName: '', autoFilled: false };

  it('leave the line and wait with the dropped item', () => {
    const dropped = lineUnpicked(line, 140);
    expect(dropped.serials).toEqual([]);
    expect(dropped.droppedPick).toEqual({ productId: '7', serials: imeis });
  });

  it('come back when Escape or the name typed back puts the same item on the line', () => {
    const back = linePickedWith({ ...lineUnpicked(line, 140), typedName: 'Moo' }, { id: 7, price: 140 }, true);
    expect(back).toMatchObject({ productId: '7', unit_price: '140', serials: imeis, typedName: '' });
    expect(back.droppedPick).toBeUndefined();
  });

  it('come back when the same item is picked from the list again', () => {
    expect(linePickedWith(lineUnpicked(line, 140), { id: 7, price: 140 }, false).serials).toEqual(imeis);
  });

  it('are dropped when another item is picked, and do not come back with the first one after that', () => {
    const other = linePickedWith(lineUnpicked(line, 140), { id: 9, price: 90 }, false);
    expect(other.serials).toEqual([]);
    expect(other.droppedPick).toBeUndefined();
    expect(linePickedWith(lineUnpicked(other, 90), { id: 7, price: 140 }, false).serials).toEqual([]);
  });

  it('belong to their own line', () => {
    const otherLine = { ...line, id: 3, productId: '', serials: [] as string[], droppedPick: undefined };
    expect(pickReturned(otherLine, '7')).toEqual({});
  });

  it('come back when a new item saved from another line makes the typed name exact again', () => {
    const typedBack = { ...lineUnpicked(line, 140), typedName: 'Moong Dal 1kg' };
    const { lines } = recheckTypedLines([typedBack], {}, [{ id: 7, name: 'Moong Dal 1kg', sku: 'MOONG1', price: 140 }]);
    expect(lines[0]).toMatchObject({ productId: '7', serials: imeis });
  });
});
