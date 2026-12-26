import { readFileSync } from 'node:fs';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test, vi } from 'vitest';
import CatalogueTable from './CatalogueTable';
import CatalogueRowActions, { CatalogueRowIconActions, RowActionsMenu } from './CatalogueRowActions';
import PublishToMarketplaceButton from '../../components/PublishToMarketplaceButton';
import { marketplaceQueryKeys } from '../../features/marketplace/queryKeys';
import {
  anchorMoved,
  chooseMenuItem,
  nextMenuIndex,
  placeMenu,
  rowMenuItemKeys,
  rowMenuItems,
  scrollEdges,
} from './rowActionsMenu';
import type { CatalogueRow } from './types';

/* No DOM here (#1283): the cell is read as markup, and the menu's keyboard and
   placement rules are pure functions tested directly. */

function row(overrides: Partial<CatalogueRow> = {}): CatalogueRow {
  return {
    id: 7,
    sku: 'COTTON-DUPATTA',
    name: 'Cotton Dupatta',
    description: null,
    hsn_sac: '',
    purchase_price: 0,
    selling_price: 0,
    current_stock: 3,
    reorder_level: 0,
    status: 'active',
    unit: 'Pieces',
    gst_rate: 5,
    track_serials: false,
    maintain_inventory: true,
    allow_decimal: false,
    is_producable: false,
    production_cost: null,
    date_added: '2026-04-01',
    last_sold_at: null,
    ...overrides,
  } as CatalogueRow;
}

function handlers() {
  return {
    onStartEdit: vi.fn(),
    onOpenFullEdit: vi.fn(),
    onDuplicate: vi.fn(),
    onOpenSerials: vi.fn(),
    onConfigureBom: vi.fn(),
    onDelete: vi.fn(),
  };
}

const noPublish = { available: false, disabled: false, label: '', openForm: vi.fn() };

/** A client whose cache already says the marketplace is connected. */
function connectedClient(listings: unknown[] = []) {
  const client = new QueryClient();
  client.setQueryData(marketplaceQueryKeys.connection(), { status: 'connected' });
  client.setQueryData(marketplaceQueryKeys.listings(), listings);
  return client;
}

function renderCell(r: CatalogueRow, client = new QueryClient()) {
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <CatalogueRowActions row={r} {...handlers()} />
    </QueryClientProvider>,
  );
}

describe('desktop actions cell', () => {
  test('is Edit and ⋯, nothing else', () => {
    const html = renderCell(row({ track_serials: true, is_producable: true }));
    expect(html).toMatch(
      /<button type="button" class="button button--ghost button--small catalogue-row__edit" title="Quick edit Cotton Dupatta" aria-label="Quick edit Cotton Dupatta"><svg[^>]*>.*?<\/svg>Edit<\/button>/,
    );
    expect(html).toContain('aria-label="More actions for Cotton Dupatta"');
    // Title matches the name, as on the table's other icon buttons.
    expect(html).toContain('title="More actions for Cotton Dupatta"');
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html.match(/<button/g)).toHaveLength(2);
    // Closed, the menu is not in the page at all.
    expect(html).not.toContain('role="menu"');
  });

  test('Edit comes before ⋯ in tab order', () => {
    const html = renderCell(row());
    expect(html.indexOf('Quick edit')).toBeLessThan(html.indexOf('More actions for'));
  });

  test('the table uses it, not the old row of icons', () => {
    const noop = () => {};
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <CatalogueTable
          rows={[row()]}
          loading={false}
          currencyCode="INR"
          sortBy="name"
          sortOrder="asc"
          onSort={noop}
          highlightId={null}
          editingId={null}
          editValues={null}
          savingId={null}
          rowError=""
          onEditChange={noop}
          onStartEdit={noop}
          onCancelEdit={noop}
          onSaveEdit={noop}
          onAdjustStock={noop}
          onOpenSerials={noop}
          onConfigureBom={noop}
          onOpenFullEdit={noop}
          onDuplicate={noop}
          onDelete={noop}
        />
      </QueryClientProvider>,
    );
    expect(html).toContain('aria-label="More actions for Cotton Dupatta"');
    expect(html).not.toContain('aria-label="All settings for Cotton Dupatta"');
    expect(html).not.toContain('aria-label="Delete Cotton Dupatta"');
    expect(html).toContain('<div class="catalogue-table-wrap">');
  });
});

