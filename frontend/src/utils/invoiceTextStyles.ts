import type {
  InvoiceAccent,
  InvoiceDesign,
  InvoiceFont,
  InvoicePartStyle,
  InvoiceTextColour,
  InvoiceTextPart,
  InvoiceTextStyles,
} from '../types/api';

/**
 * Highlight styles and the bill's font (#1307 PR 2, Naina's proposal).
 *
 * The owner styles a part of every bill once: the serial / IMEI line, the item
 * description and the item name. A value left as null prints as the design does,
 * so the page stores only what differs from the design's own look. Modern and
 * Classic print them; Standard ignores them. Mirrors
 * backend/src/services/pdf_templates/invoice_design.py.
 */

export const TEXT_PARTS: ReadonlyArray<{ value: InvoiceTextPart; label: string }> = [
  { value: 'serials', label: 'Serial / IMEI numbers' },
  { value: 'description', label: 'Item description' },
  { value: 'item_name', label: 'Item name' },
];

export const TEXT_COLOURS: ReadonlyArray<{ value: InvoiceTextColour; label: string; hex: string }> = [
  { value: 'black', label: 'Black', hex: '#1f2937' },
  { value: 'grey', label: 'Grey', hex: '#4b5563' },
  // Drawn in the chosen accent colour (see textColourHex).
  { value: 'design', label: 'Design colour', hex: '#1a56db' },
  { value: 'red', label: 'Red', hex: '#b91c1c' },
  { value: 'green', label: 'Green', hex: '#15803d' },
  { value: 'blue', label: 'Blue', hex: '#1d4ed8' },
];

/** The colours each part offers, in Settings order. The description has more. */
export const PART_COLOURS: Record<InvoiceTextPart, ReadonlyArray<InvoiceTextColour>> = {
  serials: ['black', 'design', 'red', 'green'],
  description: ['black', 'grey', 'design', 'red', 'green', 'blue'],
  item_name: ['black', 'design', 'red', 'green'],
};

export const INVOICE_FONTS: ReadonlyArray<{ value: InvoiceFont; label: string }> = [
  { value: 'sans', label: 'Clean (Noto Sans) · default' },
  { value: 'serif', label: 'Traditional (Noto Serif)' },
];

/**
 * Modern only: the preset that looks the same as the accent ("design") colour,
 * so the part would show two near-identical dots. Green is the same hex as the
 * Green preset; Blue is close to the Blue preset (description only); Black is
 * already a preset, so the Design colour swatch is the one to hide.
 */
const ACCENT_TWIN: Partial<Record<InvoiceAccent, InvoiceTextColour>> = {
  blue: 'blue',
  green: 'green',
  black: 'design',
};

/**
 * The colours a part offers in this design and accent. Classic has no accent,
 * so no Design colour; Modern hides the twin of its accent. A saved choice is
 * never hidden, so the owner can still see what is selected.
 */
export function partColours(
  part: InvoiceTextPart,
  design: InvoiceDesign,
  accent: InvoiceAccent,
  selected: InvoiceTextColour,
): InvoiceTextColour[] {
  const twin = design === 'modern' ? ACCENT_TWIN[accent] : undefined;
  return PART_COLOURS[part].filter((c) => {
    if (c === selected) return true;
    if (design === 'classic' && c === 'design') return false;
    return c !== twin;
  });
}

type FullPartStyle = Required<{ [K in keyof InvoicePartStyle]: NonNullable<InvoicePartStyle[K]> }>;

const MODERN_DEFAULTS: Record<InvoiceTextPart, FullPartStyle> = {
  item_name: { bold: true, italic: false, colour: 'black', underline: false, size: 'smaller' },
  // Modern prints the description in grey (#4b5563).
  description: { bold: false, italic: false, colour: 'grey', underline: false, size: 'smaller' },
  serials: { bold: false, italic: false, colour: 'black', underline: false, size: 'smaller' },
};

const CLASSIC_DEFAULTS: Record<InvoiceTextPart, FullPartStyle> = {
  item_name: { bold: true, italic: false, colour: 'black', underline: false, size: 'smaller' },
  // Classic prints the description in italics.
  description: { bold: false, italic: true, colour: 'black', underline: false, size: 'smaller' },
  serials: { bold: false, italic: false, colour: 'black', underline: false, size: 'smaller' },
};

/** How the design prints a part when nothing is chosen. */
export function designDefault(design: InvoiceDesign, part: InvoiceTextPart): FullPartStyle {
  return (design === 'classic' ? CLASSIC_DEFAULTS : MODERN_DEFAULTS)[part];
}

