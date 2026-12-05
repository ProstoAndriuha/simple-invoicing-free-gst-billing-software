import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import axios from 'axios';
import api, { getApiErrorMessage } from '../api/client';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { queryClient } from '../lib/queryClient';
import {
  adoptCompanyId,
  followStoredCompanyId,
  getCompanySwitch,
  hasUnsavedBill,
  unsavedBillIsSaved,
  subscribeCompanySwitch,
  watchCompanySwitch,
  type CompanySwitch,
} from '../lib/pageCompany';
import type { CompanyListItem, CompanySelectOut } from '../types/api';

/**
 * Another tab switched company while this one was open (#1313). This tab holds
 * every request (see lib/pageCompany) and asks, with no way to dismiss: no ×,
 * Escape does nothing, and neither does a click on the dimmed page. Both
 * answers reload the page.
 */

export const UNKNOWN_COMPANY_NAME = 'another company';
export const SWITCH_BACK_FAILED = "Couldn't switch back. Check your internet and try again.";

export type CompanySwitchNames = { oldName: string; newName: string };

function nameOf(companies: readonly CompanyListItem[] | undefined, id: string): string | null {
  const company = companies?.find((entry) => String(entry.id) === id);
  if (!company) return null;
  return company.name?.trim() || `Company #${company.id}`;
}

/**
 * The two names for the dialog, from a company list. Null when the list does
 * not have the new company (it may have been created in the other tab), so the
 * list has to be fetched first. With `final`, a missing name reads "another company".
 */
export function companySwitchNames(
  pending: CompanySwitch,
  companies: readonly CompanyListItem[] | undefined,
  final = false,
): CompanySwitchNames | null {
  const newName = nameOf(companies, pending.storedCompanyId);
  const oldName = nameOf(companies, pending.pageCompanyId);
  if (!final && (!newName || !oldName)) return null;
  return { oldName: oldName ?? UNKNOWN_COMPANY_NAME, newName: newName ?? UNKNOWN_COMPANY_NAME };
}

/**
 * What a key press does while the dialog is up. Tab moves inside it (the shared
 * focus trap). Escape is swallowed. Every other key reaches the focused button
 * only: the page's shortcuts (save, new bill...) do not hear it.
 */
export function companySwitchKeyAction(key: string): 'pass' | 'swallow' | 'isolate' {
  if (key === 'Tab') return 'pass';
  if (key === 'Escape') return 'swallow';
  return 'isolate';
}

export type CompanySwitchDialogViewProps = CompanySwitchNames & {
  unsaved: boolean;
  /** The unsaved work is changes to a bill that was already saved. */
  editing?: boolean;
  /** The button that was pressed, while its request or the reload is under way. */
  busy: 'open' | 'back' | null;
  error: string;
  onOpen: () => void;
  onSwitchBack: () => void;
  panelRef?: RefObject<HTMLDivElement>;
  openRef?: RefObject<HTMLButtonElement>;
};

export function CompanySwitchDialogView({
  oldName,
  newName,
  unsaved,
  editing = false,
  busy,
  error,
  onOpen,
  onSwitchBack,
  panelRef,
  openRef,
}: CompanySwitchDialogViewProps) {
  const disabled = busy !== null;
  return (
    <div
      className="modal-overlay company-switch-dialog"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="company-switch-title"
      aria-describedby="company-switch-body"
    >
      <div ref={panelRef} tabIndex={-1} className="modal-panel" style={{ maxWidth: '440px', outline: 'none' }}>
        <div className="panel__header">
          <h2 id="company-switch-title" className="nav-panel__title">You switched to {newName} in another tab</h2>
        </div>
        <div id="company-switch-body">
          <p style={{ margin: '16px 0 0' }}>
            This tab was showing {oldName}. To keep your books right, this tab will now open {newName}.
          </p>
          {unsaved && (
            <p style={{ margin: '12px 0 0', fontWeight: 700 }}>
              {editing ? "Changes you haven't saved to this bill will be lost." : `Your unsaved bill for ${oldName} will be lost.`}
            </p>
          )}
        </div>
        {error && (
          <p className="form-error" role="alert" style={{ marginTop: '12px' }}>{error}</p>
        )}
        {/* Primary on top, and first in the DOM, so Tab and screen readers follow the eye. */}
        <div className="button-row" style={{ marginTop: '20px', flexDirection: 'column', gap: '10px' }}>
          <button
            ref={openRef}
            type="button"
            className={`button button--primary${busy === 'open' ? ' is-busy' : ''}`}
            style={{ width: '100%', whiteSpace: 'normal' }}
            disabled={disabled}
            onClick={onOpen}
            data-initial-focus="true"
          >
            Open {newName}
          </button>
          <button
            type="button"
            className={`button button--ghost${busy === 'back' ? ' is-busy' : ''}`}
            style={{ width: '100%', whiteSpace: 'normal' }}
            disabled={disabled}
            onClick={onSwitchBack}
          >
            Switch back to {oldName}
          </button>
        </div>
      </div>
    </div>
  );
}

