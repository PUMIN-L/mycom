import type { SalesRecord } from "../lib/types";
import type { SortState } from "../customers/listHelpers";

// How /dashboard's sales table sorts when a header is clicked (round 2, step 3).
// Pure. The profit and the margin are worked out HERE and nowhere else: the
// table's own cells call these two functions, so a row can never sit in an order
// that its own figures disagree with.

/** The columns that sort. */
export type SalesSortKey = "date" | "total" | "profit" | "margin";
export type SalesSort = SortState<SalesSortKey>;

/** How the list starts: newest sale first — what it has always done (the API sends it that way). */
export const DEFAULT_SALES_SORT: SalesSort = { key: "date", dir: "desc" };

/** กำไร of a row: the total less the cost (money arrives as DECIMAL strings; both are coerced). */
export function saleProfit(r: SalesRecord): number {
  return Number(r.totalAmount) - (Number(r.costAmount) || 0);
}

/**
 * อัตรากำไร of a row, in whole percent. Null when the row shows no number: a
 * sale with a total but no cost typed yet (an invoice's sale starts that way)
 * shows the "ยังไม่กรอกต้นทุน" badge, because "100%" there read as a real margin.
 * A sale with no total shows 0%.
 */
export function saleMarginPercent(r: SalesRecord): number | null {
  const cost = Number(r.costAmount) || 0;
  const total = Number(r.totalAmount) || 0;
  if (cost === 0 && total > 0) return null;
  return total > 0 ? Math.round(((total - cost) / total) * 100) : 0;
}

/** The next sort after a click on `key`'s header: a column starts biggest / newest first, the same column flips. */
export function nextSalesSort(current: SalesSort, key: SalesSortKey): SalesSort {
  if (current.key === key) return { key, dir: current.dir === "desc" ? "asc" : "desc" };
  return { key, dir: "desc" };
}

/** A number as a sort key; one that is not a number is what the row shows for it: 0. */
const finite = (n: number) => (Number.isFinite(n) ? n : 0);

/** The day a row is placed by: "YYYY-MM-DD" (a longer stored value is cut to the day). */
const dayOf = (r: SalesRecord) => String(r.saleDate ?? "").slice(0, 10);

/** What a row is placed by in a money column. A margin the row does not show is the lowest there is. */
function figureOf(r: SalesRecord, key: Exclude<SalesSortKey, "date">): number {
  if (key === "total") return finite(Number(r.totalAmount));
  if (key === "profit") return finite(saleProfit(r));
  return saleMarginPercent(r) ?? Number.NEGATIVE_INFINITY;
}

/** Negative, zero or positive as `a` comes before, with, or after `b` on `key`, smallest first. */
function compareOn(a: SalesRecord, b: SalesRecord, key: SalesSortKey): number {
  if (key === "date") {
    const [da, db] = [dayOf(a), dayOf(b)];
    return da < db ? -1 : da > db ? 1 : 0;
  }
  const [fa, fb] = [figureOf(a, key), figureOf(b, key)];
  return fa < fb ? -1 : fa > fb ? 1 : 0;
}

/**
 * A sorted COPY of `records` (the list the page hands in is left as it is — the
 * Excel export keeps its order). Stable: rows with an equal figure stay in the
 * order they came, whichever way it sorts.
 */
export function sortSalesRecords(records: readonly SalesRecord[], sort: SalesSort): SalesRecord[] {
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...records].sort((a, b) => sign * compareOn(a, b, sort.key));
}
