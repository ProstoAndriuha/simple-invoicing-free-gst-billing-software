import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { InvoiceDesignChoice } from '../types/api';
import InvoiceDesignCard from './InvoiceDesignCard';
import { EMPTY_TEXT_STYLES } from '../utils/invoiceTextStyles';
import InvoiceTextStylesSection, { STANDARD_TEXT_STYLES_NOTE } from './InvoiceTextStylesSection';

const render = (value: Partial<InvoiceDesignChoice> = {}, hasLogo = true) =>
  renderToStaticMarkup(
    <InvoiceDesignCard
      value={{ invoice_design: 'standard', invoice_accent: 'blue', invoice_logo_position: 'left', invoice_text_styles: EMPTY_TEXT_STYLES, ...value }}
      onChange={() => {}}
      hasLogo={hasLogo}
      saving={false}
      dirty={false}
      onPreview={() => {}}
      onSave={() => {}}
    />,
  );

describe('InvoiceDesignCard', () => {
  it('shows Standard, Modern, Classic in order with their subtitles', () => {
    const html = render();
    const order = ['Standard', 'Plain, with light grey lines', 'Modern', 'Colour band with your logo', 'Classic', 'Boxed, black and white, like Tally prints'];
    let at = -1;
    for (const text of order) {
      const next = html.indexOf(`>${text}<`, at + 1);
      expect(next, text).toBeGreaterThan(at);
      at = next;
    }
    expect(html.match(/type="radio"/g)).toHaveLength(3);
  });

  it('marks only the chosen card as Selected', () => {
    for (const design of ['standard', 'modern', 'classic'] as const) {
      const html = render({ invoice_design: design });
      expect(html.match(/Selected</g)).toHaveLength(1);
      expect(html.match(/checked=""/g)).toHaveLength(1);
    }
  });

  it('shows six labelled swatches for Modern with the chosen one checked', () => {
    const html = render({ invoice_design: 'modern', invoice_accent: 'green' });
    expect(html).toContain('Accent colour: Green');
    for (const name of ['Blue', 'Maroon', 'Green', 'Orange', 'Purple', 'Black']) {
      expect(html).toMatch(new RegExp(`role="radio"[^>]*aria-label="${name}"`));
    }
    expect(html).toMatch(/aria-checked="true"[^>]*aria-label="Green"/);
    expect(html.match(/aria-label="(Blue|Maroon|Green|Orange|Purple|Black)"/g)).toHaveLength(6);
    expect(html).not.toContain('no accent colour');
  });

  it('replaces the swatches with a muted line for Classic', () => {
    const html = render({ invoice_design: 'classic', invoice_accent: 'maroon' });
    expect(html).toContain('Classic prints in black and white, so it has no accent colour.');
    expect(html).not.toContain('invoice-design__swatch');
    expect(html).not.toContain('Accent colour');
  });

  it('shows ONE muted Standard line, under the cards and above Preview', () => {
    const value = { invoice_design: 'standard' as const, invoice_accent: 'blue' as const, invoice_logo_position: 'left' as const, invoice_text_styles: EMPTY_TEXT_STYLES };
    const html = renderToStaticMarkup(
      <InvoiceDesignCard
        value={value} onChange={() => {}} hasLogo saving={false} dirty={false} onPreview={() => {}} onSave={() => {}}
        textStyles={<InvoiceTextStylesSection design="standard" accent="blue" value={EMPTY_TEXT_STYLES} onChange={() => {}} />}
      />,
    );
    expect(html.match(/Standard keeps/g)).toHaveLength(1);
    expect(html).not.toMatch(/today(’|&#x27;)s text/);
    expect(html.indexOf(STANDARD_TEXT_STYLES_NOTE)).toBeGreaterThan(html.lastIndexOf('invoice-design__grid'));
    expect(html.indexOf(STANDARD_TEXT_STYLES_NOTE)).toBeLessThan(html.indexOf('Preview with sample bill'));
  });

  it('has no swatches or logo position for Standard', () => {
    const html = render({ invoice_design: 'standard' });
    expect(html).not.toContain('invoice-design__swatch');
    expect(html).not.toContain('Logo position');
    expect(html).not.toContain('Add a logo above');
  });

  it('offers logo position for Modern and Classic only', () => {
    expect(render({ invoice_design: 'standard' })).not.toContain('Logo position');
    for (const design of ['modern', 'classic'] as const) {
      const html = render({ invoice_design: design, invoice_logo_position: 'centre' });
      expect(html).toContain('Logo position');
      expect(html).toMatch(/aria-checked="true"[^>]*>Centre</);
      expect(html).toMatch(/aria-checked="false"[^>]*>Left</);
    }
  });

  it('shows the add-a-logo hint only when there is no logo', () => {
    expect(render({ invoice_design: 'modern' }, false)).toContain('Add a logo above to see it here.');
    expect(render({ invoice_design: 'modern' }, true)).not.toContain('Add a logo above');
  });

  it('says it is for A4 bills only', () => {
    expect(render()).toContain('A4 bills only. A5 and roll-printer (thermal) bills keep today&#x27;s look.');
  });

  it('shows the save status in a status element', () => {
    expect(render()).toMatch(/role="status"[^>]*>All changes saved</);
    const dirty = renderToStaticMarkup(
      <InvoiceDesignCard
        value={{ invoice_design: 'modern', invoice_accent: 'blue', invoice_logo_position: 'left', invoice_text_styles: EMPTY_TEXT_STYLES }}
        onChange={() => {}} hasLogo saving={false} dirty onPreview={() => {}} onSave={() => {}}
      />,
    );
    expect(dirty).toMatch(/role="status"[^>]*>You have unsaved changes</);
  });

  it('disables Save until something changes', () => {
    expect(render()).toMatch(/<button[^>]*disabled=""[^>]*>Save invoice design</);
    expect(render()).toContain('Preview with sample bill');
  });
});