describe('menu items', () => {
  test('All settings, Duplicate, then Delete for a plain product', () => {
    expect(rowMenuItemKeys(row(), false)).toEqual(['settings', 'duplicate', 'delete']);
  });

  test('the conditional ones sit between Duplicate and Delete', () => {
    const items = rowMenuItems(row({ track_serials: true, is_producable: true }), handlers(), {
      ...noPublish,
      available: true,
    });
    expect(items.map((item) => item.label)).toEqual([
      'All settings',
      'Duplicate',
      'Serial numbers',
      'Parts',
      'Publish to marketplace',
      'Delete',
    ]);
  });

  test('Delete is always last', () => {
    for (const track_serials of [false, true]) {
      for (const is_producable of [false, true]) {
        for (const publish of [false, true]) {
          const keys = rowMenuItemKeys({ track_serials, is_producable }, publish);
          expect(keys[keys.length - 1]).toBe('delete');
        }
      }
    }
  });

  test('each item runs the same handler its icon button did', () => {
    const h = handlers();
    const openForm = vi.fn();
    const r = row({ track_serials: true, is_producable: true });
    const items = rowMenuItems(r, h, { ...noPublish, available: true, openForm });
    for (const item of items) item.run();
    expect(h.onOpenFullEdit).toHaveBeenCalledWith(r);
    expect(h.onDuplicate).toHaveBeenCalledWith(r);
    expect(h.onOpenSerials).toHaveBeenCalledWith(r);
    expect(h.onConfigureBom).toHaveBeenCalledWith(r);
    expect(h.onDelete).toHaveBeenCalledWith(r);
    expect(openForm).toHaveBeenCalledOnce();
    // Quick edit is the Edit button's, not the menu's.
    expect(h.onStartEdit).not.toHaveBeenCalled();
  });

  test('Publish is disabled, with the reason as its title, once listed', () => {
    const items = rowMenuItems(row(), handlers(), {
      ...noPublish,
      available: true,
      disabled: true,
      label: 'Cotton Dupatta is already listed on the marketplace',
    });
    const publish = items.find((item) => item.key === 'publish');
    expect(publish?.disabled).toBe(true);
    expect(publish?.title).toBe('Cotton Dupatta is already listed on the marketplace');
  });

  test('the menu markup: a labelled menu of menuitems, Delete in danger colour', () => {
    const items = rowMenuItems(row({ track_serials: true }), handlers(), noPublish);
    const html = renderToStaticMarkup(
      <RowActionsMenu
        id="m"
        productName="Cotton Dupatta"
        items={items}
        position={{ top: 120, left: 300 }}
        onKeyDown={() => {}}
        onChoose={() => {}}
      />,
    );
    expect(html).toContain('class="action-dropdown__menu catalogue-row-menu" role="menu" aria-label="Actions for Cotton Dupatta"');
    expect(html).toContain('style="top:120px;left:300px"');
    expect(html.match(/role="menuitem" tabindex="-1"/g)).toHaveLength(4);
    expect(html).toMatch(/class="action-dropdown__item action-dropdown__item--danger"[^>]*><svg[^>]*>.*?<\/svg>Delete<\/button><\/div>$/);
    // Each item keeps its icon.
    expect(html.match(/<svg/g)).toHaveLength(4);
  });

  test('choosing an item closes the menu, then runs it', () => {
    const calls: string[] = [];
    const ran = chooseMenuItem(
      { run: () => calls.push('run') },
      () => calls.push('close'),
    );
    expect(ran).toBe(true);
    expect(calls).toEqual(['close', 'run']);
  });

  test('choosing a disabled item does nothing and leaves the menu open', () => {
    const run = vi.fn();
    const close = vi.fn();
    expect(chooseMenuItem({ disabled: true, run }, close)).toBe(false);
    expect(run).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  test('the cell sends menu clicks through chooseMenuItem', () => {
    const src = readFileSync(new URL('./CatalogueRowActions.tsx', import.meta.url), 'utf8');
    expect(src).toContain('onChoose={(item) => chooseMenuItem(item, () => close(true))}');
  });

  test('a disabled Publish stays focusable and says why to a screen reader', () => {
    const items = rowMenuItems(row(), handlers(), {
      ...noPublish,
      available: true,
      disabled: true,
      label: 'Cotton Dupatta is already listed on the marketplace',
    });
    const html = renderToStaticMarkup(
      <RowActionsMenu
        id="m"
        productName="Cotton Dupatta"
        items={items}
        position={{ top: 0, left: 0 }}
        onKeyDown={() => {}}
        onChoose={() => {}}
      />,
    );
    expect(html).not.toContain('disabled=""');
    expect(html).toContain(
      'aria-disabled="true" aria-describedby="m-publish-reason" title="Cotton Dupatta is already listed on the marketplace"',
    );
    expect(html).toContain(
      '<span id="m-publish-reason" hidden="">Cotton Dupatta is already listed on the marketplace</span>',
    );
    // The reason is not part of the item's name: it sits outside the button.
    expect(html).toMatch(/Publish to marketplace<\/button><span id="m-publish-reason"/);
    // Every item, the disabled one included, is in the arrow-key list.
    const src = readFileSync(new URL('./CatalogueRowActions.tsx', import.meta.url), 'utf8');
    expect(src).toContain(`querySelectorAll<HTMLButtonElement>('[role="menuitem"]')`);
  });

  test('enabled items carry no aria-disabled or description', () => {
    const items = rowMenuItems(row(), handlers(), { ...noPublish, available: true });
    const html = renderToStaticMarkup(
      <RowActionsMenu
        id="m"
        productName="Cotton Dupatta"
        items={items}
        position={{ top: 0, left: 0 }}
        onKeyDown={() => {}}
        onChoose={() => {}}
      />,
    );
    expect(html).not.toContain('aria-disabled');
    expect(html).not.toContain('aria-describedby');
  });

  test('menu items are built only while the menu is open', () => {
    const src = readFileSync(new URL('./CatalogueRowActions.tsx', import.meta.url), 'utf8');
    expect(src).toContain('const items = open ? rowMenuItems(row, handlers, publish) : [];');
  });

  test('before it is placed, the menu is hidden', () => {
    const html = renderToStaticMarkup(
      <RowActionsMenu
        id="m"
        productName="x"
        items={[]}
        position={null}
        onKeyDown={() => {}}
        onChoose={() => {}}
      />,
    );
    expect(html).toContain('visibility:hidden');
  });
});

describe('keyboard', () => {
  test('ArrowDown and ArrowUp move one item and wrap', () => {
    expect(nextMenuIndex('ArrowDown', 0, 4)).toBe(1);
    expect(nextMenuIndex('ArrowDown', 3, 4)).toBe(0);
    expect(nextMenuIndex('ArrowUp', 1, 4)).toBe(0);
    expect(nextMenuIndex('ArrowUp', 0, 4)).toBe(3);
  });

  test('Home and End go to the ends', () => {
    expect(nextMenuIndex('Home', 2, 4)).toBe(0);
    expect(nextMenuIndex('End', 0, 4)).toBe(3);
  });

  test('with nothing focused, Down picks the first and Up the last', () => {
    expect(nextMenuIndex('ArrowDown', -1, 4)).toBe(0);
    expect(nextMenuIndex('ArrowUp', -1, 4)).toBe(3);
  });

  test('other keys and an empty menu are left alone', () => {
    expect(nextMenuIndex('a', 0, 4)).toBeNull();
    expect(nextMenuIndex('Enter', 0, 4)).toBeNull();
    expect(nextMenuIndex('ArrowDown', 0, 0)).toBeNull();
  });

  test('the cell wires Esc, Tab, Enter/Space/ArrowDown and focus return', () => {
    const src = readFileSync(new URL('./CatalogueRowActions.tsx', import.meta.url), 'utf8');
    expect(src).toContain("event.key === 'Escape'");
    expect(src).toContain("event.key === 'Tab'");
    expect(src).toContain("event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown'");
    expect(src).toContain('triggerRef.current?.focus(');
    expect(src).toContain("document.addEventListener('mousedown'");
    expect(src).toContain('createPortal(');
  });

  test('resize closes the menu only when the width changes', () => {
    const src = readFileSync(new URL('./CatalogueRowActions.tsx', import.meta.url), 'utf8');
    expect(src).toContain('if (window.innerWidth === openWidth.current) return;');
  });
});

describe('placement', () => {
  const viewport = { width: 1440, height: 900 };
  const menu = { width: 220, height: 200 };
  const button = (top: number, right: number) => ({ top, bottom: top + 40, left: right - 40, right });

  test('below the button, right edges lined up', () => {
    expect(placeMenu(button(100, 1300), menu, viewport)).toEqual({ top: 146, left: 1080 });
  });

  test('above when there is no room below', () => {
    expect(placeMenu(button(800, 1300), menu, viewport)).toEqual({ top: 594, left: 1080 });
  });

  test('kept inside the window on the left and bottom', () => {
    expect(placeMenu(button(100, 120), menu, viewport).left).toBe(8);
    // No room either way: below, pulled up to the bottom margin.
    expect(placeMenu(button(150, 1300), menu, { width: 1440, height: 300 })).toEqual({
      top: 92,
      left: 1080,
    });
  });

  test('a button past the right edge still gets a menu on screen', () => {
    expect(placeMenu(button(100, 1600), menu, viewport).left).toBe(1440 - 8 - 220);
  });
});

describe('closing on scroll', () => {
  const at = (top: number, left: number) => ({ top, left, bottom: top + 40, right: left + 40 });

  test('stays open while the button is where the menu was placed', () => {
    // A scroll from before the menu was measured, or the table scrolling
    // sideways under the pinned Actions column.
    expect(anchorMoved(at(300, 1200), at(300, 1200))).toBe(false);
    expect(anchorMoved(at(300, 1200), at(300.4, 1199.7))).toBe(false);
  });

  test('closes once the button has moved', () => {
    expect(anchorMoved(at(300, 1200), at(260, 1200))).toBe(true);
    expect(anchorMoved(at(300, 1200), at(300, 1100))).toBe(true);
  });

  test('the scroll handler checks the button before closing', () => {
    const src = readFileSync(new URL('./CatalogueRowActions.tsx', import.meta.url), 'utf8');
    expect(src).toContain('!anchorMoved(placedAt.current, trigger.getBoundingClientRect())');
    expect(src).toContain('placedAt.current = triggerRef.current.getBoundingClientRect();');
  });
});

describe('pinned column edges', () => {
  test('right edge while there is more to the right, left once scrolled', () => {
    expect(scrollEdges({ scrollLeft: 0, scrollWidth: 1500, clientWidth: 1200 })).toEqual({
      left: false,
      right: true,
    });
    expect(scrollEdges({ scrollLeft: 150, scrollWidth: 1500, clientWidth: 1200 })).toEqual({
      left: true,
      right: true,
    });
    expect(scrollEdges({ scrollLeft: 300, scrollWidth: 1500, clientWidth: 1200 })).toEqual({
      left: true,
      right: false,
    });
  });

  test('a table that fits shows no edges, even with a fractional scroll', () => {
    expect(scrollEdges({ scrollLeft: 0.5, scrollWidth: 1200, clientWidth: 1200 })).toEqual({
      left: false,
      right: false,
    });
  });
});

describe('Publish to marketplace', () => {
  test('connected: the row cell keeps the form outside the menu', () => {
    // The menu is closed here, so nothing of Publish shows; the form and toast
    // mount beside the buttons when opened (see usePublishToMarketplace).
    const html = renderCell(row(), connectedClient());
    expect(html).not.toContain('Publish Cotton Dupatta');
    expect(html.match(/<button/g)).toHaveLength(2);
  });

  test('the form and toast are portalled out of the pinned cell', () => {
    const src = readFileSync(new URL('./CatalogueRowActions.tsx', import.meta.url), 'utf8');
    expect(src).toContain('createPortal(publish.dialogs, document.body)');
    expect(src).toContain("publish.dialogs && typeof document !== 'undefined'");
  });

  test('the icon button still works for its other callers', () => {
    const html = renderToStaticMarkup(
      <QueryClientProvider client={connectedClient()}>
        <PublishToMarketplaceButton productId={7} productName="Cotton Dupatta" variant="icon" />
      </QueryClientProvider>,
    );
    expect(html).toContain('aria-label="Publish Cotton Dupatta to the marketplace"');
    expect(html).toContain('button button--ghost button--icon');
    expect(html).not.toContain('disabled');
  });

  test('already listed: disabled, and says so', () => {
    const html = renderToStaticMarkup(
      <QueryClientProvider client={connectedClient([{ product_id: 7, status: 'active' }])}>
        <PublishToMarketplaceButton productId={7} productName="Cotton Dupatta" />
      </QueryClientProvider>,
    );
    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-label="Cotton Dupatta is already listed on the marketplace"');
  });

  test('not connected: nothing at all', () => {
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <PublishToMarketplaceButton productId={7} productName="Cotton Dupatta" />
      </QueryClientProvider>,
    );
    expect(html).toBe('');
  });
});

describe('phone row, from issue 1278, is unchanged', () => {
  test('every action is still its own icon button', () => {
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <CatalogueRowIconActions row={row({ track_serials: true, is_producable: true })} {...handlers()} />
      </QueryClientProvider>,
    );
    for (const label of [
      'Quick edit Cotton Dupatta',
      'All settings for Cotton Dupatta',
      'Duplicate Cotton Dupatta',
      'Serial numbers for Cotton Dupatta',
      'Parts for Cotton Dupatta',
      'Delete Cotton Dupatta',
    ]) {
      expect(html).toContain(`aria-label="${label}"`);
    }
    expect(html).not.toContain('More actions');
  });

  test('the table switches at the same 720px as the stacked-row CSS', () => {
    const src = readFileSync(new URL('./CatalogueTable.tsx', import.meta.url), 'utf8');
    expect(src).toContain('useMediaQuery(NARROW_QUERY)');
    expect(src).toContain('narrow ? CatalogueRowIconActions : CatalogueRowActions');
  });
});

