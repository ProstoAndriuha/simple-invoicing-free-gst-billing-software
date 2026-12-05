import { create } from 'zustand';
import { saveFirstInvoiceTourStatus } from '../api/auth';
import { guideFor, type ComposerFacts, type FirstInvoiceTourStatus } from '../features/firstInvoiceTour/tourSteps';
import { useAuthStore } from './useAuthStore';

/** Keeps a running walkthrough alive through a page reload in this tab. Whose it is stops it following a sign-out. */
const RUNNING_KEY = 'first_invoice_tour_running_for';

/** The step the walkthrough was last on, with whose it is, so a reload on another page still says the right step. */
const STEP_KEY = 'first_invoice_tour_last_step';

function readLastStep(owner: string | null): number {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STEP_KEY) ?? 'null');
    if (owner && saved?.owner === owner && [1, 2, 3].includes(saved.step)) return saved.step;
  } catch {
    /* Falls back to step 1, as before. */
  }
  return 1;
}

function writeLastStep(owner: string | null, step: number | null): void {
  try {
    if (owner && step) sessionStorage.setItem(STEP_KEY, JSON.stringify({ owner, step }));
    else sessionStorage.removeItem(STEP_KEY);
  } catch {
    /* A reload then shows step 1, which is not worth breaking anything over. */
  }
}

function readRunningFor(): string | null {
  try {
    return sessionStorage.getItem(RUNNING_KEY);
  } catch {
    return null;
  }
}

function writeRunningFor(email: string | null): void {
  try {
    if (email) sessionStorage.setItem(RUNNING_KEY, email);
    else sessionStorage.removeItem(RUNNING_KEY);
  } catch {
    /* A reload then ends the walkthrough, which is not worth breaking anything over. */
  }
}

/** Saved to the account, so it holds on every device. A failed save only means being offered it once more. */
export function recordTourAnswer(status: FirstInvoiceTourStatus): void {
  const { setFirstInvoiceTourStatus } = useAuthStore.getState();
  setFirstInvoiceTourStatus(status);
  saveFirstInvoiceTourStatus(status)
    .then(setFirstInvoiceTourStatus)
    .catch(() => undefined);
}

type TourState = {
  phase: 'idle' | 'running' | 'done';
  owner: string | null;
  facts: ComposerFacts | null;
  /** The step the invoice page last showed. The paused strip names it once the page (and its facts) is gone. */
  lastStep: number;
  start: () => void;
  /**
   * Leaving part way counts as skipping. The dashboard's offer card does not come
   * back after that (tourOffer), but the walkthrough can be started again: from
   * "Show me how" on the composer while the company has no invoice, and from
   * "Walk me through it" on the Get-started card.
   */
  exit: () => void;
  /** The invoice page calls this when a sales invoice is saved. Does nothing unless the walkthrough is running. */
  invoiceCreated: () => void;
  close: () => void;
  report: (facts: ComposerFacts | null) => void;
};

const runningFor = readRunningFor();

export const useFirstInvoiceTourStore = create<TourState>((set, get) => ({
  phase: runningFor ? 'running' : 'idle',
  owner: runningFor,
  facts: null,
  lastStep: readLastStep(runningFor),

  start: () => {
    const owner = useAuthStore.getState().userEmail;
    const facts = get().facts;
    const step = facts ? guideFor(facts).step : 1;
    writeRunningFor(owner);
    writeLastStep(owner, step);
    set({ phase: 'running', owner, lastStep: step });
  },

  exit: () => {
    writeRunningFor(null);
    writeLastStep(null, null);
    set({ phase: 'idle', owner: null });
    recordTourAnswer('skipped');
  },

  invoiceCreated: () => {
    if (get().phase !== 'running') return;
    writeRunningFor(null);
    writeLastStep(null, null);
    set({ phase: 'done' });
    recordTourAnswer('completed');
  },

  close: () => {
    writeLastStep(null, null);
    set({ phase: 'idle', owner: null });
  },

  report: (facts) => {
    if (!facts) {
      set({ facts });
      return;
    }
    const step = guideFor(facts).step;
    writeLastStep(get().owner, step);
    set({ facts, lastStep: step });
  },
}));
