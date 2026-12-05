import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import api from '../api/client';
import type { Ledger } from '../types/api';
import { focusLeftCombobox } from './comboboxFocus';
import ComboboxCreateRow from './ComboboxCreateRow';
import { createOption, enterAction, filtersOnFocus, reachableRows } from './productComboboxCreate';
import { blurAction, deferredPickStillDue, isTypedOverLedger, ledgersContaining, outsideMouseDownAction } from '../utils/typedLedgerMatch';

type LedgerComboboxProps = {
  id: string;
  ledgers: Ledger[];
  value: string; // ledger id as string
  /**
   * Called with the picked ledger's id and, for a pick from the list, the ledger itself.
   * A row found by the server search is not in the page's `ledgers` (only the first page
   * is loaded), so a page that reads the ledger's GSTIN or state needs the object (#1351).
   */
  onChange: (ledgerId: string, ledger?: Ledger) => void;
  /**
   * Opt-in clear button, shown only once a ledger is selected. Omit it where
   * the selection is required (invoice forms) — there, having no ledger is not
   * a valid state, so there is nothing to clear back to.
   */
  onClear?: () => void;
  required?: boolean;
  disabled?: boolean;
  /** Message for the field when nothing is chosen. Default suits a generic ledger picker. */
  requiredMessage?: string;
  /** Placeholder while there are no ledgers at all. */
  emptyPlaceholder?: string;
  /**
   * Keep the box enabled with no ledgers, so a required check can still fail
   * on it. A disabled control is skipped by form validation, and the form
   * would be sent with no ledger. Focus then lands on it with nothing to pick.
   */
  keepEnabledWhenEmpty?: boolean;
  /**
   * Opt-in: the open list always ends with `+ Add new <noun>` (with the typed
   * text when there is some, #1272), which calls this with the typed name or
   * ''. Mirrors ProductCombobox. Without it the box keeps the generic
   * "No ledgers matching" line (Ledgers pages).
   */
  onCreateNew?: (name: string) => void;
  /** What the new record is called in the add row ("customer", "supplier"). */
  noun?: string;
  /** Shown as one muted line in the focused, empty dropdown while there are no ledgers at all. */
  emptyHint?: string;
  /**
   * Set true once to focus the box without opening its list (the composer's
   * desktop autofocus). The caller decides when; this only moves focus.
   */
  focusOnce?: boolean;
  /** Told whenever the list opens or closes, so the page can hide a hint the list would cover. */
  onOpenChange?: (open: boolean) => void;
  /** Told the text in the box as it is typed ('' once a ledger is picked or cleared), so the page can word what is wrong with it (#1252). */
  onTextChange?: (text: string) => void;
  /**
   * Called when the box is left holding typed text that picked nothing (no
   * single exact name), so the page can check it against the server (#1252).
   */
  onLeaveUnpicked?: (text: string) => void;
  /**
   * Focus the box when `id` changes (not on mount): with the list open, or
   * without (the focus after a refused save, so the list does not cover the message).
   */
  focusRequest?: { id: number; open: boolean };
  /**
   * Opt-in: runs the pick of an exact typed name on blur through this, so the
   * page can hold it until a mouse press or tap has ended (#1373). The pick can
   * add a line under the box and move the button being pressed. Without it the
   * name is picked at once. Putting a picked label back is never held.
   */
  deferLeave?: (fn: () => void) => void;
  /**
   * Opt-in (#1393): called on the first key that makes the text differ from
   * the picked ledger's name (case and extra spaces ignored), emptying the box
   * included. The page drops the pick (`value` becomes ''), so the text and the
   * pick never disagree. Escape puts the ledger back until the box is left;
   * typing its name back and leaving the box picks it again. Without it, text
   * typed over a pick goes back to the picked label when the box is left.
   */
  onUnpick?: (previous: Ledger | null) => void;
};