function OpenCompanySwitchDialog({ pending, names }: { pending: CompanySwitch; names: CompanySwitchNames }) {
  const panelRef = useRef<HTMLDivElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState<'open' | 'back' | null>(null);
  const [error, setError] = useState('');
  // Read once: the composer behind the dialog cannot change while it is up.
  const [unsaved] = useState(hasUnsavedBill);
  const [editing] = useState(unsavedBillIsSaved);

  useDialogFocus(panelRef, { initialFocus: openRef });

  // Capture phase, so it runs before every other keydown listener on the page.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = companySwitchKeyAction(event.key);
      if (action === 'pass') return;
      if (action === 'swallow') event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  const openNew = () => {
    if (busy) return;
    setBusy('open');
    setError('');
    followStoredCompanyId(pending.storedCompanyId);
    window.location.assign('/');
  };

  const switchBack = async () => {
    if (busy) return;
    setBusy('back');
    setError('');
    try {
      const res = await api.post<CompanySelectOut>(`/company/select/${pending.pageCompanyId}`, undefined, {
        bypassCompanySwitch: true,
      });
      // The other tab sees this and shows its own dialog.
      adoptCompanyId(String(res.data.active_company_id));
      window.location.reload();
    } catch (err) {
      setError(axios.isAxiosError(err) && err.response ? getApiErrorMessage(err, SWITCH_BACK_FAILED) : SWITCH_BACK_FAILED);
      setBusy(null);
    }
  };

  return (
    <CompanySwitchDialogView
      {...names}
      unsaved={unsaved}
      editing={editing}
      busy={busy}
      error={error}
      onOpen={openNew}
      onSwitchBack={() => void switchBack()}
      panelRef={panelRef}
      openRef={openRef}
    />
  );
}

function PendingCompanySwitch({ pending }: { pending: CompanySwitch }) {
  const cached = queryClient.getQueryData<{ companies: CompanyListItem[] }>(['sidebar-companies'])?.companies;
  const [fetched, setFetched] = useState<{ key: string; names: CompanySwitchNames } | null>(null);
  const key = `${pending.pageCompanyId}>${pending.storedCompanyId}`;
  const fromCache = companySwitchNames(pending, cached);

  useEffect(() => {
    if (fromCache) return undefined;
    let cancelled = false;
    api.get<CompanyListItem[]>('/company/companies', { bypassCompanySwitch: true })
      .then((res) => {
        if (!cancelled) setFetched({ key, names: companySwitchNames(pending, res.data, true)! });
      })
      .catch(() => {
        if (!cancelled) setFetched({ key, names: companySwitchNames(pending, cached, true)! });
      });
    return () => {
      cancelled = true;
    };
    // `cached` and `fromCache` follow from the ids in `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // A further switch while the dialog is up updates the names in place: the
  // last ones stay on screen while the new company's name is fetched.
  const [shown, setShown] = useState<CompanySwitchNames | null>(null);
  const current = fromCache ?? (fetched?.key === key ? fetched.names : null);
  if (current && (current.oldName !== shown?.oldName || current.newName !== shown?.newName)) {
    setShown(current);
  }
  const names = current ?? shown;
  if (!names) return null;
  return <OpenCompanySwitchDialog pending={pending} names={names} />;
}

/** Mounted once at the app root, so it covers every page. */
export default function CompanySwitchDialog() {
  const pending = useSyncExternalStore(subscribeCompanySwitch, getCompanySwitch, getCompanySwitch);

  useEffect(() => watchCompanySwitch(window, document), []);

  if (!pending) return null;
  return <PendingCompanySwitch pending={pending} />;
}
