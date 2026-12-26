import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, Ref } from 'react';
import { createPortal } from 'react-dom';
import {
  Copy,
  Factory,
  MoreHorizontal,
  Pencil,
  ScanBarcode,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import PublishToMarketplaceButton from '../../components/PublishToMarketplaceButton';
import { usePublishToMarketplace } from '../../components/usePublishToMarketplace';
import { anchorMoved, chooseMenuItem, nextMenuIndex, placeMenu, rowMenuItems } from './rowActionsMenu';
import type { MenuItem, RowActionHandlers } from './rowActionsMenu';
import type { CatalogueRow } from './types';

type RowActionsProps = RowActionHandlers & { row: CatalogueRow };

/**
 * The actions cell on a desktop table: Edit, and everything else behind "⋯".
 *
 * A row of seven icon buttons made the table wider than its card at laptop
 * widths (#1283), and the last of them, Delete, sat off the right edge. Quick
 * edit is the one used on most rows, so it keeps a labelled button.
 *
 * The menu is portalled to <body>: the table wrapper scrolls sideways, so it
 * clips anything that overflows it, and a menu on the last rows would be cut
 * off at the bottom of the card.
 */
export default function CatalogueRowActions({ row, ...handlers }: RowActionsProps) {
  const { onStartEdit } = handlers;
  // Owned here, not by the menu item: the menu unmounts when an item is chosen,
  // and the form it opens has to outlive it.
  const publish = usePublishToMarketplace({
    productId: row.id,
    productName: row.name,
    quantity: row.current_stock,
  });

  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const focusOnOpen = useRef<'first' | 'last'>('first');
  const openWidth = useRef(0);
  // Where ⋯ was when the menu was placed beside it.
  const placedAt = useRef<DOMRect | null>(null);
  const menuId = useId();

  // Built only while open: every row renders this cell.
  const items = open ? rowMenuItems(row, handlers, publish) : [];

  const enabledItems = () => menuItemsIn(menuRef.current);

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    setPosition(null);
    placedAt.current = null;
    if (returnFocus) triggerRef.current?.focus({ preventScroll: true });
  }, [setOpen, setPosition]);

  const openMenu = (focus: 'first' | 'last') => {
    focusOnOpen.current = focus;
    openWidth.current = window.innerWidth;
    setOpen(true);
  };

  // Measured before paint, so the menu never flashes at the wrong spot.
  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !menuRef.current) return;
    placedAt.current = triggerRef.current.getBoundingClientRect();
    setPosition(
      placeMenu(
        placedAt.current,
        { width: menuRef.current.offsetWidth, height: menuRef.current.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
      ),
    );
  }, [open]);

  // Focus waits for the position: a hidden item cannot take focus.
  useEffect(() => {
    if (!open || !position) return;
    const enabled = menuItemsIn(menuRef.current);
    enabled[focusOnOpen.current === 'first' ? 0 : enabled.length - 1]?.focus({
      preventScroll: true,
    });
  }, [open, position]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      // A click on plain page would drop focus to <body>; keep it on ⋯ instead.
      // A click on another control still takes focus there.
      if (!(target instanceof Element && target.closest(FOCUSABLE))) event.preventDefault();
      close(true);
    };
    // Closing is simpler than chasing the button: the menu is fixed to the
    // window, so a scroll that moves ⋯ (the page's, or the rows reflowing)
    // would leave it behind. A scroll that leaves ⋯ in place keeps it open:
    // sideways in the table, where the Actions column is pinned, or one that
    // happened before the menu was placed (see anchorMoved).
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      const trigger = triggerRef.current;
      if (
        trigger?.isConnected &&
        placedAt.current &&
        !anchorMoved(placedAt.current, trigger.getBoundingClientRect())
      ) {
        return;
      }
      close(Boolean(menuRef.current?.contains(document.activeElement)));
    };
    // Width only: a tablet's address bar showing or hiding fires resize with a
    // new height, and that must not shut the menu under the user's finger.
    const onResize = () => {
      if (window.innerWidth === openWidth.current) return;
      close(Boolean(menuRef.current?.contains(document.activeElement)));
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open, close]);

  const onTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
      event.preventDefault();
      openMenu('first');
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      openMenu('last');
    }
  };

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      // Stops the page's own Escape handlers closing something else as well.
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key === 'Tab') {
      // Focus goes back to ⋯ first, so Tab carries on from the row, not from
      // the end of <body> where the menu lives.
      close(true);
      return;
    }
    const enabled = enabledItems();
    const next = nextMenuIndex(
      event.key,
      enabled.indexOf(document.activeElement as HTMLButtonElement),
      enabled.length,
    );
    if (next === null) return;
    event.preventDefault();
    enabled[next].focus();
  };

  return (
    <div className="catalogue-row__actions">
      <button
        type="button"
        className="button button--ghost button--small catalogue-row__edit"
        onClick={() => onStartEdit(row)}
        title={`Quick edit ${row.name}`}
        aria-label={`Quick edit ${row.name}`}
      >
        <Pencil size={14} aria-hidden="true" />
        Edit
      </button>
      <button
        ref={triggerRef}
        type="button"
        className="button button--ghost button--icon catalogue-row__more"
        onClick={() => (open ? close(false) : openMenu('first'))}
        onKeyDown={onTriggerKeyDown}
        title={`More actions for ${row.name}`}
        aria-label={`More actions for ${row.name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
      >
        <MoreHorizontal size={16} aria-hidden="true" />
      </button>

      {open
        ? createPortal(
            <RowActionsMenu
              menuRef={menuRef}
              id={menuId}
              productName={row.name}
              items={items}
              position={position}
              onKeyDown={onMenuKeyDown}
              onChoose={(item) => chooseMenuItem(item, () => close(true))}
            />,
            document.body,
          )
        : null}

      {/* Portalled too: inside the pinned cell (sticky, z-index 2) the form
          would sit under the page header and the later rows' pinned cells. No
          document when rendered to a string, and nothing is open then anyway. */}
      {publish.dialogs && typeof document !== 'undefined'
        ? createPortal(publish.dialogs, document.body)
        : null}
    </div>
  );
}

const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex], [contenteditable="true"]';

/** The items the arrow keys move between. A disabled one is included, so it
 *  is announced with its reason rather than silently skipped. */
function menuItemsIn(menu: HTMLElement | null): HTMLButtonElement[] {
  return Array.from(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
}

type RowActionsMenuProps = {
  id: string;
  productName: string;
  items: MenuItem[];
  position: { top: number; left: number } | null;
  onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  onChoose: (item: MenuItem) => void;
  menuRef?: Ref<HTMLDivElement>;
};

/** The menu itself. Hook-free, so a test can render it to a string. */
export function RowActionsMenu({
  id,
  productName,
  items,
  position,
  onKeyDown,
  onChoose,
  menuRef,
}: RowActionsMenuProps) {
  return (
    <div
      ref={menuRef}
      id={id}
      className="action-dropdown__menu catalogue-row-menu"
      role="menu"
      aria-label={`Actions for ${productName}`}
      // Hidden only while it is measured: the layout effect places it before paint.
      style={position ?? { top: 0, left: 0, visibility: 'hidden' }}
      onKeyDown={onKeyDown}
    >
      {items.map((item) => {
        const reasonId = item.disabled && item.title ? `${id}-${item.key}-reason` : undefined;
        return (
          <Fragment key={item.key}>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={`action-dropdown__item${
                item.key === 'delete' ? ' action-dropdown__item--danger' : ''
              }`}
              onClick={() => onChoose(item)}
              // aria-disabled, not disabled: it stays focusable, so a screen
              // reader user arrowing through hears it and why it is off.
              aria-disabled={item.disabled ? 'true' : undefined}
              aria-describedby={reasonId}
              title={item.title}
            >
              <item.icon size={16} aria-hidden="true" />
              {item.label}
            </button>
            {/* `hidden`, not .sr-only: still read through aria-describedby, but
                not a stray line of text in the menu for the virtual cursor. */}
            {reasonId ? (
              <span id={reasonId} hidden>
                {item.title}
              </span>
            ) : null}
          </Fragment>
        );
      })}
    </div>
  );
}

/**
 * The phone row (#1278): every action as its own icon button, in the 2x2 and
 * wrapping layouts styles.css gives it under 720px. A phone row has the width
 * for them, and a menu would be one more tap for each.
 */
export function CatalogueRowIconActions({
  row,
  onStartEdit,
  onOpenFullEdit,
  onDuplicate,
  onOpenSerials,
  onConfigureBom,
  onDelete,
}: RowActionsProps) {
  return (
    <div className="catalogue-row__actions">
      <button
        type="button"
        className="button button--ghost button--icon"
        onClick={() => onStartEdit(row)}
        title={`Quick edit ${row.name}`}
        aria-label={`Quick edit ${row.name}`}
      >
        <Pencil size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="button button--ghost button--icon"
        onClick={() => onOpenFullEdit(row)}
        title={`All settings for ${row.name}`}
        aria-label={`All settings for ${row.name}`}
      >
        <SlidersHorizontal size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="button button--ghost button--icon"
        onClick={() => onDuplicate(row)}
        title={`Duplicate ${row.name}`}
        aria-label={`Duplicate ${row.name}`}
      >
        <Copy size={16} aria-hidden="true" />
      </button>
      {row.track_serials ? (
        <button
          type="button"
          className="button button--ghost button--icon"
          onClick={() => onOpenSerials(row)}
          title={`Serial numbers for ${row.name}`}
          aria-label={`Serial numbers for ${row.name}`}
        >
          <ScanBarcode size={16} aria-hidden="true" />
        </button>
      ) : null}
      {row.is_producable ? (
        <button
          type="button"
          className="button button--ghost button--icon"
          onClick={() => onConfigureBom(row)}
          title={`Parts for ${row.name}`}
          aria-label={`Parts for ${row.name}`}
        >
          <Factory size={16} aria-hidden="true" />
        </button>
      ) : null}
      <PublishToMarketplaceButton
        productId={row.id}
        productName={row.name}
        quantity={row.current_stock}
        variant="icon"
      />
      <button
        type="button"
        className="button button--danger button--icon"
        onClick={() => onDelete(row)}
        title={`Delete ${row.name}`}
        aria-label={`Delete ${row.name}`}
      >
        <Trash2 size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