describe('styles', () => {
  const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8');
  const desktop = css.slice(
    css.indexOf('@media (min-width: 721px) {\n  /* 10px sides'),
  );
  const desktopBlock = desktop.slice(0, desktop.indexOf('\n}\n'));

  test('the Actions column is pinned right, above 720px only', () => {
    expect(desktopBlock).toMatch(
      /\.catalogue-table th:last-child,\s*\.catalogue-table td:last-child \{\s*position: sticky;\s*right: 0;\s*z-index: 2;[^}]*background: rgb\(var\(--rgb-card-strong\)\);/,
    );
    expect(desktopBlock).toMatch(
      /\.catalogue-table thead th:last-child \{\s*z-index: 4;\s*background: var\(--bg-soft\);/,
    );
    // Nowhere else: the phone rows must not pin anything.
    expect(css.match(/right: 0;\s*z-index: 2;/g)).toHaveLength(1);
  });

  test('both pinned columns get an edge from the scroll classes', () => {
    expect(desktopBlock).toMatch(
      /\.catalogue-table-wrap--scroll-right \.catalogue-table td:last-child \{\s*border-left-color: var\(--line\);\s*box-shadow: -10px 0 12px -10px rgb\(var\(--rgb-shadow\) \/ 0\.35\);/,
    );
    expect(desktopBlock).toMatch(
      /\.catalogue-table-wrap--scroll-left \.catalogue-table td:first-child \{\s*border-right-color: var\(--line\);\s*box-shadow: 10px 0 12px -10px rgb\(var\(--rgb-shadow\) \/ 0\.35\);/,
    );
  });

  test('40px buttons, 44px on touch', () => {
    expect(desktopBlock).toMatch(/\.catalogue-row__edit \{\s*min-height: 40px;/);
    expect(desktopBlock).toMatch(/\.catalogue-row__more \{\s*width: 40px;\s*height: 40px;/);
    expect(css).toMatch(
      /@media \(min-width: 721px\) and \(pointer: coarse\) \{\s*\.catalogue-row__edit \{\s*min-height: 44px;\s*\}\s*\.catalogue-row__more \{\s*width: 44px;\s*height: 44px;/,
    );
  });

  test('nowrap sits on the buttons, so the save error under them wraps', () => {
    const pinned = desktopBlock.match(
      /\.catalogue-table th:last-child,\s*\.catalogue-table td:last-child \{[^}]*\}/,
    );
    expect(pinned?.[0]).not.toContain('white-space');
    expect(desktopBlock).toMatch(
      /\.catalogue-row__actions \{\s*flex-wrap: nowrap;\s*white-space: nowrap;/,
    );
    expect(desktopBlock).toMatch(
      /\.catalogue-row__error \{\s*max-width: 220px;\s*margin-left: auto;\s*white-space: normal;/,
    );
  });

  test('focus scrolls clear of the pinned Actions column', () => {
    expect(desktopBlock).toMatch(/\.catalogue-table-wrap \{\s*scroll-padding-right: 176px;/);
  });

  test('the editing tint wins over the hover tint on the pinned cells', () => {
    expect(desktopBlock).toMatch(
      /\.catalogue-row--editing td:last-child,\s*\.catalogue-row--editing:hover td:last-child,\s*\.catalogue-row--editing:hover td:first-child \{\s*background: var\(--bg-pinned-editing\);/,
    );
    // Later in the block than the hover rule, at the same specificity.
    expect(desktopBlock.indexOf('.catalogue-row--editing:hover td:last-child')).toBeGreaterThan(
      desktopBlock.indexOf('.catalogue-row:hover td:last-child'),
    );
  });

  test('menu items are 44px on touch, and aria-disabled looks disabled', () => {
    expect(css).toMatch(
      /@media \(min-width: 721px\) and \(pointer: coarse\) \{[^@]*\.catalogue-row-menu \.action-dropdown__item \{\s*min-height: 44px;/,
    );
    expect(css).toMatch(
      /\.action-dropdown__item:disabled,\s*\.action-dropdown__item\[aria-disabled="true"\] \{\s*opacity: 0\.45;/,
    );
    expect(css).toMatch(
      /\.action-dropdown__item:disabled:hover,\s*\.action-dropdown__item\[aria-disabled="true"\]:hover \{\s*background: transparent;/,
    );
  });

  test('the menu is fixed (portalled) and Delete is in the danger colour', () => {
    expect(css).toMatch(/\.action-dropdown__menu\.catalogue-row-menu \{\s*position: fixed;/);
    expect(css).toMatch(/\.action-dropdown__item--danger \{\s*color: var\(--danger\);/);
  });
});
