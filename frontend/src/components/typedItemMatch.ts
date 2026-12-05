/**
 * What a name typed into an item box (and not picked from the list) comes to
 * against the saved items (#1297). Pure, so the rules can be tested without a
 * DOM, and shared by the box (pick on blur) and the invoice page (the line's
 * hint and the check on Create invoice).
 *
 * - `exact`: one saved item's name or SKU is the typed text (trimmed, any
 *   case), or the text is the box's own label for it, `Name (SKU)`.
 * - `several`: two or more items match exactly, or none does exactly and the
 *   text is part of one or more (name or SKU), as the list filters them. A
 *   part of just one item ("Toor" for "Toor Dal 1kg") most likely means it, so
 *   it is not offered as a new name (Naina, #1298); count is then 1.
 * - `none`: nothing to pick, so the name isn't saved yet.
 */
export type MatchableProduct = { id: number; name: string; sku: string };

export type TypedItemMatch<P extends MatchableProduct = MatchableProduct> =
  | { kind: 'empty' }
  | { kind: 'exact'; product: P }
  | { kind: 'several'; count: number }
  | { kind: 'none' };

function unique<P extends MatchableProduct>(products: readonly P[]): P[] {
  return [...new Map(products.map((product) => [product.id, product])).values()];
}

/** The products the list shows for this text: name or SKU contains it, any case. */
export function productsContaining<P extends MatchableProduct>(text: string, products: readonly P[]): P[] {
  const typed = text.trim().toLowerCase();
  if (!typed) return [];
  return unique(products.filter((product) => `${product.name} ${product.sku}`.toLowerCase().includes(typed)));
}

export function matchTypedItem<P extends MatchableProduct>(text: string, products: readonly P[]): TypedItemMatch<P> {
  const typed = text.trim().toLowerCase();
  if (!typed) return { kind: 'empty' };
  const exact = unique(products.filter((product) => product.name.trim().toLowerCase() === typed
    || product.sku.trim().toLowerCase() === typed
    || `${product.name} (${product.sku})`.toLowerCase() === typed));
  if (exact.length === 1) return { kind: 'exact', product: exact[0] };
  if (exact.length > 1) return { kind: 'several', count: exact.length };
  const containing = productsContaining(typed, products);
  return containing.length >= 1 ? { kind: 'several', count: containing.length } : { kind: 'none' };
}

/** Names over 40 characters are cut to 40 and "…" in the line's text and button (the sheet gets the full name). */
export function shortItemName(name: string): string {
  const trimmed = name.trim();
  return trimmed.length > 40 ? `${trimmed.slice(0, 40)}…` : trimmed;
}

function normalised(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Whether the text in the box of a picked item is no longer that item (#1374):
 * it is neither the item's name nor the box's own label `Name (SKU)`, case and
 * extra spaces ignored. Empty text counts as typed over.
 */
export function isTypedOver(text: string, product: { name: string; sku: string }): boolean {
  const typed = normalised(text);
  return typed !== normalised(product.name) && typed !== normalised(`${product.name} (${product.sku})`);
}

/**
 * The item a box's `value` names: from the page's products, else the one this
 * box picked itself. The page loads at most 500 products and the list also
 * shows the server's search, so a picked item can be missing from `products`
 * (#1374). Undefined when neither has it (a saved line's item past the page).
 */
export function knownPick<P extends MatchableProduct>(products: readonly P[], value: string, picked: P | null): P | undefined {
  if (!value) return undefined;
  return products.find((product) => String(product.id) === value) ?? (picked && String(picked.id) === value ? picked : undefined);
}

/**
 * Whether this text in a box holding a pick drops the pick (#1374): the text is
 * no longer the item's name, or the item isn't known at all (a saved line's
 * item past the page, whose box starts empty), so any key is a new name.
 */
export function typingDropsPick(value: string, text: string, known: { name: string; sku: string } | undefined): boolean {
  if (!value) return false;
  return !known || isTypedOver(text, known);
}
