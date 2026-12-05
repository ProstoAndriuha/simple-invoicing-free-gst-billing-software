import type { CSSProperties } from 'react';
import { Check } from 'lucide-react';
import type { InvoiceAccent, InvoiceDesign, InvoiceFont, InvoiceTextColour, InvoiceTextPart, InvoiceTextStyles } from '../types/api';
import { accentInfo } from '../utils/invoiceDesign';
import {
  designDefault,
  effectivePartStyle,
  INVOICE_FONTS,
  partColours,
  resetHighlights,
  TEXT_PARTS,
  textColourHex,
  textColourLabel,
  withPartValue,
} from '../utils/invoiceTextStyles';

type InvoiceTextStylesSectionProps = {
  design: InvoiceDesign;
  accent: InvoiceAccent;
  value: InvoiceTextStyles;
  onChange: (next: InvoiceTextStyles) => void;
};

export const STANDARD_TEXT_STYLES_NOTE =
  'Standard keeps the logo on the left, with no accent colour, text highlights or font choice. Pick Modern or Classic to change these.';

const SERIF_PREVIEW = "'Noto Serif', Georgia, 'Times New Roman', serif";
const SANS_PREVIEW = "-apple-system, 'Segoe UI', Roboto, 'Noto Sans', sans-serif";

/** The sample item from Naina's mockup, drawn with the chosen styles as you tap. */
function StylePreview({ design, accentHex, value }: { design: InvoiceDesign; accentHex: string; value: InvoiceTextStyles }) {
  const style = (part: InvoiceTextPart, size: string): CSSProperties => {
    const s = effectivePartStyle(value, design, part);
    return {
      fontWeight: s.bold ? 700 : 400,
      fontStyle: s.italic ? 'italic' : 'normal',
      textDecoration: s.underline ? 'underline' : 'none',
      color: textColourHex(s.colour, design, accentHex),
      fontSize: size,
    };
  };
  const descSize = effectivePartStyle(value, design, 'description').size === 'same' ? '12.5px' : '11px';
  return (
    <div
      className="invoice-text-styles__preview"
      aria-label="Preview of an item on your bill"
      role="img"
      style={{ fontFamily: value.font === 'serif' ? SERIF_PREVIEW : SANS_PREVIEW }}
    >
      <span style={style('item_name', '12.5px')}>Smartphone X2 (4 GB / 128 GB)</span>
      <span style={style('description', descSize)}>Colour: Black, 1 year brand warranty</span>
      <span style={style('serials', '11px')}>IMEI/SN: 861234567890123, 861234567890131</span>
    </div>
  );
}

function Toggle({ label, glyph, pressed, onClick, className }: {
  label: string; glyph: string; pressed: boolean; onClick: () => void; className: string;
}) {
  return (
    <button
      type="button"
      className={`invoice-text-styles__toggle ${className}${pressed ? ' is-pressed' : ''}`}
      aria-pressed={pressed}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {glyph}
    </button>
  );
}

export default function InvoiceTextStylesSection({ design, accent, value, onChange }: InvoiceTextStylesSectionProps) {
  if (design === 'standard') {
    return <p className="invoice-design__note">{STANDARD_TEXT_STYLES_NOTE}</p>;
  }
  const accentHex = accentInfo(accent).hex;
  const accentName = accentInfo(accent).label;

  return (
    <>
      <section className="invoice-text-styles" aria-labelledby="invoice-text-styles-title">
        <h4 className="invoice-text-styles__title" id="invoice-text-styles-title">Highlight text on your bills</h4>
        <p className="invoice-design__note">Make one part of every bill stand out. Applies to all bills of this business.</p>

        {TEXT_PARTS.map(({ value: part, label }) => {
          const current = effectivePartStyle(value, design, part);
          const defaults = designDefault(design, part);
          const set = <K extends keyof typeof current>(key: K, next: (typeof current)[K]) =>
            onChange(withPartValue(value, design, part, key, next));
          // Classic has no "Design colour"; Modern hides the preset that matches its accent.
          const colours = partColours(part, design, accent, current.colour);
          const labelId = `invoice-text-styles-${part}`;
          return (
            <div key={part} className="invoice-text-styles__part">
              <span className="invoice-design__label" id={labelId}>{label}</span>
              <div className="invoice-text-styles__controls">
                <div className="invoice-text-styles__toggles" role="group" aria-label={`${label} style`}>
                  <Toggle label="Bold" glyph="B" className="is-bold" pressed={current.bold} onClick={() => set('bold', !current.bold)} />
                  <Toggle label="Italic" glyph="I" className="is-italic" pressed={current.italic} onClick={() => set('italic', !current.italic)} />
                  {part === 'description' ? (
                    <Toggle label="Underline" glyph="U" className="is-underline" pressed={current.underline} onClick={() => set('underline', !current.underline)} />
                  ) : null}
                </div>
                <span className="invoice-text-styles__sep" aria-hidden="true" />
                <div className="invoice-design__swatches" role="radiogroup" aria-label={`${label} colour`}>
                  {colours.map((colour: InvoiceTextColour) => {
                    const selected = current.colour === colour;
                    const name = textColourLabel(colour);
                    // Design colour follows the accent, so name the accent.
                    const swatchName = colour === 'design' && design === 'modern' ? `${name}, ${accentName}` : name;
                    return (
                      <button
                        key={colour}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        aria-label={swatchName}
                        title={swatchName}
                        className={`invoice-text-styles__swatch${selected ? ' is-selected' : ''}`}
                        onClick={() => set('colour', colour)}
                      >
                        <span className="invoice-text-styles__swatch-dot" style={{ background: textColourHex(colour, design, accentHex) }} />
                        <Check size={16} strokeWidth={3.2} aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              </div>
              <p className="invoice-text-styles__colour-name">
                Colour: {textColourLabel(current.colour)}
                {current.colour === 'design' && design === 'modern' ? ` (${accentName})` : ''}
                {current.colour === defaults.colour ? ' (default)' : ''}
              </p>
              {part === 'description' ? (
                <div className="invoice-text-styles__size">
                  <span className="invoice-design__label" id="invoice-text-styles-size">Size</span>
                  <div className="invoice-feed-view__view-tabs invoice-design__segmented" role="radiogroup" aria-labelledby="invoice-text-styles-size">
                    {([['smaller', 'Smaller'], ['same', 'Same as item name']] as const).map(([size, sizeLabel]) => {
                      const selected = current.size === size;
                      return (
                        <button
                          key={size}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          className={`button button--small ${selected ? 'button--primary' : 'button--ghost'}`}
                          onClick={() => set('size', size)}
                        >
                          {sizeLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
              {part === 'serials' ? <StylePreview design={design} accentHex={accentHex} value={value} /> : null}
            </div>
          );
        })}

        <button type="button" className="link-button link-button--tap invoice-text-styles__reset" onClick={() => onChange(resetHighlights(value))}>
          Reset to the design&apos;s look
        </button>
      </section>

      <div className="field invoice-text-styles__font">
        <label className="invoice-design__label" htmlFor="invoice-text-styles-font">Font for the whole bill</label>
        <select
          id="invoice-text-styles-font"
          value={value.font ?? 'sans'}
          onChange={(e) => {
            const font = e.target.value as InvoiceFont;
            onChange({ ...value, font: font === 'sans' ? null : font });
          }}
        >
          {INVOICE_FONTS.map((f) => (
            <option key={f.value} value={f.value}>{f.label}</option>
          ))}
        </select>
        <p className="invoice-design__note">Both fonts print ₹ and Hindi correctly on every PDF.</p>
      </div>
    </>
  );
}
