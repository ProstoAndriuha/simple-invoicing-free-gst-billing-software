import { Copy, Factory, ScanBarcode, SlidersHorizontal, Store, Trash2 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { PublishToMarketplace } from '../../components/usePublishToMarketplace';
import type { CatalogueRow } from './types';

/*
 * The parts of the row actions menu that need no DOM, kept apart so the tests
 * (which run in Node) can check them directly.
 */

export type RowMenuItemKey = 'settings' | 'duplicate' | 'serials' | 'bom' | 'publish' | 'delete';

/**
 * What the "More actions" menu holds, in order. Delete is always last, away
 * from the everyday items, so a slip of the arrow key does not land on it.
 */
export function rowMenuItemKeys(
  row: Pick<CatalogueRow, 'track_serials' | 'is_producable'>,
  canPublish: boolean,
): RowMenuItemKey[] {
  const keys: RowMenuItemKey[] = ['settings', 'duplicate'];
  if (row.track_serials) keys.push('serials');
  if (row.is_producable) keys.push('bom');
  if (canPublish) keys.push('publish');
  keys.push('delete');
  return keys;
}

export type RowActionHandlers = {
  onStartEdit: (row: CatalogueRow) => void;
  onOpenFullEdit: (row: CatalogueRow) => void;
  onDuplicate: (row: CatalogueRow) => void;
  onOpenSerials: (row: CatalogueRow) => void;
  onConfigureBom: (row: CatalogueRow) => void;
  onDelete: (row: CatalogueRow) => void;
};

export type MenuItem = {
  key: RowMenuItemKey;
  label: string;
  icon: LucideIcon;
  run: () => void;
  disabled?: boolean;
  title?: string;
};

/**
 * The menu's items for one row, in order, each running the same handler its
 * icon button used to. Hook-free, so a test can list them and run them.
 */
export function rowMenuItems(
  row: CatalogueRow,
  { onOpenFullEdit, onDuplicate, onOpenSerials, onConfigureBom, onDelete }: RowActionHandlers,
  publish: Pick<PublishToMarketplace, 'available' | 'disabled' | 'label' | 'openForm'>,
): MenuItem[] {
  const all: Record<RowMenuItemKey, MenuItem> = {
    settings: {
      key: 'settings',
      label: 'All settings',
      icon: SlidersHorizontal,
      run: () => onOpenFullEdit(row),
    },
    duplicate: {
      key: 'duplicate',
      label: 'Duplicate',
      icon: Copy,
      run: () => onDuplicate(row),
    },
    serials: {
      key: 'serials',
      label: 'Serial numbers',
      icon: ScanBarcode,
      run: () => onOpenSerials(row),
    },
    bom: {
      key: 'bom',
      label: 'Parts',
      icon: Factory,
      run: () => onConfigureBom(row),
    },
    publish: {
      key: 'publish',
      label: 'Publish to marketplace',
      icon: Store,
      run: publish.openForm,
      disabled: publish.disabled,
      // Says why it is greyed out: already listed, or listed and withdrawn.
      title: publish.label,
    },
    delete: {
      key: 'delete',
      label: 'Delete',
      icon: Trash2,
      run: () => onDelete(row),
    },
  };
  return rowMenuItemKeys(row, publish.available).map((key) => all[key]);
}

/**
 * Choosing an item: the menu closes first (focus back on ⋯), then the action
 * runs, so a dialog it opens takes focus from there. A disabled item does
 * nothing and the menu stays open, as a native menu does.
 */
export function chooseMenuItem(item: Pick<MenuItem, 'disabled' | 'run'>, close: () => void): boolean {
  if (item.disabled) return false;
  close();
  item.run();
  return true;
}

/**
 * The item a key moves focus to, or null for a key the menu does not handle.
 * Up and Down wrap round, as they do in a native menu.
 */
export function nextMenuIndex(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowDown':
      return current < 0 ? 0 : (current + 1) % count;
    case 'ArrowUp':
      return current < 0 ? count - 1 : (current - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

type Box = { top: number; bottom: number; left: number; right: number };
type Size = { width: number; height: number };

/** Space between the button and the menu. */
const GAP = 6;
/** The menu never touches the window edge. */
const MARGIN = 8;

/**
 * Where to put the menu, in viewport pixels for `position: fixed`.
 *
 * Below the button, its right edge on the button's right edge. Above instead
 * when there is not room below but there is above (the last rows of a long
 * list). Then pulled back inside the window either way.
 */
export function placeMenu(anchor: Box, menu: Size, viewport: Size): { top: number; left: number } {
  const below = anchor.bottom + GAP;
  const above = anchor.top - GAP - menu.height;
  const fitsBelow = below + menu.height <= viewport.height - MARGIN;
  const fitsAbove = above >= MARGIN;
  const top = !fitsBelow && fitsAbove ? above : below;
  const left = anchor.right - menu.width;
  return {
    top: clamp(top, MARGIN, viewport.height - MARGIN - menu.height),
    left: clamp(left, MARGIN, viewport.width - MARGIN - menu.width),
  };
}

/**
 * Whether the "⋯" button has moved since the menu was placed beside it.
 *
 * A scroll event can arrive for a scroll that happened before the menu was
 * measured: scroll events are sent on the next frame, so a scroll-into-view
 * just before the click (a screen reader, keyboard focus, browser automation)
 * reaches the listener after the menu opened. And sideways scrolling of the
 * table leaves the pinned Actions column where it is. In both cases the menu
 * still sits by its button and must stay open. Half a pixel of slack, for zoom.
 */
export function anchorMoved(placedAt: Box, now: Box): boolean {
  return (
    Math.abs(now.top - placedAt.top) > 0.5 ||
    Math.abs(now.left - placedAt.left) > 0.5 ||
    Math.abs(now.bottom - placedAt.bottom) > 0.5 ||
    Math.abs(now.right - placedAt.right) > 0.5
  );
}

/** Like Math.min(Math.max()), but the low bound wins when the range is empty. */
function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(value, high));
}

/**
 * Which pinned column should show its edge: the left one once the table has
 * scrolled away from the start, the right one while there is more to the right.
 * A pixel of slack, because zoom gives scrollLeft fractions.
 */
export function scrollEdges({
  scrollLeft,
  scrollWidth,
  clientWidth,
}: {
  scrollLeft: number;
  scrollWidth: number;
  clientWidth: number;
}): { left: boolean; right: boolean } {
  return {
    left: scrollLeft > 1,
    right: scrollLeft + clientWidth < scrollWidth - 1,
  };
}
