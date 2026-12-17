import { isValidDateString } from "../lib/dateFormat";
import { BULK_DELETE_MAX_ITEMS, savedOnBangkokDate, selectAllPlan, type SelectAllPlan } from "../lib/savedDocFilter";

// The pure rules behind /purchase-order/saved (the list of saved purchase orders), in the shape of lib/savedDocFilter.ts — the quotation's list — so the
// two lists answer the same questions the same way: which status a PO is in, what a search and a date range leave on screen, the counts the status filter
// prints, and what one press of ลบที่เลือก can reach. No React and no fetch, so each rule is unit-tested on its own (__tests__/lib/poSavedFilter.test.ts).
//
// What differs from the quotation's list: a PO has a status (it can be cancelled, or replaced by a new one), and its date range is read on the date PRINTED
// on the paper (`docDate`), not on the day it was saved — the dates the admin looks at are the ones a supplier has been sent.

/** What these rules need of a row. The page's own row (`SavedPo`) has every key; a row handed in from anywhere else may lack some, and none of this throws. */
export interface SavedPoRow {
  id: string;
  docNo?: string | null;
  /** The PO's own date, yyyy-mm-dd — may be "" (a PO saved without one). */
  docDate?: string | null;
  /** When it was saved (an ISO instant). */
  createdAt?: string | null;
  supplier?: string | null;
  cancelledAt?: string | null;
  supersededById?: string | null;
}

/** One row as `GET /api/purchase-orders` answers it, once `toSavedPos` has made sure every key is there. */
export interface SavedPo {
  id: string;
  docNo: string;
  docDate: string;
  createdAt: string;
  supplier: string;
  total: number;
  cancelledAt: string | null;
  supersededById: string | null;
}

export type PoStatus = "active" | "cancelled" | "superseded";
/** What the status filter holds: one status, or every one. */
export type PoStatusFilter = "all" | PoStatus;

/** The words of the status chip, and of the status filter. */
export const PO_STATUS_LABEL: Record<PoStatus, string> = {
  active: "ใช้งานอยู่",
  cancelled: "ยกเลิกแล้ว",
  superseded: "ออกใบใหม่แทนแล้ว",
};

/** The statuses in the order the filter lists them. */
const STATUS_ORDER: readonly PoStatus[] = ["active", "cancelled", "superseded"];

/** A text, or "" for anything else — a row of odd JSON must not break a search. */
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** The status a PO is in. A cancelled PO is cancelled even if a new PO also replaced it (as the old list drew it); a PO with neither mark is in use. */
export function poStatusOf(row: Pick<SavedPoRow, "cancelledAt" | "supersededById">): PoStatus {
  if (row.cancelledAt) return "cancelled";
  if (row.supersededById) return "superseded";
  return "active";
}

/**
 * The calendar day a PO is filed under: the date on its paper when that is a real yyyy-mm-dd, else the BANGKOK day it was saved (`savedOnBangkokDate` — the
 * quotation list's rule: a PO saved at 06:00 on the 27th is stored as the 26th in UTC), else "" — a PO whose day cannot be told at all.
 */
export function poRowDate(row: Pick<SavedPoRow, "docDate" | "createdAt">): string {
  const own = text(row.docDate).trim();
  if (isValidDateString(own)) return own;
  return savedOnBangkokDate(text(row.createdAt)) ?? "";
}

/** A bound is used only when it is a real yyyy-mm-dd; anything else is "no bound". */
function bound(value: string | null | undefined): string | null {
  return value && isValidDateString(value) ? value : null;
}

export interface SavedPoFilterInput {
  /** Free text over the number and the supplier. */
  search?: string | null;
  /** yyyy-mm-dd, inclusive. Blank or invalid = no bound. */
  from?: string | null;
  to?: string | null;
  /** "all" (or none) keeps every status. */
  status?: PoStatusFilter | null;
}

/**
 * Search, date range and status, in that order; the row order is kept.
 *  - search: the number or the supplier, any case, the blanks around it ignored;
 *  - from / to: both ends INCLUSIVE and either may be left off, against `poRowDate`. A PO whose day cannot be told is in while no range is set — it is a real
 *    document and the list is its only door — and out as soon as one is, because "delete what is in this range" must never sweep up one that could not be
 *    shown to be in it;
 *  - status: "all", or exactly one.
 */
