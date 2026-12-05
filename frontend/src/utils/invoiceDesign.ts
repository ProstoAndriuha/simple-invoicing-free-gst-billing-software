import type { InvoiceAccent, InvoiceDesign, InvoiceDesignChoice, InvoiceLogoPosition, InvoiceTextStyles } from '../types/api';
import { isTextStylesDirty, textStylesFromProfile, textStylesPayload } from './invoiceTextStyles';

/**
 * Mirrors the backend default. Only a fallback for a response that lacks the
 * field (an older server); the server always sends the effective value.
 */
export const DEFAULT_INVOICE_DESIGN: InvoiceDesign = 'standard';
export const DEFAULT_INVOICE_ACCENT: InvoiceAccent = 'blue';
export const DEFAULT_INVOICE_LOGO_POSITION: InvoiceLogoPosition = 'left';

export const INVOICE_DESIGNS: ReadonlyArray<{ value: InvoiceDesign; label: string; description: string }> = [
  { value: 'standard', label: 'Standard', description: 'Plain, with light grey lines' },
  { value: 'modern', label: 'Modern', description: 'Colour band with your logo' },
  { value: 'classic', label: 'Classic', description: 'Boxed, black and white, like Tally prints' },
];

export const INVOICE_ACCENTS: ReadonlyArray<{ value: InvoiceAccent; label: string; hex: string }> = [
  { value: 'blue', label: 'Blue', hex: '#1a56db' },
  { value: 'maroon', label: 'Maroon', hex: '#9f1239' },
  { value: 'green', label: 'Green', hex: '#15803d' },
  { value: 'orange', label: 'Orange', hex: '#c2410c' },
  { value: 'purple', label: 'Purple', hex: '#6d28d9' },
  { value: 'black', label: 'Black', hex: '#111827' },
];

export const INVOICE_LOGO_POSITIONS: ReadonlyArray<{ value: InvoiceLogoPosition; label: string }> = [
  { value: 'left', label: 'Left' },
  { value: 'centre', label: 'Centre' },
];

export function accentInfo(accent: InvoiceAccent) {
  return INVOICE_ACCENTS.find((a) => a.value === accent) ?? INVOICE_ACCENTS[0];
}

type DesignFields = Omit<InvoiceDesignChoice, 'invoice_text_styles'> & {
  invoice_text_styles?: Partial<InvoiceTextStyles> | null;
};

/** Reads the design fields off a company response, falling back to the defaults. */
export function invoiceDesignFromProfile(
  profile: Partial<DesignFields> | null | undefined,
): InvoiceDesignChoice {
  return {
    invoice_design: profile?.invoice_design ?? DEFAULT_INVOICE_DESIGN,
    invoice_accent: profile?.invoice_accent ?? DEFAULT_INVOICE_ACCENT,
    invoice_logo_position: profile?.invoice_logo_position ?? DEFAULT_INVOICE_LOGO_POSITION,
    invoice_text_styles: textStylesFromProfile(profile?.invoice_text_styles),
  };
}

export function isInvoiceDesignDirty(current: InvoiceDesignChoice, saved: InvoiceDesignChoice): boolean {
  return (
    current.invoice_design !== saved.invoice_design
    || current.invoice_accent !== saved.invoice_accent
    || current.invoice_logo_position !== saved.invoice_logo_position
    || isTextStylesDirty(current.invoice_text_styles, saved.invoice_text_styles)
  );
}

/** Query string for the sample-bill preview: the styles travel as one JSON value. */
export function invoiceDesignPreviewParams(choice: InvoiceDesignChoice): Record<string, string> {
  return {
    invoice_design: choice.invoice_design,
    invoice_accent: choice.invoice_accent,
    invoice_logo_position: choice.invoice_logo_position,
    invoice_text_styles: JSON.stringify(textStylesPayload(choice.invoice_text_styles)),
  };
}

/** Body of PUT /company/invoice-design: the design and only the chosen styles. */
export function invoiceDesignSaveBody(choice: InvoiceDesignChoice) {
  return {
    invoice_design: choice.invoice_design,
    invoice_accent: choice.invoice_accent,
    invoice_logo_position: choice.invoice_logo_position,
    invoice_text_styles: textStylesPayload(choice.invoice_text_styles),
  };
}

export const INVOICE_DESIGN_PREVIEW_PATH = '/company/invoice-design/preview';
