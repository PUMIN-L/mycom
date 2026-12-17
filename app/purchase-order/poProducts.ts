// Items from the product catalog on a purchase order (step P.5) — the pure rules, so a page.tsx can export only its page and these can be tested alone
// (lib/poProducts.test.ts).
//
// A PO line takes the product's NAME and nothing else: a catalog price is a SELLING price, and a PO's price is what we pay the supplier — so the price is
// the one thing the admin must type (the page puts the cursor there).

import { stripHtml } from "../lib/stripHtml";
import { thCompare } from "../lib/thCompare";
import type { Supplier } from "../lib/types";
import type { PoItem } from "./poTypes";

/** A row of GET /api/products, as far as the picker reads it. Every key is optional: it is client-side JSON. */
export interface PoProduct {
  id: string;
  title_th?: string | null;
  title_en?: string | null;
  image?: string | null;
}

/** The sub-line of a picker row whose product is linked to the PO's supplier. */
export const LINKED_PRODUCT_SUBLABEL = "สินค้าของผู้จำหน่ายรายนี้";

/** A row of the picker — a SearchableDropdown option. */
export interface PoProductOption {
  value: string;
  label: string;
  subLabel?: string;
  imageUrl?: string;
}

/** A catalog product's name as a PO line shows it — the quotation's rule (`productLabel` in quotation/page.tsx, which a page cannot export): the Thai
 *  title, else the English one, the HTML taken off, the 🐧 marker (the catalog's, not the supplier's business) removed. An empty text when there is no
 *  title at all. */
export function poProductLabel(p: PoProduct): string {
  return stripHtml(p.title_th || p.title_en || "").replace(/🐧/g, "").trim();
}

/** The ids of the products a supplier is linked to (`Supplier.linkedProducts`), in the order given. Never throws on odd JSON: a row with no usable id is
 *  skipped, and no supplier — or no list — has none. */
export function linkedProductIds(supplier: Pick<Supplier, "linkedProducts"> | null | undefined): string[] {
  const list = supplier?.linkedProducts;
  if (!Array.isArray(list)) return [];
  const ids: string[] = [];
  for (const row of list) {
    const id = row && typeof row === "object" ? (row as { id?: unknown }).id : undefined;
    if (typeof id === "string" && id !== "") ids.push(id);
  }
  return ids;
}

/**
 * The picker's rows. The products linked to the PO's supplier come FIRST, each with the sub-line `LINKED_PRODUCT_SUBLABEL`; then all the others. Each
 * group is ก→ฮ by its label (`thCompare`), each product is listed once (the first of a repeated id), and an id the catalog does not have is ignored.
 * Never throws on odd JSON: a row that is not a product (no text id) is left out.
 */
export function poProductOptions(products: readonly PoProduct[], linkedIds: Iterable<string>): PoProductOption[] {
  if (!Array.isArray(products)) return [];
  const linked = new Set(linkedIds);
  const seen = new Set<string>();
  const first: PoProductOption[] = [];
  const rest: PoProductOption[] = [];
  for (const p of products) {
    if (!p || typeof p !== "object" || typeof p.id !== "string" || p.id === "" || seen.has(p.id)) continue;
    seen.add(p.id);
    const isLinked = linked.has(p.id);
    const row: PoProductOption = {
      value: p.id,
      label: poProductLabel(p),
      ...(isLinked ? { subLabel: LINKED_PRODUCT_SUBLABEL } : {}),
      imageUrl: p.image || undefined,
    };
    (isLinked ? first : rest).push(row);
  }
  const byLabel = (a: PoProductOption, b: PoProductOption) => thCompare(a.label, b.label);
  return [...first.sort(byLabel), ...rest.sort(byLabel)];
}

/** Nothing, or only spaces (a saved line of an older shape may lack the field, or hold a value that is not text). */
const isBlank = (v: unknown) => typeof v !== "string" || v.trim() === "";

/**
 * Is the line still exactly as the new-line button made it — a blank name and description (spaces only is blank), quantity 1, price 0, no discount? A
 * product picked from the catalog FILLS such a line instead of leaving an empty row above the new one; a line typed on in any way is never overwritten.
 * (The unit is not looked at: the pick fills the name alone, so a unit the admin set stays.)
 */
export function isUntouchedPoItem(item: PoItem): boolean {
  return isBlank(item.name) && isBlank(item.description) && item.qty === 1 && item.unitPrice === 0 && !item.discount;
}
