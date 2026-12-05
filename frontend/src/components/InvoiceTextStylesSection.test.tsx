import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { InvoiceAccent, InvoiceDesign, InvoiceTextStyles } from '../types/api';
import InvoiceTextStylesSection, { STANDARD_TEXT_STYLES_NOTE } from './InvoiceTextStylesSection';
import { EMPTY_TEXT_STYLES, TEXT_COLOURS, withPartValue } from '../utils/invoiceTextStyles';
import { accentInfo } from '../utils/invoiceDesign';

const RED = TEXT_COLOURS.find((c) => c.value === 'red')!.hex;

const render = (design: InvoiceDesign = 'modern', value: InvoiceTextStyles = EMPTY_TEXT_STYLES, accent: InvoiceAccent = 'blue') =>
  renderToStaticMarkup(<InvoiceTextStylesSection design={design} accent={accent} value={value} onChange={() => {}} />);

const unescape = (html: string) => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');

describe('InvoiceTextStylesSection', () => {
  it("has Naina's headings, parts and hint in order", () => {
    const html = unescape(render());
    const order = [
      'Highlight text on your bills',
      'Make one part of every bill stand out. Applies to all bills of this business.',
      'Serial / IMEI numbers', 'Item description', 'Item name',
      "Reset to the design's look",
      'Font for the whole bill',
      'Both fonts print ₹ and Hindi correctly on every PDF.',
    ];
    let at = -1;
    for (const text of order) {
      const next = html.indexOf(text, at + 1);
      expect(next, text).toBeGreaterThan(at);
      at = next;
    }
  });

  it('gives each part Bold and Italic, and the description Underline too', () => {
    const html = render();
    expect(html.match(/aria-label="Bold"/g)).toHaveLength(3);
    expect(html.match(/aria-label="Italic"/g)).toHaveLength(3);
    expect(html.match(/aria-label="Underline"/g)).toHaveLength(1);
    expect(html).toMatch(/role="group" aria-label="Item description style"/);
  });

  it('offers 4 colours for serials and item name and 6 for the description', () => {
    const html = render();
    const group = (label: string) => html.split(`aria-label="${label} colour"`)[1].split('</div>')[0];
    const names = (label: string) => [...group(label).matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1]);
    // Blue accent hides the Blue preset on the description only; Maroon hides nothing.
    expect(names('Serial / IMEI numbers')).toEqual(['Black', 'Design colour, Blue', 'Red', 'Green']);
    expect(names('Item name')).toEqual(['Black', 'Design colour, Blue', 'Red', 'Green']);
    expect(names('Item description')).toEqual(['Black', 'Grey', 'Design colour, Blue', 'Red', 'Green']);
    const maroon = render('modern', EMPTY_TEXT_STYLES, 'maroon');
    const maroonNames = [...maroon.split('aria-label="Item description colour"')[1].split('</div>')[0].matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1]);
    expect(maroonNames).toEqual(['Black', 'Grey', 'Design colour, Maroon', 'Red', 'Green', 'Blue']);
  });

  const colourNames = (html: string, label: string) =>
    [...html.split(`aria-label="${label} colour"`)[1].split('</div>')[0].matchAll(/aria-label="([^"]+)"/g)].map((m) => m[1]);
  const PARTS = ['Serial / IMEI numbers', 'Item description', 'Item name'];

  it('hides the Green preset on every part with the Green accent', () => {
    const html = render('modern', EMPTY_TEXT_STYLES, 'green');
    for (const part of PARTS) expect(colourNames(html, part)).not.toContain('Green');
    expect(colourNames(html, 'Item description')).toEqual(['Black', 'Grey', 'Design colour, Green', 'Red', 'Blue']);
  });

  it('hides Design colour on every part with the Black accent', () => {
    const html = render('modern', EMPTY_TEXT_STYLES, 'black');
    for (const part of PARTS) expect(colourNames(html, part).join()).not.toContain('Design colour');
    expect(colourNames(html, 'Item name')).toEqual(['Black', 'Red', 'Green']);
  });

  it('never hides the saved choice, even when it is the twin of the accent', () => {
    const value = withPartValue(EMPTY_TEXT_STYLES, 'modern', 'item_name', 'colour', 'green');
    const html = render('modern', value, 'green');
    expect(colourNames(html, 'Item name')).toEqual(['Black', 'Design colour, Green', 'Red', 'Green']);
    expect(html).toMatch(/aria-checked="true"[^>]*aria-label="Green"/);
    // Other parts still hide it.
    expect(colourNames(html, 'Serial / IMEI numbers')).not.toContain('Green');
  });

  it('names the accent on the colour line when Design colour is selected', () => {
    const value = withPartValue(EMPTY_TEXT_STYLES, 'modern', 'item_name', 'colour', 'design');
    const html = render('modern', value, 'green');
    expect(html).toContain('Colour: Design colour (Green)<');
    expect(html).toMatch(/aria-checked="true"[^>]*aria-label="Design colour, Green"/);
  });

  it('puts Smaller before Same as item name, Smaller selected by default', () => {
    const html = render();
    expect(html.indexOf('>Smaller<')).toBeGreaterThan(-1);
    expect(html.indexOf('>Smaller<')).toBeLessThan(html.indexOf('>Same as item name<'));
    expect(html).toMatch(/aria-checked="true"[^>]*>Smaller</);
    expect(html).toMatch(/aria-checked="false"[^>]*>Same as item name</);
  });

  it("shows the design's own look as the default", () => {
    const html = render('modern');
    expect(html).toContain('Colour: Black (default)');
    expect(html).toContain('Colour: Grey (default)'); // Modern prints descriptions in grey
    expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="Bold"/); // the item name is bold
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-checked="true"[^>]*>Smaller</);
  });

  it('marks a chosen style as pressed and names the colour', () => {
    let value = withPartValue(EMPTY_TEXT_STYLES, 'modern', 'serials', 'bold', true);
    value = withPartValue(value, 'modern', 'serials', 'colour', 'red');
    const html = render('modern', value);
    expect(html).toContain('Colour: Red<');
    expect(html).toMatch(/aria-checked="true"[^>]*aria-label="Red"/);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(2);
    // The preview shows the serials bold and red.
    expect(html).toMatch(new RegExp(`font-weight:700;[^"]*color:${RED}[^>]*>IMEI/SN: 861234567890123`));
  });

  it("draws Design colour in Modern's accent and hides it in Classic", () => {
    expect(render('modern', EMPTY_TEXT_STYLES, 'maroon')).toContain(`background:${accentInfo('maroon').hex}`);
    const classic = render('classic');
    expect(classic).not.toContain('Design colour');
    expect(classic).not.toContain('Classic (Noto Serif)');
    expect(classic).toMatch(/aria-pressed="true"[^>]*aria-label="Italic"/); // Classic's description is italic
  });

  it('has 44px tap targets for every toggle and swatch', () => {
    const html = render();
    expect(html.match(/invoice-text-styles__toggle /g)).toHaveLength(7);
    expect(html.match(/invoice-text-styles__swatch( |")/g)).toHaveLength(13); // 4 + 6 + 4, less the Blue twin on the description
  });

  it('selects the font, Noto Sans by default', () => {
    expect(render()).toMatch(/<option value="sans" selected="">Clean \(Noto Sans\) · default<\/option><option value="serif">Traditional \(Noto Serif\)<\/option>/);
    expect(render('modern', { ...EMPTY_TEXT_STYLES, font: 'serif' })).toMatch(/<option value="serif" selected="">/);
  });

  it('shows one line instead for Standard', () => {
    const html = render('standard');
    expect(STANDARD_TEXT_STYLES_NOTE).toBe(
      'Standard keeps the logo on the left, with no accent colour, text highlights or font choice. Pick Modern or Classic to change these.',
    );
    expect(STANDARD_TEXT_STYLES_NOTE).not.toMatch(/today/i);
    expect(html).toContain(STANDARD_TEXT_STYLES_NOTE);
    expect(html).not.toContain('Highlight text');
    expect(html).not.toContain('<select');
  });
});