const emptyPart = (part: InvoiceTextPart): InvoicePartStyle =>
  part === 'description'
    ? { bold: null, italic: null, colour: null, underline: null, size: null }
    : { bold: null, italic: null, colour: null };

export const EMPTY_TEXT_STYLES: InvoiceTextStyles = {
  serials: emptyPart('serials'),
  description: emptyPart('description'),
  item_name: emptyPart('item_name'),
  font: null,
};

const isBool = (v: unknown): v is boolean => typeof v === 'boolean';

/** A response's styles in full shape; anything missing or unknown is null. */
export function textStylesFromProfile(raw: Partial<InvoiceTextStyles> | null | undefined): InvoiceTextStyles {
  const part = (name: InvoiceTextPart): InvoicePartStyle => {
    const values = (raw?.[name] ?? {}) as Partial<InvoicePartStyle>;
    const out = emptyPart(name);
    out.bold = isBool(values.bold) ? values.bold : null;
    out.italic = isBool(values.italic) ? values.italic : null;
    out.colour = values.colour && PART_COLOURS[name].includes(values.colour) ? values.colour : null;
    if (name === 'description') {
      out.underline = isBool(values.underline) ? values.underline : null;
      out.size = values.size === 'same' || values.size === 'smaller' ? values.size : null;
    }
    return out;
  };
  return {
    serials: part('serials'),
    description: part('description'),
    item_name: part('item_name'),
    font: raw?.font === 'sans' || raw?.font === 'serif' ? raw.font : null,
  };
}

/** What the part prints as in this design: the chosen value, else the design's own. */
export function effectivePartStyle(styles: InvoiceTextStyles, design: InvoiceDesign, part: InvoiceTextPart): FullPartStyle {
  const base = designDefault(design, part);
  const chosen = styles[part];
  let colour = chosen.colour ?? base.colour;
  // Classic has no accent colour: its design colour prints black.
  if (design === 'classic' && colour === 'design') colour = 'black';
  return {
    bold: chosen.bold ?? base.bold,
    italic: chosen.italic ?? base.italic,
    colour,
    underline: chosen.underline ?? base.underline,
    size: chosen.size ?? base.size,
  };
}

/**
 * Set one value of a part. A value equal to the design's own is stored as null,
 * so "Black (default)" means "as the design prints it" and saving it changes nothing.
 */
export function withPartValue<K extends keyof FullPartStyle>(
  styles: InvoiceTextStyles,
  design: InvoiceDesign,
  part: InvoiceTextPart,
  key: K,
  value: FullPartStyle[K],
): InvoiceTextStyles {
  const stored = designDefault(design, part)[key] === value ? null : value;
  return { ...styles, [part]: { ...styles[part], [key]: stored } };
}

/** "Reset to the design's look": every part back to the design's own; the font stays. */
export function resetHighlights(styles: InvoiceTextStyles): InvoiceTextStyles {
  return { ...EMPTY_TEXT_STYLES, font: styles.font };
}

export function hasHighlights(styles: InvoiceTextStyles): boolean {
  return TEXT_PARTS.some(({ value }) => Object.values(styles[value]).some((v) => v !== null && v !== undefined));
}

/** Only the chosen values: the body of the save call and the preview's query value. */
export function textStylesPayload(styles: InvoiceTextStyles): Partial<Record<keyof InvoiceTextStyles, unknown>> {
  const out: Record<string, unknown> = {};
  for (const { value: part } of TEXT_PARTS) {
    const chosen = Object.fromEntries(Object.entries(styles[part]).filter(([, v]) => v !== null && v !== undefined));
    if (Object.keys(chosen).length) out[part] = chosen;
  }
  if (styles.font && styles.font !== 'sans') out.font = styles.font;
  return out;
}

export function isTextStylesDirty(current: InvoiceTextStyles, saved: InvoiceTextStyles): boolean {
  return JSON.stringify(textStylesPayload(current)) !== JSON.stringify(textStylesPayload(saved));
}

export function textColourHex(colour: InvoiceTextColour, design: InvoiceDesign, accentHex: string): string {
  if (colour === 'design') return design === 'classic' ? TEXT_COLOURS[0].hex : accentHex;
  return TEXT_COLOURS.find((c) => c.value === colour)?.hex ?? TEXT_COLOURS[0].hex;
}

export function textColourLabel(colour: InvoiceTextColour): string {
  return TEXT_COLOURS.find((c) => c.value === colour)?.label ?? 'Black';
}
