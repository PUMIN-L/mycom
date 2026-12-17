// A purchase order's unsaved work (step P.5) — the pure parts, so a page.tsx can export only its page and these can be tested alone
// (lib/poDraft.test.ts).
//
// The page keeps the PO being edited in the browser as a DRAFT (quotation/quoteDraft.ts does the storing, with an optional `bucket`: the PO's drafts
// live under `PO_DRAFTS_STORAGE_KEY`, so they never meet the quotation's), and asks before the page is left with work in it (useLeaveGuard). Both need the
// same answers — which document is this, and has the admin changed it — and they are here.

import type { PoState } from "./poTypes";

/** The storage key the purchase order's drafts live under — the quotation's is `DRAFTS_STORAGE_KEY` (quoteDraft.ts). Cleared on logout (AuthContext). */
export const PO_DRAFTS_STORAGE_KEY = "purchase-order-drafts-v1";

/** WHICH document a draft belongs to: a new PO, or the replacement of a saved PO (ออกใบใหม่แทนใบนี้). A PO that is only looked at has no draft. */
export type PoDraftContext = { kind: "new" } | { kind: "supersede"; id: string };

/**
 * The key of a document's draft inside the bucket: "new" or "supersede:<id of the PO being replaced>", with the signed-in user in front when there is one —
 * drafts carry supplier names and prices, and on a shared computer one admin's draft must never be offered to (or overwritten by) the next one.
 */
export function poDraftKey(ctx: PoDraftContext, owner = ""): string {
  const doc = ctx.kind === "supersede" ? `supersede:${ctx.id}` : "new";
  return owner ? `${owner}/${doc}` : doc;
}

/**
 * The PO as "unsaved" compares it: everything but its `id` (a key for the stored record — a new PO gets a fresh one — not something the admin edits).
 * One function for every comparison, so two can never be built differently. `id: undefined` drops the key from the JSON and keeps the others in order.
 */
export function poFingerprint(po: PoState): string {
  return JSON.stringify({ ...po, id: undefined });
}

/** What the leave guard fingerprints (`useLeaveGuard(data)` stringifies it). */
export type PoGuardData = (Omit<PoState, "id"> & { id?: undefined }) | "read-only";

/**
 * The leave guard's data: the PO without its id while it is being EDITED, and one fixed mark while it is only LOOKED AT — a saved PO has no form, so no
 * edit is possible and it must never ask, whatever it says.
 */
export function poGuardData(po: PoState, readOnly: boolean): PoGuardData {
  return readOnly ? "read-only" : { ...po, id: undefined };
}

const TEXT_KEYS = [
  "docNo", "docDate", "deliveryDate", "issuedBy", "companyTaxId", "supplierCompany", "supplierContact", "supplierPhone", "supplierAddress",
  "supplierTaxId", "paymentTerms", "deliveryTerms", "note",
] as const;

/**
 * A stored draft this page can open: a PO-shaped object — the text boxes are text, the lines are objects with a text id, a name, a quantity and a price.
 * Anything else (hand-edited, from another version of the page) would crash the form on กู้คืน, so it is never offered. A key a draft lacks is fine
 * (a PO is one JSON blob; the page fills the rest from an empty PO).
 */
export function isUsablePoDraftState(s: unknown): s is PoState {
  if (!s || typeof s !== "object" || Array.isArray(s)) return false;
  const st = s as Record<string, unknown>;
  if (!Array.isArray(st.items)) return false;
  for (const it of st.items) {
    if (!it || typeof it !== "object") return false;
    const line = it as Record<string, unknown>;
    if (typeof line.id !== "string") return false;
    if (line.name !== undefined && typeof line.name !== "string") return false;
    if (line.qty !== undefined && typeof line.qty !== "number") return false;
    if (line.unitPrice !== undefined && typeof line.unitPrice !== "number") return false;
  }
  for (const k of TEXT_KEYS) if (st[k] !== undefined && typeof st[k] !== "string") return false;
  if (st.discount !== undefined && typeof st.discount !== "number") return false;
  if (st.discountType !== undefined && st.discountType !== "amount" && st.discountType !== "percent") return false;
  if (st.vatEnabled !== undefined && typeof st.vatEnabled !== "boolean") return false;
  return true;
}

/** When a draft was last kept, as the offer says it ("17 ธ.ค. 2569 10:32"); a dash for a time that cannot be read. */
export function poDraftTimeLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("th-TH", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
