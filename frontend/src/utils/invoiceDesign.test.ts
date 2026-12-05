import { describe, expect, it } from 'vitest';
import {
  DEFAULT_INVOICE_DESIGN,
  INVOICE_ACCENTS,
  INVOICE_DESIGNS,
  invoiceDesignFromProfile,
  invoiceDesignPreviewParams,
  invoiceDesignSaveBody,
  isInvoiceDesignDirty,
} from './invoiceDesign';
import { EMPTY_TEXT_STYLES } from './invoiceTextStyles';
import type { InvoiceDesignChoice } from '../types/api';

const base: InvoiceDesignChoice = {
  invoice_design: 'modern', invoice_accent: 'blue', invoice_logo_position: 'left', invoice_text_styles: EMPTY_TEXT_STYLES,
};

describe('invoiceDesign', () => {
  it('lists the six accents with their colours', () => {
    expect(INVOICE_ACCENTS.map((a) => [a.label, a.hex])).toEqual([
      ['Blue', '#1a56db'], ['Maroon', '#9f1239'], ['Green', '#15803d'],
      ['Orange', '#c2410c'], ['Purple', '#6d28d9'], ['Black', '#111827'],
    ]);
  });

  it('lists Standard, Modern, Classic in that order', () => {
    expect(INVOICE_DESIGNS.map((d) => d.value)).toEqual(['standard', 'modern', 'classic']);
  });

  it('falls back to the standard design when the response lacks the fields', () => {
    expect(DEFAULT_INVOICE_DESIGN).toBe('standard');
    expect(invoiceDesignFromProfile({})).toEqual({
      invoice_design: 'standard', invoice_accent: 'blue', invoice_logo_position: 'left', invoice_text_styles: EMPTY_TEXT_STYLES,
    });
    expect(invoiceDesignFromProfile(base)).toEqual(base);
  });

  it('is dirty when any of the design fields or the styles differ', () => {
    expect(isInvoiceDesignDirty(base, { ...base })).toBe(false);
    expect(isInvoiceDesignDirty({ ...base, invoice_design: 'classic' }, base)).toBe(true);
    expect(isInvoiceDesignDirty({ ...base, invoice_accent: 'green' }, base)).toBe(true);
    expect(isInvoiceDesignDirty({ ...base, invoice_logo_position: 'centre' }, base)).toBe(true);
    const bold = { ...EMPTY_TEXT_STYLES, serials: { ...EMPTY_TEXT_STYLES.serials, bold: true } };
    expect(isInvoiceDesignDirty({ ...base, invoice_text_styles: bold }, base)).toBe(true);
    expect(isInvoiceDesignDirty({ ...base, invoice_text_styles: { ...EMPTY_TEXT_STYLES, font: 'serif' } }, base)).toBe(true);
    // Noto Sans is the default: choosing it changes nothing.
    expect(isInvoiceDesignDirty({ ...base, invoice_text_styles: { ...EMPTY_TEXT_STYLES, font: 'sans' } }, base)).toBe(false);
  });

  it('builds the preview params', () => {
    expect(invoiceDesignPreviewParams({ ...base, invoice_accent: 'maroon' })).toEqual({
      invoice_design: 'modern', invoice_accent: 'maroon', invoice_logo_position: 'left', invoice_text_styles: '{}',
    });
    const styles = { ...EMPTY_TEXT_STYLES, serials: { bold: true, italic: null, colour: 'red' as const }, font: 'serif' as const };
    expect(JSON.parse(invoiceDesignPreviewParams({ ...base, invoice_text_styles: styles }).invoice_text_styles)).toEqual({
      serials: { bold: true, colour: 'red' }, font: 'serif',
    });
  });

  it('saves the design and only the chosen styles', () => {
    const styles = { ...EMPTY_TEXT_STYLES, description: { ...EMPTY_TEXT_STYLES.description, underline: true, size: 'same' as const } };
    expect(invoiceDesignSaveBody({ ...base, invoice_text_styles: styles })).toEqual({
      invoice_design: 'modern', invoice_accent: 'blue', invoice_logo_position: 'left',
      invoice_text_styles: { description: { underline: true, size: 'same' } },
    });
    expect(invoiceDesignSaveBody(base).invoice_text_styles).toEqual({});
  });
});
