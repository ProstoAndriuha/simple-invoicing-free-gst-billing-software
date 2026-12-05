import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import api from '../api/client';
import type { Product } from '../types/api';
import { focusLeftCombobox } from './comboboxFocus';
import ComboboxCreateRow from './ComboboxCreateRow';
import { createOption, enterAction, filtersOnFocus, labelForValueChange, reachableRows } from './productComboboxCreate';
import { isTypedOver, knownPick, matchTypedItem, productsContaining, typingDropsPick } from './typedItemMatch';

type ProductComboboxProps = {
  id: string;
  products: Product[];
  value: string; // product id as string
  /** `how`: 'list' when the person picked it, 'typed' when the box picked an exact name it was left with. */
  onChange: (productId: string, product: Product, how: 'list' | 'typed') => void;
  onQueryChange?: (query: string) => void;
  /**
   * Called when the box is left holding typed text that picked nothing (no
   * single exact match), so the page can say the name isn't saved (#1297).
   */
  onLeaveUnpicked?: (text: string) => void;
  /**
   * Called on the first key that makes the text differ from the picked item's
   * name, so the page can drop the pick: the box never shows a name other than
   * the item the line will bill (#1374). Omit it and the pick stays as before.
   * Escape, until the box is left, puts the item back. `previous` is null when
   * the item isn't known here (a saved line's item past the loaded products):
   * then any key drops it.
   */
  onUnpick?: (previous: Product | null) => void;
  /** Pushes the open list this many px further down, clear of a one-line message under the box (#1297). A parent can override it with the CSS variable --combobox-list-offset (e.g. 0px where the message sits beside the box). */
  listOffset?: number;
  /**
   * Opt-in clear button, shown only once a product is selected. Omit it where
   * the selection is required (invoice line items).
   */
  onClear?: () => void;
  /**
   * Opt-in: the open list always ends with `+ Add new <noun>` (with the typed
   * text when there is some, #1272), which calls this with the typed name or ''.
   * Omit it where creating a product from here makes no sense.
   */
  onCreateNew?: (name: string) => void;
  /** What the add row and the 0-match line call a product. The invoice line says "item". */
  noun?: string;
  required?: boolean;
  /** Defaults to "Search by name or SKU…"; the invoice line says "Search or add an item" (#1219). */
  placeholder?: string;
};