export function filterSavedPos<T extends SavedPoRow>(rows: readonly T[], { search, from, to, status }: SavedPoFilterInput = {}): T[] {
  const needle = (search ?? "").trim().toLowerCase();
  const start = bound(from);
  const end = bound(to);
  return rows.filter((row) => {
    if (needle && !text(row.docNo).toLowerCase().includes(needle) && !text(row.supplier).toLowerCase().includes(needle)) return false;
    if (start !== null || end !== null) {
      const day = poRowDate(row);
      if (day === "") return false;
      if (start !== null && day < start) return false;
      if (end !== null && day > end) return false;
    }
    if (status && status !== "all" && poStatusOf(row) !== status) return false;
    return true;
  });
}

export interface PoStatusCounts {
  all: number;
  active: number;
  cancelled: number;
  superseded: number;
}

/** How many of `rows` are in each status — the numbers the status filter prints. */
export function statusCounts(rows: readonly Pick<SavedPoRow, "cancelledAt" | "supersededById">[]): PoStatusCounts {
  const counts: PoStatusCounts = { all: rows.length, active: 0, cancelled: 0, superseded: 0 };
  for (const row of rows) counts[poStatusOf(row)] += 1;
  return counts;
}

/** The rows of the status filter: ทั้งหมด first, then each status, every one with its count — "ใช้งานอยู่ (12)". */
export function poStatusOptions(counts: PoStatusCounts): { value: PoStatusFilter; label: string }[] {
  return [
    { value: "all", label: `ทั้งหมด (${counts.all})` },
    ...STATUS_ORDER.map((status) => ({ value: status, label: `${PO_STATUS_LABEL[status]} (${counts[status]})` })),
  ];
}

/** `rows` grouped by status and counted, e.g. "ใช้งานอยู่ 2 ใบ · ยกเลิกแล้ว 1 ใบ" — so the bulk delete's question names what it is about to delete (a PO still in use
 *  is the one to notice). Only the statuses that are present. */
export function summarisePoStatuses(rows: readonly Pick<SavedPoRow, "cancelledAt" | "supersededById">[]): string {
  const counts = statusCounts(rows);
  return STATUS_ORDER.filter((status) => counts[status] > 0)
    .map((status) => `${PO_STATUS_LABEL[status]} ${counts[status]} ใบ`)
    .join(" · ");
}

/**
 * The answer of `GET /api/purchase-orders` as the page's rows, in the order the server gave them (newest saved first), or null when it is not a list at all —
 * which is a failed load, never an empty one. An entry with no id is left out (it could be neither opened nor deleted) and so is anything that is not an
 * object; every other key is made safe: a text that is not text reads as "", a total that is not a number as 0, a mark that is not a text as none.
 */
export function toSavedPos(list: unknown): SavedPo[] | null {
  if (!Array.isArray(list)) return null;
  const rows: SavedPo[] = [];
  for (const entry of list) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) continue;
    const raw = entry as Record<string, unknown>;
    const id = text(raw.id);
    if (id === "") continue;
    const total = typeof raw.total === "number" ? raw.total : typeof raw.total === "string" ? Number(raw.total.trim()) : 0;
    rows.push({
      id,
      docNo: text(raw.docNo),
      docDate: text(raw.docDate),
      createdAt: text(raw.createdAt),
      supplier: text(raw.supplier),
      total: Number.isFinite(total) ? total : 0,
      cancelledAt: text(raw.cancelledAt) || null,
      supersededById: text(raw.supersededById) || null,
    });
  }
  return rows;
}

const THAI_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

/** "2026-12-17" → "17 ธ.ค. 2569": the short Thai date in the Buddhist year the old list printed. Nothing → "-"; a value that is not a date is left as it is. */
export function poThaiDate(value: string | null | undefined): string {
  if (!value) return "-";
  if (!isValidDateString(value)) return value;
  const [y, m, d] = value.split("-").map(Number);
  return `${d} ${THAI_MONTHS[m - 1]} ${y + 543}`;
}

/** What "เลือกทั้งหมด" will do over the rows on screen — `selectAllPlan`, the quotation list's rule and its cap (`BULK_DELETE_MAX_ITEMS`). */
export function poSelectAllPlan(rows: readonly SavedPoRow[]): SelectAllPlan {
  return selectAllPlan(
    rows.map((row) => ({ id: row.id, docType: "purchase-order", docNo: text(row.docNo), createdAt: text(row.createdAt), customer: text(row.supplier) })),
    BULK_DELETE_MAX_ITEMS
  );
}

/** The ticked rows that are STILL on screen, in screen order: the selection outlives a filter change, so a bulk delete acts on this, never on the raw ticks. */
export function visiblePoSelection<T extends SavedPoRow>(rows: readonly T[], selected: ReadonlySet<string>): T[] {
  return rows.filter((row) => selected.has(row.id));
}
