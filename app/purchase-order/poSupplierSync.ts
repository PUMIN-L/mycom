// What saving a purchase order does to the SUPPLIER LIST (step P.3, the owner, 2026-12-17: "ถ้าเป็นข้อมูลใหม่ให้เซฟข้อมูลใหม่ของรายชื่อผู้ขายไปด้วย
// สามารถเพิ่มผู้ขายได้ในหน้านี้ไม่ต้องไปเพิ่มที่หน้ารายชื่อผู้ขาย"). Pure: the page asks `supplierPlan` what the supplier's boxes mean, shows it under
// them (a note, or a checkbox listing what would change) and carries it out in `handleSave`, after the gates and before the PO is POSTed.
//
// The PO is a SNAPSHOT of the supplier (a supplier edited later never rewrites a PO already issued) — this is the other direction: the PO's boxes
// teach the list. Three outcomes:
//   • `none`   — the supplier's name is blank (the save is held back anyway, `poBlockers`).
//   • `create` — no supplier in the list has that name: the typed details become a NEW supplier.
//   • `linked` — a supplier of the list is meant (picked, or the same name typed): the PO links to it, and `changes` lists what the PO says
//                differently, `patch` being what a PUT would send to bring the list up to date.
//
// WHICH supplier is meant goes by the NAME, never by the id alone: the admin may pick a supplier and then type another company's name over it.
//   1. `po.supplierId` names a supplier of the list AND that supplier's name equals the PO's (`normalizeCompanyName`: case, spacing and "Co., Ltd."
//      punctuation do not count) → that supplier. (Two suppliers can share a name — a head office and a branch — so the id picks between them.)
//   2. Otherwise the first supplier whose name equals the PO's. This covers a stale or deleted id too.
//   3. Otherwise a new supplier. A picked supplier whose name was typed over is therefore never renamed: it is simply not the one meant.
//
// WHAT differs: a field whose value on the PO, trimmed, is NOT EMPTY and differs from the supplier's (a missing key reads as ""). A blank box NEVER
// erases the list's value — a PO may leave a field empty. The tax id is compared by its DIGITS ("0-1055-…" is "01055…"), and one with no digit at
// all ("-" means none, as on /suppliers) is never a change, so it can not overwrite a real number. The company name is not a change: by the rule
// above it is the same name as far as `normalizeCompanyName` sees, and punctuation alone must never rename a supplier — `patch.companyName` is the
// list's own name, there only because the PUT route requires one.
//
// A saved PO is client JSON of any age: a key may be missing or not a text, the list may hold anything. Nothing here may throw — a value that is
// not a text reads as empty, and an entry of the list that is not a supplier is skipped.
import type { Supplier } from "../lib/types";
import { digitsOf, normalizeCompanyName } from "../suppliers/supplierHelpers";

/** The supplier's keys of a PO. Every one is `unknown` on purpose: the page's own `PoState` fits, and so does whatever an old PO holds. */
export interface PoSupplierInput {
  supplierId?: unknown;
  supplierCompany?: unknown;
  supplierContact?: unknown;
  supplierPhone?: unknown;
  supplierEmail?: unknown;
  supplierAddress?: unknown;
  supplierTaxId?: unknown;
}

/** A supplier's details, as `POST /api/suppliers` takes them (the six the PO has a box for). */
export interface SupplierData {
  companyName: string;
  contactName: string;
  phone: string;
  email: string;
  address: string;
  taxId: string;
}

/** A field that can differ on a supplier that is already in the list (never the name, see above). */
export type SupplierChangeField = Exclude<keyof SupplierData, "companyName">;

/** One thing the PO says differently from the list: `from` is what the supplier has ("" when it has nothing), `to` what the PO says (trimmed). */
export interface SupplierChange {
  field: SupplierChangeField;
  /** The Thai name of the box, as the form shows it. */
  label: string;
  from: string;
  to: string;
}

export type SupplierPlan =
  | { kind: "none" }
  | { kind: "create"; data: SupplierData }
  | {
      kind: "linked";
      supplierId: string;
      /** In the order of the form's boxes: ผู้ติดต่อ, เบอร์โทร, อีเมล, ที่อยู่, เลขผู้เสียภาษี. May be empty. */
      changes: SupplierChange[];
      /** What `PUT /api/suppliers/<id>` is sent: the changed fields, and `companyName` (the list's own, trimmed — the route refuses a PUT without one). */
      patch: { companyName: string } & Partial<Record<SupplierChangeField, string>>;
    };

/** The PO's boxes and the supplier's fields they pair with, in the order of the form — with the Thai label of each. */
const PAIRS: readonly { po: keyof PoSupplierInput; field: keyof SupplierData; label: string }[] = [
  { po: "supplierCompany", field: "companyName", label: "ชื่อบริษัท" },
  { po: "supplierContact", field: "contactName", label: "ผู้ติดต่อ" },
  { po: "supplierPhone", field: "phone", label: "เบอร์โทร" },
  { po: "supplierEmail", field: "email", label: "อีเมล" },
  { po: "supplierAddress", field: "address", label: "ที่อยู่" },
  { po: "supplierTaxId", field: "taxId", label: "เลขผู้เสียภาษี" },
];

/** A text, trimmed; anything that is not a text reads as empty. */
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** What two company names are compared by. A name of nothing but punctuation normalizes to "", which would equal every other such name — so it falls
 *  back to the plain lower-cased text and only an identical one matches. */
const nameKey = (name: string): string => normalizeCompanyName(name) || name.toLowerCase();

/** The entries of the list that can be linked to — an object with a non-empty text id. */
function usable(suppliers: unknown): Supplier[] {
  if (!Array.isArray(suppliers)) return [];
  return suppliers.filter(
    (s): s is Supplier => s !== null && typeof s === "object" && typeof (s as Supplier).id === "string" && (s as Supplier).id !== ""
  );
}

/** What saving this PO means for the supplier list — see the head of this file. Never throws. */
export function supplierPlan(po: PoSupplierInput | null | undefined, suppliers: readonly Supplier[] | null | undefined): SupplierPlan {
  const p: PoSupplierInput = po !== null && typeof po === "object" ? po : {};
  const name = text(p.supplierCompany);
  if (name === "") return { kind: "none" };

  const want = nameKey(name);
  const named = usable(suppliers).filter((s) => nameKey(text(s.companyName)) === want);
  const picked = typeof p.supplierId === "string" ? named.find((s) => s.id === p.supplierId) : undefined;
  const match = picked ?? named[0];

  if (!match) {
    const data: SupplierData = { companyName: "", contactName: "", phone: "", email: "", address: "", taxId: "" };
    for (const { po: key, field } of PAIRS) data[field] = text(p[key]);
    return { kind: "create", data };
  }

  const changes: SupplierChange[] = [];
  const patch: Partial<Record<SupplierChangeField, string>> = {};
  for (const { po: key, field, label } of PAIRS) {
    if (field === "companyName") continue; // the same name by construction, as far as the comparison sees — never a rename
    const to = text(p[key]);
    if (to === "") continue; // blank never erases
    const from = text(match[field]);
    const differs = field === "taxId" ? digitsOf(to) !== "" && digitsOf(to) !== digitsOf(from) : to !== from;
    if (!differs) continue;
    changes.push({ field, label, from, to });
    patch[field] = to;
  }
  return { kind: "linked", supplierId: match.id, changes, patch: { companyName: text(match.companyName), ...patch } };
}
