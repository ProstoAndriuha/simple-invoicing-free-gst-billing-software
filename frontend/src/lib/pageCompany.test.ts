import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  adoptCompanyId,
  checkForCompanySwitch,
  dropStaleCompanyId,
  forgetPageCompanyId,
  getCompanySwitch,
  getPageCompanyId,
  hasUnsavedBill,
  unsavedBillIsSaved,
  reportUnsavedBill,
  settlePageCompanyId,
  subscribeCompanySwitch,
  waitForCompanySwitch,
  watchCompanySwitch,
} from './pageCompany';

/* #1313. Node, no DOM: storage is an in-memory stub, and the window and the
   document the module listens to are plain EventTargets. */

let store: Record<string, string> = {};
let win: EventTarget;
let doc: EventTarget & { visibilityState: string };
let unwatch: () => void;

function storageEvent(key: string | null) {
  return Object.assign(new Event('storage'), { key });
}

/** What another tab's switch does to this tab: the shared key changes and the browser fires `storage`. */
function otherTabStores(id: string | null, key: string | null = 'active_company_id') {
  if (id === null) delete store.active_company_id;
  else store.active_company_id = id;
  win.dispatchEvent(storageEvent(key));
}

beforeEach(() => {
  store = {};
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => (key in store ? store[key] : null),
    setItem: (key: string, value: string) => { store[key] = String(value); },
    removeItem: (key: string) => { delete store[key]; },
  });
  forgetPageCompanyId();
  win = new EventTarget();
  doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  unwatch = watchCompanySwitch(win, doc);
});

afterEach(() => {
  unwatch();
  forgetPageCompanyId();
  vi.unstubAllGlobals();
});

describe('the company this tab works in', () => {
  it('is settled from /auth/me and stored for the next page load', () => {
    settlePageCompanyId('7');
    expect(getPageCompanyId()).toBe('7');
    expect(store.active_company_id).toBe('7');
  });

  it('does not follow storage once settled', () => {
    settlePageCompanyId('7');
    store.active_company_id = '8';
    expect(getPageCompanyId()).toBe('7');
  });

  it('keeps the id it has when /auth/me fails', () => {
    adoptCompanyId('5');
    store.active_company_id = '6';
    settlePageCompanyId();
    expect(getPageCompanyId()).toBe('5');
  });

  it('forgets a stale id only while it is still the one that failed', () => {
    settlePageCompanyId('999');
    dropStaleCompanyId('999');
    expect(getPageCompanyId()).toBeNull();
    expect(store.active_company_id).toBeUndefined();

    settlePageCompanyId('100');
    dropStaleCompanyId('999');
    expect(getPageCompanyId()).toBe('100');
    expect(store.active_company_id).toBe('100');
  });
});

describe('noticing a switch in another tab', () => {
  it('flags it on the storage event for the company key, and tells subscribers', () => {
    settlePageCompanyId('1');
    const listener = vi.fn();
    const unsubscribe = subscribeCompanySwitch(listener);

    otherTabStores('2');

    expect(getCompanySwitch()).toEqual({ pageCompanyId: '1', storedCompanyId: '2' });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('ignores storage events for other keys', () => {
    settlePageCompanyId('1');
    store.active_company_id = '2';
    win.dispatchEvent(storageEvent('theme'));
    expect(getCompanySwitch()).toBeNull();
  });

  it('re-checks when the tab gets focus, for a tab whose storage event was missed', () => {
    settlePageCompanyId('1');
    store.active_company_id = '2';
    expect(getCompanySwitch()).toBeNull();

    win.dispatchEvent(new Event('focus'));

    expect(getCompanySwitch()).toEqual({ pageCompanyId: '1', storedCompanyId: '2' });
  });

  it('re-checks when the tab becomes visible, not when it is hidden', () => {
    settlePageCompanyId('1');
    store.active_company_id = '2';

    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(getCompanySwitch()).toBeNull();

    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(getCompanySwitch()).toEqual({ pageCompanyId: '1', storedCompanyId: '2' });
  });

  it('never fires before the app has settled the company', () => {
    adoptCompanyId('1');
    forgetPageCompanyId();
    otherTabStores('2');
    expect(getCompanySwitch()).toBeNull();
  });

  it('is not a switch when another tab signs out (no stored company)', () => {
    settlePageCompanyId('1');
    otherTabStores(null);
    expect(getCompanySwitch()).toBeNull();
  });

  it('is not a switch when another tab signs out and back in to the same company', () => {
    settlePageCompanyId('1');
    otherTabStores(null);
    otherTabStores('1');
    expect(getCompanySwitch()).toBeNull();
  });

  it('never fires in the tab that switched (it adopts the id itself)', () => {
    settlePageCompanyId('1');
    adoptCompanyId('2');
    expect(checkForCompanySwitch()).toBeNull();
  });

  it('follows a further switch in place (B to C)', () => {
    settlePageCompanyId('1');
    otherTabStores('2');
    otherTabStores('3');
    expect(getCompanySwitch()).toEqual({ pageCompanyId: '1', storedCompanyId: '3' });
  });

  it('clears when the other tab switches back (A to B to A) and lets held requests go', async () => {
    settlePageCompanyId('1');
    otherTabStores('2');
    const released = vi.fn();
    const held = waitForCompanySwitch().then(released);
    await Promise.resolve();
    expect(released).not.toHaveBeenCalled();

    otherTabStores('1');
    await held;

    expect(getCompanySwitch()).toBeNull();
    expect(released).toHaveBeenCalledTimes(1);
  });

  it('stops listening after cleanup', () => {
    settlePageCompanyId('1');
    unwatch();
    otherTabStores('2');
    expect(getCompanySwitch()).toBeNull();
    unwatch = () => undefined;
  });
});

describe('unsaved bill', () => {
  it('is reported by each composer and withdrawn on its own', () => {
    expect(hasUnsavedBill()).toBe(false);
    reportUnsavedBill('invoice-composer', true);
    reportUnsavedBill('create-invoice-modal', true);
    reportUnsavedBill('create-invoice-modal', false);
    expect(hasUnsavedBill()).toBe(true);
    reportUnsavedBill('invoice-composer', false);
    expect(hasUnsavedBill()).toBe(false);
  });

  it('knows when the open bill is a saved one being edited', () => {
    reportUnsavedBill('invoice-composer', true, true);
    expect(unsavedBillIsSaved()).toBe(true);
    reportUnsavedBill('invoice-composer', false);
    reportUnsavedBill('invoice-composer', true);
    expect(unsavedBillIsSaved()).toBe(false);
    reportUnsavedBill('invoice-composer', false);
  });
});
