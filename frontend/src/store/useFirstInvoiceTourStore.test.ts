import { beforeEach, describe, expect, it, vi } from 'vitest';

const saved = vi.hoisted(() => [] as string[]);

vi.mock('../api/auth', () => ({
  saveFirstInvoiceTourStatus: (status: string) => {
    saved.push(status);
    return Promise.resolve(status);
  },
}));

vi.mock('./useAuthStore', () => {
  const state = {
    userEmail: 'owner@example.invalid',
    firstInvoiceTourStatus: null as string | null,
    setFirstInvoiceTourStatus: (status: string) => {
      state.firstInvoiceTourStatus = status;
    },
  };
  return { useAuthStore: { getState: () => state } };
});

import { useFirstInvoiceTourStore } from './useFirstInvoiceTourStore';
import { useAuthStore } from './useAuthStore';

beforeEach(() => {
  saved.length = 0;
  useFirstInvoiceTourStore.setState({ phase: 'idle', owner: null, facts: null, lastStep: 1 });
});

describe('the first-invoice walkthrough can be started again', () => {
  it('starts after "Exit walkthrough" was recorded as skipped', () => {
    const tour = useFirstInvoiceTourStore.getState();
    tour.start();
    expect(useFirstInvoiceTourStore.getState()).toMatchObject({ phase: 'running', owner: 'owner@example.invalid' });

    tour.exit();
    expect(useFirstInvoiceTourStore.getState().phase).toBe('idle');
    expect(useAuthStore.getState().firstInvoiceTourStatus).toBe('skipped');
    expect(saved).toEqual(['skipped']);

    // "Show me how" on the composer.
    useFirstInvoiceTourStore.getState().start();
    expect(useFirstInvoiceTourStore.getState()).toMatchObject({ phase: 'running', owner: 'owner@example.invalid' });
  });

  it('records "completed" when the restarted walkthrough ends in an invoice', () => {
    const tour = useFirstInvoiceTourStore.getState();
    tour.start();
    tour.exit();
    tour.start();
    tour.invoiceCreated();
    expect(useFirstInvoiceTourStore.getState().phase).toBe('done');
    expect(saved).toEqual(['skipped', 'completed']);
  });
});

describe('lastStep', () => {
  it('keeps the step the invoice page last showed after it stops reporting', () => {
    useFirstInvoiceTourStore.getState().start();
    useFirstInvoiceTourStore.getState().report({
      ledgerCount: 1, productCount: 0, ledgerChosen: false, productChosen: false, isSales: true,
      stockShortage: false, ledgerFormOpen: false, productFormOpen: false, stockFormOpen: false,
    });
    const step = useFirstInvoiceTourStore.getState().lastStep;
    expect(step).toBeGreaterThan(1);
    useFirstInvoiceTourStore.getState().report(null);
    expect(useFirstInvoiceTourStore.getState().lastStep).toBe(step);
    useFirstInvoiceTourStore.getState().start();
    expect(useFirstInvoiceTourStore.getState().lastStep).toBe(1);
  });
});

describe('lastStep across a reload', () => {
  const facts = {
    ledgerCount: 1, productCount: 0, ledgerChosen: false, productChosen: false, isSales: true,
    stockShortage: false, ledgerFormOpen: false, productFormOpen: false, stockFormOpen: false,
  };

  async function reloaded() {
    vi.resetModules();
    return (await import('./useFirstInvoiceTourStore')).useFirstInvoiceTourStore;
  }

  // The tests run in node, which has no sessionStorage.
  beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
      clear: () => data.clear(),
    });
  });

  it('keeps the step the tab was on when the page reloads', async () => {
    useFirstInvoiceTourStore.getState().start();
    useFirstInvoiceTourStore.getState().report(facts);
    const step = useFirstInvoiceTourStore.getState().lastStep;
    expect(step).toBeGreaterThan(1);
    expect((await reloaded()).getState()).toMatchObject({ phase: 'running', lastStep: step });
  });

  it('uses the composer’s current step (not 1) when started via "Show me how" on step 2 or 3', async () => {
    // Step 2: customer exists, no items yet, walkthrough not running.
    useFirstInvoiceTourStore.getState().report(facts);
    useFirstInvoiceTourStore.getState().start();
    expect(useFirstInvoiceTourStore.getState().lastStep).toBe(2);
    useFirstInvoiceTourStore.getState().report(null);
    expect(useFirstInvoiceTourStore.getState().lastStep).toBe(2);
    expect((await reloaded()).getState()).toMatchObject({ phase: 'running', lastStep: 2 });

    // Step 3: customer and item chosen, walkthrough restarted from composer.
    const step3Facts = { ...facts, productCount: 1, ledgerChosen: true, productChosen: true };
    useFirstInvoiceTourStore.getState().exit();
    useFirstInvoiceTourStore.getState().report(step3Facts);
    useFirstInvoiceTourStore.getState().start();
    expect(useFirstInvoiceTourStore.getState().lastStep).toBe(3);
    useFirstInvoiceTourStore.getState().report(null);
    expect((await reloaded()).getState()).toMatchObject({ phase: 'running', lastStep: 3 });
  });

  it('falls back to step 1 for another owner or a bad saved step', async () => {
    sessionStorage.setItem('first_invoice_tour_running_for', 'owner@example.invalid');
    sessionStorage.setItem('first_invoice_tour_last_step', JSON.stringify({ owner: 'other@example.invalid', step: 3 }));
    expect((await reloaded()).getState().lastStep).toBe(1);
    sessionStorage.setItem('first_invoice_tour_last_step', JSON.stringify({ owner: 'owner@example.invalid', step: 9 }));
    expect((await reloaded()).getState().lastStep).toBe(1);
  });

  it('forgets the step when the walkthrough is exited', async () => {
    useFirstInvoiceTourStore.getState().start();
    useFirstInvoiceTourStore.getState().report(facts);
    useFirstInvoiceTourStore.getState().exit();
    expect(sessionStorage.getItem('first_invoice_tour_last_step')).toBeNull();
    expect((await reloaded()).getState()).toMatchObject({ phase: 'idle', lastStep: 1 });
  });
});
