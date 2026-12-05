import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  CompanySwitchDialogView,
  UNKNOWN_COMPANY_NAME,
  companySwitchKeyAction,
  companySwitchNames,
  type CompanySwitchDialogViewProps,
} from './CompanySwitchDialog';
import type { CompanyListItem } from '../types/api';

/* #1313. No DOM in these tests: the dialog is rendered to markup, and the
   wiring the markup cannot show (no Escape close, no click-outside close, where
   it is mounted) is read from the source. */

const noop = () => undefined;

function render(props: Partial<CompanySwitchDialogViewProps> = {}) {
  return renderToStaticMarkup(
    <CompanySwitchDialogView
      oldName="Sharma General Store"
      newName="Gupta Kirana"
      unsaved={false}
      busy={null}
      error=""
      onOpen={noop}
      onSwitchBack={noop}
      {...props}
    />,
  );
}

const text = (html: string) => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');

describe('the dialog a tab shows when another tab switched company', () => {
  it('says exactly what the design says, with the two company names', () => {
    const html = render();
    expect(text(html)).toBe(
      '|You switched to Gupta Kirana in another tab'
      + '|This tab was showing Sharma General Store. To keep your books right, this tab will now open Gupta Kirana.'
      + '|Open Gupta Kirana|Switch back to Sharma General Store|',
    );
  });

  it('is a blocking alert dialog on the shared modal shell, read out on open', () => {
    const html = render();
    expect(html).toMatch(/^<div class="modal-overlay company-switch-dialog" role="alertdialog" aria-modal="true" aria-labelledby="company-switch-title" aria-describedby="company-switch-body">/);
    expect(html).toContain('<h2 id="company-switch-title" class="nav-panel__title">');
    expect(html).toContain('class="modal-panel" style="max-width:440px;outline:none"');
    expect(html).toContain('<div id="company-switch-body"><p style="margin:16px 0 0">This tab was showing');
  });

  it('has no close button: only the two answers', () => {
    const html = render();
    expect(html.match(/<button/g)).toHaveLength(2);
    expect(html).not.toContain('×');
    expect(html).not.toMatch(/aria-label="Close/);
  });

  it('stacks both buttons full width with the primary first in the DOM, and focuses the primary', () => {
    const html = render();
    expect(html).toContain('class="button-row" style="margin-top:20px;flex-direction:column;gap:10px"');
    expect(html).not.toContain('column-reverse');
    const open = html.indexOf('Open Gupta Kirana</button>');
    const back = html.indexOf('Switch back to Sharma General Store</button>');
    expect(open).toBeGreaterThan(-1);
    expect(open).toBeLessThan(back);
    expect(html).toMatch(/<button type="button" class="button button--primary" style="width:100%;white-space:normal" data-initial-focus="true">Open Gupta Kirana<\/button>/);
    expect(html).toMatch(/<button type="button" class="button button--ghost" style="width:100%;white-space:normal">Switch back to Sharma General Store<\/button>/);
  });

  it('warns in bold that an unsaved bill will be lost, only when there is one', () => {
    expect(render()).not.toContain('unsaved bill');
    const html = render({ unsaved: true });
    expect(html).toContain('<p style="margin:12px 0 0;font-weight:700">Your unsaved bill for Sharma General Store will be lost.</p></div>');
  });

  it('says changes to a saved bill will be lost when a saved bill is open', () => {
    const html = render({ unsaved: true, editing: true });
    expect(html).toContain('<p style="margin:12px 0 0;font-weight:700">Changes you haven&#x27;t saved to this bill will be lost.</p>');
    expect(html).not.toContain('unsaved bill');
    expect(render({ editing: true })).not.toContain('will be lost');
  });

  it('says changes to a saved bill will be lost when a saved bill is open', () => {
    const html = render({ unsaved: true, editing: true });
    expect(html).toContain("<p style=\"margin:12px 0 0;font-weight:700\">Changes you haven&#x27;t saved to this bill will be lost.</p>");
    expect(html).not.toContain('unsaved bill');
    expect(render({ editing: true })).not.toContain('will be lost');
  });

  it('disables both buttons while an answer is under way, marking the pressed one busy', () => {
    const html = render({ busy: 'back' });
    expect(html.match(/disabled=""/g)).toHaveLength(2);
    expect(html).toContain('class="button button--ghost is-busy"');
    expect(html).not.toContain('button--primary is-busy');
    expect(render({ busy: 'open' })).toContain('class="button button--primary is-busy"');
  });

  it('shows a failed "Switch back" inside the dialog', () => {
    const html = render({ error: "Couldn't switch back. Check your internet and try again." });
    expect(html).toContain('<p class="form-error" role="alert" style="margin-top:12px">Couldn&#x27;t switch back. Check your internet and try again.</p>');
    expect(html.indexOf('form-error')).toBeLessThan(html.indexOf('button-row'));
  });
});

describe('company names', () => {
  const companies: CompanyListItem[] = [
    { id: 1, name: 'Sharma General Store', gst: '', currency_code: 'INR', is_active: false },
    { id: 2, name: 'Gupta Kirana ', gst: '', currency_code: 'INR', is_active: true },
  ];

  it('come from the company list the tab already has', () => {
    expect(companySwitchNames({ pageCompanyId: '1', storedCompanyId: '2' }, companies)).toEqual({
      oldName: 'Sharma General Store',
      newName: 'Gupta Kirana',
    });
  });

  it('are fetched first when the list lacks the new company', () => {
    expect(companySwitchNames({ pageCompanyId: '1', storedCompanyId: '3' }, companies)).toBeNull();
    expect(companySwitchNames({ pageCompanyId: '1', storedCompanyId: '2' }, undefined)).toBeNull();
  });

  it('read "another company" when the fetch failed', () => {
    expect(companySwitchNames({ pageCompanyId: '1', storedCompanyId: '3' }, companies, true)).toEqual({
      oldName: 'Sharma General Store',
      newName: UNKNOWN_COMPANY_NAME,
    });
    expect(UNKNOWN_COMPANY_NAME).toBe('another company');
  });
});

describe('keys while the dialog is up', () => {
  it('swallows Escape, keeps Tab for the focus trap, and keeps other keys from the page', () => {
    expect(companySwitchKeyAction('Escape')).toBe('swallow');
    expect(companySwitchKeyAction('Tab')).toBe('pass');
    expect(companySwitchKeyAction('Enter')).toBe('isolate');
    expect(companySwitchKeyAction('s')).toBe('isolate');
  });
});

describe('wiring', () => {
  const source = (file: string) => readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8');
  const dialog = source('./CompanySwitchDialog.tsx');

  it('cannot be closed by Escape or by a click outside', () => {
    expect(dialog).not.toContain('useEscapeClose');
    const overlay = dialog.slice(dialog.indexOf('className="modal-overlay company-switch-dialog"'));
    expect(overlay.slice(0, overlay.indexOf('>'))).not.toContain('onClick');
    // Ahead of every other keydown listener, Escape included.
    expect(dialog).toContain("window.addEventListener('keydown', onKeyDown, true);");
    expect(dialog).toContain("if (action === 'swallow') event.preventDefault();");
    expect(dialog).toContain('event.stopPropagation();');
  });

  it('traps focus and starts on the primary button', () => {
    expect(dialog).toContain('useDialogFocus(panelRef, { initialFocus: openRef });');
  });

  it('reloads to the dashboard on "Open", and selects the old company again on "Switch back"', () => {
    expect(dialog).toMatch(/followStoredCompanyId\(pending\.storedCompanyId\);\s*window\.location\.assign\('\/'\);/);
    expect(dialog).toMatch(/api\.post<CompanySelectOut>\(`\/company\/select\/\$\{pending\.pageCompanyId\}`, undefined, \{\s*bypassCompanySwitch: true,/);
    expect(dialog).toMatch(/adoptCompanyId\(String\(res\.data\.active_company_id\)\);\s*window\.location\.reload\(\);/);
  });

  it('is mounted once at the app root, watching storage, focus and visibility', () => {
    expect(source('../App.tsx')).toContain('<CompanySwitchDialog />');
    expect(dialog).toContain('useEffect(() => watchCompanySwitch(window, document), []);');
  });

  it('hears about an unsaved bill from both composers', () => {
    expect(source('../pages/invoices/InvoicesPageView.tsx')).toMatch(/const unsavedBill = editingSavedBill \|\| billHasUnsavedWork\(selectedLedgerId, items\);\s*useEffect\(\(\) => \{\s*reportUnsavedBill\('invoice-composer', unsavedBill, editingSavedBill\);/);
    expect(source('./CreateInvoiceModal.tsx')).toContain("reportUnsavedBill('create-invoice-modal', isDirty);");
  });

  it('routes every company id write through the tab\'s own copy', () => {
    expect(source('./CompanySelector.tsx')).toContain('adoptCompanyId(String(res.data.active_company_id));');
    expect(source('../pages/CompanyPage.tsx')).toContain('adoptCompanyId(String(created.data.id));');
    for (const file of ['./CompanySelector.tsx', '../pages/CompanyPage.tsx', '../store/useAuthStore.ts', '../api/client.ts', '../utils/getStarted.ts']) {
      expect(source(file)).not.toContain("'active_company_id'");
    }
  });
});
