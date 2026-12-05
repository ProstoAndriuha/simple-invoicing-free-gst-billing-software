import { describe, expect, it } from 'vitest';
import {
  EMPTY_TEXT_STYLES,
  effectivePartStyle,
  hasHighlights,
  PART_COLOURS,
  resetHighlights,
  TEXT_COLOURS,
  textColourHex,
  textStylesFromProfile,
  textStylesPayload,
  withPartValue,
} from './invoiceTextStyles';

describe('invoiceTextStyles', () => {
  it("uses Naina's preset colours, with more for the description", () => {
    expect(TEXT_COLOURS.map((c) => [c.label, c.hex])).toEqual([
      ['Black', '#1f2937'], ['Grey', '#4b5563'], ['Design colour', '#1a56db'],
      ['Red', '#b91c1c'], ['Green', '#15803d'], ['Blue', '#1d4ed8'],
    ]);
    expect(PART_COLOURS.serials).toEqual(['black', 'design', 'red', 'green']);
    expect(PART_COLOURS.item_name).toEqual(['black', 'design', 'red', 'green']);
    expect(PART_COLOURS.description).toEqual(['black', 'grey', 'design', 'red', 'green', 'blue']);
  });

  it('reads a response, dropping anything unknown', () => {
    expect(textStylesFromProfile(undefined)).toEqual(EMPTY_TEXT_STYLES);
    expect(textStylesFromProfile({
      serials: { bold: true, italic: null, colour: 'grey' },
      description: { bold: null, italic: null, colour: 'blue', underline: true, size: 'same' },
      font: 'serif',
    })).toEqual({
      ...EMPTY_TEXT_STYLES,
      serials: { bold: true, italic: null, colour: null },
      description: { bold: null, italic: null, colour: 'blue', underline: true, size: 'same' },
      font: 'serif',
    });
  });

  it("shows each design's own look when nothing is chosen", () => {
    expect(effectivePartStyle(EMPTY_TEXT_STYLES, 'modern', 'item_name')).toMatchObject({ bold: true, italic: false, colour: 'black' });
    expect(effectivePartStyle(EMPTY_TEXT_STYLES, 'modern', 'description')).toMatchObject({ italic: false, colour: 'grey', size: 'smaller' });
    expect(effectivePartStyle(EMPTY_TEXT_STYLES, 'classic', 'description')).toMatchObject({ italic: true, colour: 'black' });
  });

  it("stores only what differs from the design's own look", () => {
    let styles = withPartValue(EMPTY_TEXT_STYLES, 'modern', 'serials', 'bold', true);
    styles = withPartValue(styles, 'modern', 'serials', 'colour', 'red');
    expect(textStylesPayload(styles)).toEqual({ serials: { bold: true, colour: 'red' } });
    // Back to the default: nothing is stored.
    styles = withPartValue(styles, 'modern', 'serials', 'colour', 'black');
    styles = withPartValue(styles, 'modern', 'serials', 'bold', false);
    expect(textStylesPayload(styles)).toEqual({});
    // Upright is Modern's description, but Classic's is italic.
    expect(withPartValue(EMPTY_TEXT_STYLES, 'modern', 'description', 'italic', false).description.italic).toBeNull();
    expect(withPartValue(EMPTY_TEXT_STYLES, 'classic', 'description', 'italic', false).description.italic).toBe(false);
  });

  it('prints design colour as the accent in Modern and black in Classic', () => {
    expect(textColourHex('design', 'modern', '#9f1239')).toBe('#9f1239');
    expect(textColourHex('design', 'classic', '#9f1239')).toBe('#1f2937');
    const styles = withPartValue(EMPTY_TEXT_STYLES, 'modern', 'serials', 'colour', 'design');
    expect(effectivePartStyle(styles, 'classic', 'serials').colour).toBe('black');
  });

  it('resets the highlights but keeps the font', () => {
    const styles = { ...withPartValue(EMPTY_TEXT_STYLES, 'modern', 'item_name', 'italic', true), font: 'serif' as const };
    expect(hasHighlights(styles)).toBe(true);
    expect(resetHighlights(styles)).toEqual({ ...EMPTY_TEXT_STYLES, font: 'serif' });
    expect(hasHighlights(resetHighlights(styles))).toBe(false);
  });

  it('sends Noto Sans as nothing chosen', () => {
    expect(textStylesPayload({ ...EMPTY_TEXT_STYLES, font: 'sans' })).toEqual({});
    expect(textStylesPayload({ ...EMPTY_TEXT_STYLES, font: 'serif' })).toEqual({ font: 'serif' });
  });
});
