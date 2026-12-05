import { describe, expect, it } from 'vitest';
import { isTypedOver, knownPick, matchTypedItem, productsContaining, shortItemName, typingDropsPick } from './typedItemMatch';

/* #1297: a name typed into a bill line's item box and not picked. */
const products = [
  { id: 1, name: 'Basmati Rice 5kg', sku: 'BASMATI-RICE-5KG' },
  { id: 2, name: 'Brown Rice 1kg', sku: 'BR-1' },
  { id: 3, name: 'Toor Dal 1kg', sku: 'TOOR-DAL-1KG' },
  { id: 4, name: 'Atta 10kg', sku: 'ATTA10' },
  { id: 5, name: 'Atta 10kg', sku: 'ATTA10-B' },
];

describe('matchTypedItem', () => {
  it('picks the one item whose name is the typed text, in any case and with spaces around', () => {
    expect(matchTypedItem('Basmati Rice 5kg', products)).toEqual({ kind: 'exact', product: products[0] });
    expect(matchTypedItem('basmati rice 5kg', products)).toEqual({ kind: 'exact', product: products[0] });
    expect(matchTypedItem('  BASMATI RICE 5KG  ', products)).toEqual({ kind: 'exact', product: products[0] });
  });

  it('picks by SKU, and by the box label "Name (SKU)"', () => {
    expect(matchTypedItem('toor-dal-1kg', products)).toEqual({ kind: 'exact', product: products[2] });
    expect(matchTypedItem('Brown Rice 1kg (BR-1)', products)).toEqual({ kind: 'exact', product: products[1] });
  });

  it('says none when nothing is saved under the name', () => {
    expect(matchTypedItem('Tata Salt 1kg', products)).toEqual({ kind: 'none' });
    expect(matchTypedItem('Tata Salt 1kg', [])).toEqual({ kind: 'none' });
  });

  it('says several when the text is part of two or more items and none exactly', () => {
    expect(matchTypedItem('Rice', products)).toEqual({ kind: 'several', count: 2 });
    expect(matchTypedItem(' rice ', products)).toEqual({ kind: 'several', count: 2 });
  });

  it('says several when two items have exactly that name', () => {
    expect(matchTypedItem('atta 10kg', products)).toEqual({ kind: 'several', count: 2 });
  });

  it('treats a part of only one item as that item to pick, not a new name: "Toor"', () => {
    expect(matchTypedItem('Toor', products)).toEqual({ kind: 'several', count: 1 });
  });

  it('counts an item once when it comes from both the server and the loaded list', () => {
    expect(matchTypedItem('basmati rice 5kg', [products[0], ...products])).toEqual({ kind: 'exact', product: products[0] });
    expect(productsContaining('rice', [products[0], ...products])).toHaveLength(2);
  });

  it('has nothing to say about an empty box', () => {
    expect(matchTypedItem('   ', products)).toEqual({ kind: 'empty' });
  });
});

describe('shortItemName', () => {
  it('keeps names up to 40 characters and cuts longer ones to 40 and "…"', () => {
    expect(shortItemName(' Tata Salt 1kg ')).toBe('Tata Salt 1kg');
    const forty = 'A'.repeat(40);
    expect(shortItemName(forty)).toBe(forty);
    expect(shortItemName(`${forty}BCD`)).toBe(`${forty}…`);
  });
});

/* #1374: the text in a picked item's box is no longer that item. */
describe('isTypedOver', () => {
  const toor = { name: 'Toor Dal 1kg', sku: 'TOOR1' };
  it('is false for the name, in any case or spacing, and for the box label', () => {
    expect(isTypedOver('Toor Dal 1kg', toor)).toBe(false);
    expect(isTypedOver('  toor   dal 1KG ', toor)).toBe(false);
    expect(isTypedOver('Toor Dal 1kg (TOOR1)', toor)).toBe(false);
  });
  it('is true for another name, a cut name and empty text', () => {
    expect(isTypedOver('Moong Dal 1kg', toor)).toBe(true);
    expect(isTypedOver('Toor Dal 1k', toor)).toBe(true);
    expect(isTypedOver('', toor)).toBe(true);
  });
});

/* #1374 (Vikram's must 1): the page loads at most 500 products; the box also lists the server's search. */
describe('knownPick', () => {
  const loaded = [{ id: 1, name: 'Toor Dal 1kg', sku: 'TOOR1' }];
  const pastThePage = { id: 777, name: 'Chana Dal 1kg', sku: 'CHANA1' };

  it('finds the value in the page\'s products', () => {
    expect(knownPick(loaded, '1', null)).toBe(loaded[0]);
  });

  it('falls back to the item the box itself picked, when the page doesn\'t have it', () => {
    expect(knownPick(loaded, '777', pastThePage)).toBe(pastThePage);
  });

  it('is undefined for an item neither has (a saved line past the page), another pick, or no value', () => {
    expect(knownPick(loaded, '777', null)).toBeUndefined();
    expect(knownPick(loaded, '778', pastThePage)).toBeUndefined();
    expect(knownPick(loaded, '', pastThePage)).toBeUndefined();
  });
});

describe('typingDropsPick', () => {
  const chana = { name: 'Chana Dal 1kg', sku: 'CHANA1' };

  it('drops a pick from the server\'s search, known through the box, when another name is typed over it', () => {
    const known = knownPick([], '777', { id: 777, ...chana });
    expect(typingDropsPick('777', 'Moong Dal', known)).toBe(true);
    expect(typingDropsPick('777', 'chana dal 1kg', known)).toBe(false);
  });

  it('drops the pick on any key when the line\'s item isn\'t known (edit or duplicate past the page)', () => {
    expect(typingDropsPick('777', 'M', undefined)).toBe(true);
    expect(typingDropsPick('777', '', undefined)).toBe(true);
  });

  it('does nothing with no pick', () => {
    expect(typingDropsPick('', 'Moong', undefined)).toBe(false);
    expect(typingDropsPick('', 'Moong', chana)).toBe(false);
  });
});