export default function ProductCombobox({ id, products, value, onChange, onQueryChange, onLeaveUnpicked, onUnpick, listOffset = 0, onClear, onCreateNew, noun = 'product', required, placeholder = 'Search by name or SKU…' }: ProductComboboxProps) {
  // The item last picked here. A pick from the server's search may be missing from `products` (#1374).
  const [picked, setPicked] = useState<Product | null>(null);
  const selectedProduct = knownPick(products, value, picked);
  const [query, setQuery] = useState(selectedProduct ? `${selectedProduct.name} (${selectedProduct.sku})` : '');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [searching, setSearching] = useState(false);
  const [serverResults, setServerResults] = useState<Product[] | null>(null);
  // Typed since the list opened. Until then a picked product's label in the box
  // is not a name to create.
  const [typed, setTyped] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestRequest = useRef(0);
  // The item that was picked before its name was typed over (#1374), for Escape and for typing the same name back.
  // `product` is null for a saved line's item that isn't known here; Escape fetches it.
  const unpickedRef = useRef<{ id: string; product: Product | null } | null>(null);

  // Sync label when external value changes (e.g. default product on load, or the
  // form resetting after an invoice is saved, which keeps the same line id).
  const previousValue = useRef(value);
  useEffect(() => {
    const next = labelForValueChange(previousValue.current, value, products.find((prod) => String(prod.id) === value));
    previousValue.current = value;
    // The pick was dropped by typing: the text is the person's, not stale.
    if (next === '' && unpickedRef.current) return;
    if (next !== null) setQuery(next);
  }, [value, products]);

  // Typed text is not a selection. Without this, `required` passes as soon as
  // the box holds any text, and the line is submitted with no product.
  useEffect(() => {
    inputRef.current?.setCustomValidity(required && !value ? 'Pick a product from the list.' : '');
  }, [required, value]);

  // On blur, a typed name or SKU that exactly matches one product selects it.
  // Anything else typed is handed to the page (#1297).
  function handleBlur() {
    const previous = unpickedRef.current;
    unpickedRef.current = null;
    if (value) return;
    if (!query.trim()) return;
    // The old name typed back (any case or spacing) keeps the pick.
    if (previous?.product && !isTypedOver(query, previous.product)) { handleSelect(previous.product, 'typed'); return; }
    const match = matchTypedItem(query, [...(serverResults ?? []), ...products]);
    if (match.kind === 'exact') handleSelect(match.product, 'typed');
    else onLeaveUnpicked?.(query);
  }

  // Cleanup debounce timer on unmount
  useEffect(() => () => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    latestRequest.current += 1;
  }, []);

  // When typing: use server results (already filtered). When not typing: show full prop list.
  const suggestions = open
    ? serverResults !== null
      ? serverResults
      : searching && query.trim() !== ''
        ? productsContaining(query, products)
        : products
    : [];

  const create = open
    ? createOption({ query, typed: typed || !value, canCreate: Boolean(onCreateNew), noun })
    : null;
  const createIndex = suggestions.length;

  function handleCreate() {
    if (!create || !onCreateNew) return;
    latestRequest.current += 1;
    setOpen(false);
    setActiveIndex(-1);
    setSearching(false);
    setServerResults(null);
    setTyped(false);
    onCreateNew(create.name);
  }

  function handleInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const val = e.target.value;
    if (onUnpick && typingDropsPick(value, val, selectedProduct)) {
      unpickedRef.current = { id: value, product: selectedProduct ?? null };
      onUnpick(selectedProduct ?? null);
    }
    setQuery(val);
    setTyped(true);
    setSearching(true);
    setOpen(true);
    setActiveIndex(-1);
    onQueryChange?.(val);
    searchServer(val);
  }

  /* The server search for the text, 250 ms after the last key (or the focus). */
  function searchServer(val: string) {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    if (val.trim() === '') {
      latestRequest.current += 1;
      setServerResults(null);
      return;
    }
    const requestId = latestRequest.current + 1;
    latestRequest.current = requestId;
    searchTimerRef.current = setTimeout(() => {
      void (async () => {
        try {
          const res = await api.get<{ items: Product[] }>('/products/', {
            params: { page: 1, page_size: 30, search: val.trim() },
          });
          if (latestRequest.current !== requestId) return;
          setServerResults(res.data.items);
        } catch {
          if (latestRequest.current !== requestId) return;
          // silently ignore search errors
        }
      })();
    }, 250);
  }

  function handleSelect(product: Product, how: 'list' | 'typed' = 'list') {
    unpickedRef.current = null;
    setPicked(product);
    latestRequest.current += 1;
    setQuery(`${product.name} (${product.sku})`);
    setOpen(false);
    setActiveIndex(-1);
    setSearching(false);
    setServerResults(null);
    setTyped(false);
    onChange(String(product.id), product, how);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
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
      // With 0 matches and nothing highlighted, Enter still opens the sheet for
      // the typed name once the search has settled, as before #1272.
      const action = enterAction(activeIndex, suggestions.length, Boolean(create), Boolean(create?.name) && serverResults !== null);
      if (action === 'select') handleSelect(suggestions[activeIndex]);
      else if (action === 'create') handleCreate();
    } else if (e.key === 'Escape') {
      // Undo of typing over a picked item: the item, its price and GST come back.
      const dropped = unpickedRef.current;
      if (dropped && !value) {
        if (dropped.product) handleSelect(dropped.product, 'typed');
        else restoreUnknownPick(dropped.id);
        return;
      }
      latestRequest.current += 1;
      setOpen(false);
      setActiveIndex(-1);
      setSearching(false);
      setServerResults(null);
      if (selectedProduct) { setQuery(`${selectedProduct.name} (${selectedProduct.sku})`); setTyped(false); }
    }
  }

  /* Escape on a saved line's item that isn't in `products`: fetched, then put back as typed (a typed price stays).
     Another key, a pick or leaving the box first cancels it. */
  function restoreUnknownPick(productId: string) {
    const requestId = latestRequest.current + 1;
    latestRequest.current = requestId;
    setOpen(false);
    setActiveIndex(-1);
    setSearching(false);
    setServerResults(null);
    void api.get<Product>(`/products/${productId}`)
      .then((res) => {
        if (latestRequest.current !== requestId || unpickedRef.current?.id !== productId) return;
        handleSelect(res.data, 'typed');
      })
      .catch(() => undefined);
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
        latestRequest.current += 1;
        setOpen(false);
        setSearching(false);
        setServerResults(null);
        const p = knownPick(products, value, picked);
        if (p) { setQuery(`${p.name} (${p.sku})`); setTyped(false); }
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [value, products, picked]);

  /* A box left with typed text (not a picked item's label) opens on the items
     that match it, not on every product (#1297, as #1252 for the customer box). */
  function handleFocus() {
    const filter = filtersOnFocus(query, selectedProduct ? `${selectedProduct.name} (${selectedProduct.sku})` : null);
    setOpen(true);
    setSearching(filter);
    setTyped(false);
    setActiveIndex(-1);
    inputRef.current?.select();
    if (filter) searchServer(query);
  }

  const listboxId = `${id}-listbox`;
  const showClear = Boolean(onClear && value);
  const noMatchLine = searching && query.trim() !== '';

  function handleClear() {
    latestRequest.current += 1;
    setQuery('');
    setOpen(false);
    setSearching(false);
    setActiveIndex(-1);
    setServerResults(null);
    setTyped(false);
    onQueryChange?.('');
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
        latestRequest.current += 1;
        setServerResults(null);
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
        placeholder={placeholder}
        required={required}
      />
      {showClear && (
        <button
          type="button"
          className="combobox__clear"
          aria-label="Clear selection"
          // mousedown would fire before the outside-click handler re-syncs the
          // old label back in.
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
            top: listOffset ? `calc(100% + var(--combobox-list-offset, ${listOffset}px))` : '100%',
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
          {suggestions.map((p, i) => (
            <li
              key={p.id}
              id={`${id}-option-${i}`}
              role="option"
              aria-selected={String(p.id) === value}
              onMouseDown={(e) => { e.preventDefault(); handleSelect(p); }}
              style={{
                padding: '8px 12px',
                cursor: 'pointer',
                background: i === activeIndex ? 'var(--accent)' : String(p.id) === value ? 'var(--surface-subtle)' : 'transparent',
                color: i === activeIndex ? 'var(--on-accent)' : 'var(--text)',
              }}
            >
              {p.name} <span style={{ opacity: 0.75, fontSize: '0.85em', color: i === activeIndex ? 'var(--on-accent)' : 'var(--muted)' }}>({p.sku})</span>
            </li>
          ))}
          {create && (
            <ComboboxCreateRow id={`${id}-option-${createIndex}`} label={create.label} active={activeIndex === createIndex} divider onCreate={handleCreate} />
          )}
        </ul>
      )}
      {open && suggestions.length === 0 && (create || noMatchLine) && (
        <div
          style={{
            position: 'absolute',
            top: listOffset ? `calc(100% + var(--combobox-list-offset, ${listOffset}px))` : '100%',
            left: 0,
            right: 0,
            zIndex: 50,
            border: '1px solid var(--border)',
            borderRadius: '6px',
            background: 'var(--surface)',
            boxShadow: '0 4px 12px rgb(var(--rgb-shadow) / 0.12)',
            overflow: 'hidden',
          }}
        >
          {noMatchLine && (
            <div style={{ padding: '8px 12px', color: 'var(--text-muted)', fontSize: '0.9em' }}>
              No {noun}s matching "{query}"
            </div>
          )}
          {create && (
            <ul ref={listRef} id={listboxId} role="listbox" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
              <ComboboxCreateRow id={`${id}-option-0`} label={create.label} active={activeIndex === 0} divider={noMatchLine} onCreate={handleCreate} />
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
