/**
 * Which company this tab works in (#1313).
 *
 * `active_company_id` in localStorage is shared by every tab of the browser, so
 * a tab that kept reading it sent its requests to whatever company another tab
 * had switched to, while still showing the old one. The tab now keeps its own
 * copy, taken once the app has settled the active company (after /auth/me), and
 * sends that. When the stored id moves away from it, another tab has switched:
 * the tab holds every request and the CompanySwitchDialog asks what to do.
 *
 * No React and no DOM here: the listeners are handed in as EventTargets, so the
 * module runs in the Node test environment.
 */

export const COMPANY_STORAGE_KEY = 'active_company_id';

/** Another tab moved the stored company away from the one this tab shows. */
export type CompanySwitch = {
  /** The company this tab was opened for. */
  pageCompanyId: string;
  /** The company another tab switched to. */
  storedCompanyId: string;
};

let loaded = false;
let pageCompanyId: string | null = null;
let settled = false;
let pendingSwitch: CompanySwitch | null = null;
let releaseWaiters: Array<() => void> = [];
const switchListeners = new Set<() => void>();
/** Composer name -> whether it is editing a bill that was already saved. */
const unsavedBillOwners = new Map<string, boolean>();

export function readStoredCompanyId(): string | null {
  try {
    return localStorage.getItem(COMPANY_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredCompanyId(id: string | null) {
  try {
    if (id === null) localStorage.removeItem(COMPANY_STORAGE_KEY);
    else localStorage.setItem(COMPANY_STORAGE_KEY, id);
  } catch {
    /* privacy modes: the in-memory id still works for this tab */
  }
}

/** The company id this tab sends as X-Company-Id. Never re-read from storage once taken. */
export function getPageCompanyId(): string | null {
  if (!loaded) {
    loaded = true;
    pageCompanyId = readStoredCompanyId();
  }
  return pageCompanyId;
}

/**
 * The app has settled which company this tab is in: /auth/me answered (or
 * failed, with `id` undefined to keep the one the page loaded with). From now
 * on a different stored id means another tab switched.
 */
export function settlePageCompanyId(id?: string | null) {
  if (id !== undefined) {
    loaded = true;
    pageCompanyId = id;
    writeStoredCompanyId(id);
  } else {
    getPageCompanyId();
  }
  settled = true;
}

/**
 * This tab itself picks a company (the company switcher, the first company,
 * "Switch back"): the tab's id and the stored id both change.
 */
export function adoptCompanyId(id: string) {
  loaded = true;
  pageCompanyId = id;
  settled = true;
  writeStoredCompanyId(id);
}

/** "Open <new company>": this tab moves to the company the other tab chose. Storage already says so. */
export function followStoredCompanyId(id: string) {
  loaded = true;
  pageCompanyId = id;
}

/** Sign-out: no company until the next sign-in settles one. */
export function forgetPageCompanyId() {
  loaded = true;
  pageCompanyId = null;
  settled = false;
  writeStoredCompanyId(null);
  setCompanySwitch(null);
}

/**
 * A request sent with `failedId` was answered "Company not found" or "no
 * access": the id is stale (a database restore, a lost membership). Forget it,
 * unless a newer one replaced it while the request was in flight.
 */
export function dropStaleCompanyId(failedId: string) {
  if (getPageCompanyId() === failedId) {
    pageCompanyId = null;
  }
  if (readStoredCompanyId() === failedId) {
    writeStoredCompanyId(null);
  }
}

export function getCompanySwitch(): CompanySwitch | null {
  return pendingSwitch;
}

export function subscribeCompanySwitch(listener: () => void): () => void {
  switchListeners.add(listener);
  return () => {
    switchListeners.delete(listener);
  };
}

function setCompanySwitch(next: CompanySwitch | null) {
  const same = next === pendingSwitch
    || (next !== null && pendingSwitch !== null
      && next.pageCompanyId === pendingSwitch.pageCompanyId
      && next.storedCompanyId === pendingSwitch.storedCompanyId);
  if (same) return;
  pendingSwitch = next;
  if (next === null) {
    const waiters = releaseWaiters;
    releaseWaiters = [];
    waiters.forEach((release) => release());
  }
  switchListeners.forEach((listener) => listener());
}

/**
 * Compares the stored id with this tab's. Never before the app has settled the
 * company, never in a tab without one, and never when storage has none (a
 * sign-out in another tab is not a company switch).
 */
export function checkForCompanySwitch(): CompanySwitch | null {
  const mine = getPageCompanyId();
  if (!settled || !mine) return pendingSwitch;
  const stored = readStoredCompanyId();
  if (!stored) return pendingSwitch;
  if (stored === mine) {
    // Switched back again (A to B to A) while the dialog was up: nothing is out of date any more.
    setCompanySwitch(null);
    return null;
  }
  setCompanySwitch({ pageCompanyId: mine, storedCompanyId: stored });
  return pendingSwitch;
}

/** Resolves at once, or when the pending switch is gone. Requests wait here so none reaches the wrong company. */
export function waitForCompanySwitch(): Promise<void> {
  if (!pendingSwitch) return Promise.resolve();
  return new Promise((resolve) => {
    releaseWaiters.push(resolve);
  });
}

type VisibilitySource = EventTarget & { visibilityState?: string };

/**
 * Re-checks on the `storage` event for the company key, and on returning to the
 * tab (focus, or the tab becoming visible), since background tabs can be
 * throttled. Returns the cleanup.
 */
export function watchCompanySwitch(win: EventTarget, doc: VisibilitySource): () => void {
  const onStorage = (event: Event) => {
    const key = (event as Event & { key?: string | null }).key;
    // null: localStorage.clear() in another tab.
    if (key === COMPANY_STORAGE_KEY || key === null) checkForCompanySwitch();
  };
  const onFocus = () => {
    checkForCompanySwitch();
  };
  const onVisibility = () => {
    if (doc.visibilityState === undefined || doc.visibilityState === 'visible') checkForCompanySwitch();
  };
  win.addEventListener('storage', onStorage);
  win.addEventListener('focus', onFocus);
  doc.addEventListener('visibilitychange', onVisibility);
  return () => {
    win.removeEventListener('storage', onStorage);
    win.removeEventListener('focus', onFocus);
    doc.removeEventListener('visibilitychange', onVisibility);
  };
}

/** A bill composer says whether it holds work that a company change would throw away. */
export function reportUnsavedBill(owner: string, unsaved: boolean, editingSaved = false) {
  if (unsaved) unsavedBillOwners.set(owner, editingSaved);
  else unsavedBillOwners.delete(owner);
}

/** True when the open bill is one that was already saved (the warning then says "changes"). */
export function unsavedBillIsSaved(): boolean {
  return [...unsavedBillOwners.values()].some(Boolean);
}

export function hasUnsavedBill(): boolean {
  return unsavedBillOwners.size > 0;
}