export default function LedgerCombobox({ id, ledgers, value, onChange, onClear, required, disabled, requiredMessage = 'Pick a ledger from the list.', emptyPlaceholder = 'No ledgers available', keepEnabledWhenEmpty, onCreateNew, noun = 'ledger', emptyHint, focusOnce, onOpenChange, onTextChange, onLeaveUnpicked, focusRequest, deferLeave, onUnpick }: LedgerComboboxProps) {
  const formatLedgerLabel = (ledger: Ledger) => ledger.gst ? `${ledger.name} (${ledger.gst})` : ledger.name;
  const selectedLedger = ledgers.find((l) => String(l.id) === value);
  const [query, setQuery] = useState(selectedLedger ? formatLedgerLabel(selectedLedger) : '');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [searching, setSearching] = useState(false);
  const [serverResults, setServerResults] = useState<Ledger[] | null>(null);
  // Typed since the list opened. Until then a picked ledger's label in the box
  // is not a name to create.
  const [typed, setTyped] = useState(false);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestRequest = useRef(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const skipOpenOnFocus = useRef(false);
  /* The pick dropped by typing (#1393), for Escape and for its name typed back. `ledger` is null when the box didn't know it; `shown` is the text it showed. */
  const unpickedRef = useRef<{ id: string; ledger: Ledger | null; shown: string } | null>(null);
  /* The ledger this box picked itself: a server row isn't in `ledgers`. */
  const pickedRef = useRef<Ledger | null>(null);
  /* What a held pick checks when it runs: the box as it is then, not as it was at the blur. */
  const latest = useRef<{ query: string; value: string; select: (ledger: Ledger) => void }>({ query, value, select: () => {} });

  useEffect(() => { onOpenChange?.(open); }, [open, onOpenChange]);

  useEffect(() => {
    if (!focusOnce) return;
    skipOpenOnFocus.current = true;
    inputRef.current?.focus();
    skipOpenOnFocus.current = false;
  }, [focusOnce]);

  const requestedFocus = useRef(focusRequest?.id ?? 0);
  useEffect(() => {
    if (!focusRequest || focusRequest.id === requestedFocus.current) return;
    requestedFocus.current = focusRequest.id;
    skipOpenOnFocus.current = !focusRequest.open;
    inputRef.current?.focus();
    skipOpenOnFocus.current = false;
    // Already focused: no focus event, so open the list here.
    if (focusRequest.open) { setOpen(true); setActiveIndex(-1); }
  }, [focusRequest]);

  const clearServerSearch = useCallback(() => {
    latestRequest.current += 1;
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = null;
    setServerResults(null);
  }, []);

  useEffect(() => () => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    latestRequest.current += 1;
  }, []);

  // Sync label when external value changes (e.g. default ledger on load)
  useEffect(() => {
    const l = ledgers.find((ledger) => String(ledger.id) === value);
    if (l) setQuery(formatLedgerLabel(l));
  }, [value, ledgers]);

  // Typed text is not a selection, so `required` alone would pass with a
  // half-typed name and no ledger. Mirrors ProductCombobox.
  useEffect(() => {
    inputRef.current?.setCustomValidity(required && !value ? requiredMessage : '');
  }, [required, value, requiredMessage]);

  // Server results win when present. Callers hand us only the first page of
  // ledgers, so on a large book the one being searched for is very likely not
  // in that slice at all — filtering the prop alone would report "no match" for
  // a ledger that plainly exists. Mirrors ProductCombobox.
  const suggestions = open
    ? serverResults !== null
      ? serverResults
      : searching && query.trim() !== ''
        ? ledgersContaining(query, ledgers)
        : ledgers
    : [];

  const create = open
    ? createOption({ query, typed: typed || !value, canCreate: Boolean(onCreateNew), noun })
    : null;
  const createIndex = suggestions.length;

  function handleCreate() {
    if (!create || !onCreateNew) return;
    clearServerSearch();
    setOpen(false);
    setActiveIndex(-1);
    setSearching(false);
    setTyped(false);
    onCreateNew(create.name);
  }

  function handleInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const val = e.target.value;
    const known = selectedLedger ?? (pickedRef.current && String(pickedRef.current.id) === value ? pickedRef.current : undefined);
    /* A pick the box doesn't know (a saved bill's customer past the page) can't be compared, so any key drops it, as on an item line. */
    if (onUnpick && value && (!known || isTypedOverLedger(val, known))) {
      unpickedRef.current = { id: value, ledger: known ?? null, shown: query };
      onUnpick(known ?? null);
    }
    setQuery(val);
    setTyped(true);
    setSearching(true);
    setOpen(true);
    setActiveIndex(-1);
    onTextChange?.(val);
    searchServer(val);
  }

  /* The server search for the text, 250 ms after the last key (or the focus). */
  function searchServer(val: string) {
    clearServerSearch();
    if (val.trim() === '') return;
    const requestId = latestRequest.current;
    searchTimerRef.current = setTimeout(() => {
      void (async () => {
        try {
          const res = await api.get<{ items: Ledger[] }>('/ledgers/', {
            params: { page: 1, page_size: 30, search: val.trim() },
          });
          if (latestRequest.current === requestId) setServerResults(res.data.items);
        } catch {
          // silently ignore search errors
        }
      })();
    }, 250);
  }

  function handleSelect(ledger: Ledger) {
    unpickedRef.current = null;
    pickedRef.current = ledger;
    clearServerSearch();
    setQuery(formatLedgerLabel(ledger));
    setOpen(false);
    setActiveIndex(-1);
    setSearching(false);
    setTyped(false);
    onTextChange?.('');
    onChange(String(ledger.id), ledger);
  }

  useEffect(() => { latest.current = { query, value, select: handleSelect }; });

  // On blur, a typed name that is exactly one ledger's name selects it, also
  // over a picked ledger; other text over a picked ledger goes back to its
  // label. Anything else typed is handed to the page (#1252). Only the page's
  // ledgers are matched (see blurAction).
  function handleBlur() {
    /* Escape undoes an unpick only until the box is left (#1393). */
    const previous = unpickedRef.current;
    unpickedRef.current = null;
    /* A server row picked by hand is not in `ledgers`: a same-named page ledger must not replace it. */
    if (value && !selectedLedger) return;
    /* The dropped customer's name typed back (any case or spacing) picks it again, also when it isn't in `ledgers`. */
    const typedBack = !value && previous?.ledger && query.trim() && !isTypedOverLedger(query, previous.ledger) ? previous.ledger : null;
    const action = typedBack
      ? { kind: 'select' as const, ledger: typedBack }
      : blurAction(query, value && selectedLedger ? formatLedgerLabel(selectedLedger) : null, ledgers);
    if (action.kind === 'select') {
      if (!deferLeave) { handleSelect(action.ledger); return; }
      const at = { query, value };
      const ledger = action.ledger;
      /* Picked once the press has ended, and only if the text is the same and nothing was picked meanwhile (#1373). */
      deferLeave(() => { if (deferredPickStillDue(at, latest.current)) latest.current.select(ledger); });
    } else if (action.kind === 'restore') {
      clearServerSearch();
      setQuery(formatLedgerLabel(selectedLedger as Ledger));
      setTyped(false);
      setSearching(false);
      onTextChange?.('');
    } else if (action.kind === 'leave') onLeaveUnpicked?.(action.text);
  }

  function handleFocus() {
    const filter = filtersOnFocus(query, selectedLedger ? formatLedgerLabel(selectedLedger) : null);
    if (!skipOpenOnFocus.current) setOpen(true);
    setSearching(filter);
    setTyped(false);
    inputRef.current?.select();
    if (filter && !skipOpenOnFocus.current) searchServer(query);
  }

  /** Escape after typing over a pick (#1393): the pick, its label and what goes with it on the page come back. */
  function undoUnpick(dropped: { id: string; ledger: Ledger | null; shown: string }) {
    if (dropped.ledger) { handleSelect(dropped.ledger); return; }
    unpickedRef.current = null;
    clearServerSearch();
    setQuery(dropped.shown);
    setOpen(false);
    setActiveIndex(-1);
    setSearching(false);
    setTyped(false);
    onTextChange?.('');
    onChange(dropped.id);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape' && unpickedRef.current && !value) {
      e.preventDefault();
      /* This Escape belongs to the box: a page that closes its form on Escape (credit notes) must not close it too. */
      e.stopPropagation();
      undoUnpick(unpickedRef.current);
      return;
    }
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        setOpen(true);
        setActiveIndex(0);
        e.preventDefault();
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, reachableRows(suggestions.length, Boolean(create)) - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const action = enterAction(activeIndex, suggestions.length, Boolean(create));
      if (action === 'select') handleSelect(suggestions[activeIndex]);
      else if (action === 'create') handleCreate();
    } else if (e.key === 'Escape') {
      clearServerSearch();
      setOpen(false);
      setActiveIndex(-1);
      setSearching(false);
      const l = ledgers.find((ledger) => String(ledger.id) === value);
      if (l) { setQuery(formatLedgerLabel(l)); setTyped(false); onTextChange?.(''); }
    }
  }

  // Scroll active item into view
  useEffect(() => {
    if (activeIndex >= 0 && listRef.current) {
      const item = listRef.current.children[activeIndex] as HTMLElement | undefined;
      item?.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  // Close on outside click
  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        clearServerSearch();
        setOpen(false);
        setSearching(false);
        /* The input's blur comes right after this mousedown and decides what the text was (pick, restore or hand to the page): restoring here first made a click on Create invoice save the old customer. */
        if (outsideMouseDownAction(document.activeElement === inputRef.current) === 'close-only') return;
        const l = ledgers.find((ledger) => String(ledger.id) === value);
        if (l) { setQuery(formatLedgerLabel(l)); setTyped(false); onTextChange?.(''); }
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [value, ledgers, clearServerSearch, onTextChange]);

  const listboxId = `${id}-listbox`;
  const showClear = Boolean(onClear && value);
  const showEmptyHint = Boolean(emptyHint) && query.trim() === '' && ledgers.length === 0;
  const noMatchLine = searching && query.trim() !== '';

  function handleClear() {
    unpickedRef.current = null;
    clearServerSearch();
    setQuery('');
    setOpen(false);
    setSearching(false);
    setActiveIndex(-1);
    setTyped(false);
    onTextChange?.('');
    onClear?.();
    inputRef.current?.focus();
  }

  return (
    <div ref={containerRef} className="combobox" style={{ position: 'relative' }}
      onBlur={(e) => {
        // Tab or Shift+Tab into another box: close the list. A mouse pick keeps
        // focus in the input (options preventDefault on mousedown), so it is
        // not affected, and the typed text is left as it is.
        if (!focusLeftCombobox(containerRef.current, e.relatedTarget)) return;
        clearServerSearch();
        setOpen(false);
        setSearching(false);
        setActiveIndex(-1);
      }}
    >
      <input
        ref={inputRef}
        id={id}
        className={`input${showClear ? ' input--clearable' : ''}`}
        type="text"
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        aria-controls={listboxId}
        aria-activedescendant={activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined}
        value={query}
        onChange={handleInputChange}
        onFocus={handleFocus}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        placeholder={ledgers.length === 0 ? emptyPlaceholder : 'Search by name or GSTIN…'}
        required={required}
        disabled={disabled || (ledgers.length === 0 && !keepEnabledWhenEmpty)}
        data-focus-on-error={ledgers.length === 0 ? 'true' : undefined}
      />
      {showClear && (
        <button
          type="button"
          className="combobox__clear"
          aria-label="Clear selection"
          // mousedown would fire before the input's blur/outside-click handler
          // re-syncs the old label back in.
          onMouseDown={(e) => { e.preventDefault(); handleClear(); }}
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
      {open && suggestions.length > 0 && (
        <ul
          ref={listRef}
          id={listboxId}
          role="listbox"
          className="combobox__list"
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            zIndex: 50,
            maxHeight: '200px',
            overflowY: 'auto',
            // Keyboard scrolling stops a match short of the pinned add row.
            scrollPaddingBottom: create ? 44 : undefined,
            margin: 0,
            padding: 0,
            listStyle: 'none',
            border: '1px solid var(--border)',
            borderRadius: '6px',
            background: 'var(--surface)',
            boxShadow: '0 4px 12px rgb(var(--rgb-shadow) / 0.12)',
          }}
        >
          {suggestions.map((l, i) => (
            <li
              key={l.id}
              id={`${id}-option-${i}`}
              role="option"
              aria-selected={String(l.id) === value}
              onMouseDown={(e) => { e.preventDefault(); handleSelect(l); }}
              style={{
                padding: '8px 12px',
                cursor: 'pointer',
                background: i === activeIndex ? 'var(--accent)' : String(l.id) === value ? 'var(--surface-subtle)' : 'transparent',
                color: i === activeIndex ? 'var(--on-accent)' : 'var(--text)',
              }}
            >
              {l.name}
              {l.gst ? (
                <span style={{ opacity: 0.75, fontSize: '0.85em', color: i === activeIndex ? 'var(--on-accent)' : 'var(--muted)' }}> ({l.gst})</span>
              ) : null}
            </li>
          ))}
          {create && (
            <ComboboxCreateRow id={`${id}-option-${createIndex}`} label={create.label} active={activeIndex === createIndex} divider onCreate={handleCreate} />
          )}
        </ul>
      )}
      {open && suggestions.length === 0 && (create || showEmptyHint || noMatchLine) && (
        <div
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            zIndex: 50,
            border: '1px solid var(--border)',
            borderRadius: '6px',
            background: 'var(--surface)',
            overflow: 'hidden',
          }}
        >
          {/* With 0 customers the first-customer hint shows, and the add row sits under it. */}
          {showEmptyHint && (
            <div style={{ padding: '8px 12px', color: 'var(--text-muted)', fontSize: '0.9em' }}>
              {emptyHint}
            </div>
          )}
          {noMatchLine && (
            <div style={{ padding: '8px 12px', color: 'var(--text-muted)', fontSize: '0.9em' }}>
              No {onCreateNew ? `${noun}s` : 'ledgers'} matching "{query}"
            </div>
          )}
          {create && (
            <ul ref={listRef} id={listboxId} role="listbox" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
              <ComboboxCreateRow id={`${id}-option-0`} label={create.label} active={activeIndex === 0} divider={showEmptyHint || noMatchLine} onCreate={handleCreate} />
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
