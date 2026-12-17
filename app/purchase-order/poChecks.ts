// What a purchase order still lacks before it goes to a supplier. Pure and dependency-free (the one import is a TYPE): the builder's summary
// bar lists these (each a jump to the field). Only TWO things hold back a save, a print and a PDF — `poBlockers`: no supplier name, or no
// items at all (the owner, 2026-12-17); everything else (`poProblems` after those two) is only warned about, and a PO with gaps is saved as it
// is — the payment and delivery terms (printed in หมายเหตุ, but never compulsory) and the approver's date included.
//
// A saved PO is client JSON of any age: a text key may be missing or not a string, the list of items may hold a null. Nothing here may throw —
// a value that is not what it should be reads as empty, and an entry that is not an item is an item with nothing filled.
import type { QuoteProblem } from "../quotation/quoteChecks";

/**
 * A problem is the quotation's: the same `{ key, text, target }`, so the quotation's summary bar can show these. `key` is unique within one
 * result (a React key); `target` is where the field lives — "supplier", "items", "document", "terms", "approver", or `item:<id>` for one
 * line's card.
 */
export type PoProblem = QuoteProblem;

/** The fields the checks read. Structural on purpose, so the page's own `PoState` fits without this module knowing about it. */
export interface PoCheckInput {
  docNo: string;
  docDate: string;
  deliveryDate: string;
  issuedBy: string;
  supplierCompany: string;
  supplierContact: string;
  supplierPhone: string;
  supplierAddress: string;
  supplierTaxId: string;
  items: { id: string; name: string; qty: number; unitPrice: number }[];
  paymentTerms: string;
  deliveryTerms: string;
  /** The date beside the approver's signature, yyyy-mm-dd. OPTIONAL — a PO saved before it has no such key. */
  approvedDate?: string;
}

/** Nothing, or only spaces. A PO saved long ago may lack the key altogether, which is just as blank. */
const isBlank = (v: unknown) => typeof v !== "string" || v.trim() === "";

/** A quantity or price that is not above zero — `NaN` and a missing value too, which `<= 0` would let through. */
const notPositive = (v: unknown) => !(Number(v) > 0);

/** The PO as a bag of keys we may read: whatever it really is, `null` and the like read as nothing at all. */
const read = (po: unknown): Partial<PoCheckInput> => (po !== null && typeof po === "object" ? (po as Partial<PoCheckInput>) : {});

/**
 * What a purchase order cannot go without — the ONLY problems that hold back a save, a print and a PDF: the supplier's name, then the items
 * (there must be at least one).
 */
export function poBlockers(po: PoCheckInput): PoProblem[] {
  const q = read(po);
  const out: PoProblem[] = [];
  if (isBlank(q.supplierCompany)) {
    out.push({ key: "supplier", text: "ยังไม่ได้ใส่ชื่อผู้จำหน่าย", target: "supplier" });
  }
  if (!Array.isArray(q.items) || q.items.length === 0) {
    out.push({ key: "items", text: "ยังไม่มีรายการสินค้า", target: "items" });
  }
  return out;
}

/**
 * Everything missing, in the order the form is read: the two blockers first, then the document (number and date, the day the goods are
 * wanted, who orders), the supplier's contact, phone, address and tax id, each item (name, quantity, price — numbered from 1 as the paper
 * numbers them), the payment terms, the delivery terms and, last, the approver's date. The e-mail is optional and never listed, and neither
 * is the approver PERSON: nobody picked means "sign by hand", which is valid.
 *
 * An item's keys are `<field>:<its id>` (field = name / qty / price), exactly as the quotation's checks write them, and its target is
 * `item:<its id>`. An item with no usable id — missing, not a text, empty, or one an earlier item already has — is keyed by its row number
 * instead, `#<n>` (so `name:#3` for the third), which keeps every key unique in one result.
 */
export function poProblems(po: PoCheckInput): PoProblem[] {
  const q = read(po);
  const out: PoProblem[] = [...poBlockers(po)];

  if (isBlank(q.docNo) || isBlank(q.docDate)) {
    out.push({ key: "document", text: "ยังไม่มีเลขที่หรือวันที่", target: "document" });
  }
  if (isBlank(q.deliveryDate)) {
    out.push({ key: "deliveryDate", text: "ยังไม่ได้ใส่วันที่ต้องการรับสินค้า", target: "document" });
  }
  if (isBlank(q.issuedBy)) {
    out.push({ key: "issuedBy", text: "ยังไม่ได้ใส่ชื่อผู้สั่งซื้อ", target: "document" });
  }
  if (isBlank(q.supplierContact)) {
    out.push({ key: "supplierContact", text: "ยังไม่ได้ใส่ชื่อผู้ติดต่อของผู้จำหน่าย", target: "supplier" });
  }
  if (isBlank(q.supplierPhone)) {
    out.push({ key: "supplierPhone", text: "ยังไม่ได้ใส่เบอร์โทรผู้จำหน่าย", target: "supplier" });
  }
  if (isBlank(q.supplierAddress)) {
    out.push({ key: "supplierAddress", text: "ยังไม่ได้ใส่ที่อยู่ผู้จำหน่าย", target: "supplier" });
  }
  if (isBlank(q.supplierTaxId)) {
    out.push({ key: "supplierTaxId", text: "ยังไม่ได้ใส่เลขผู้เสียภาษีของผู้จำหน่าย", target: "supplier" });
  }

  type Line = PoCheckInput["items"][number];
  const items: unknown[] = Array.isArray(q.items) ? q.items : [];
  const seen = new Set<string>();
  items.forEach((entry, idx) => {
    const n = idx + 1;
    // An entry that is not an item is an item with nothing filled.
    const item: Partial<Line> = entry !== null && typeof entry === "object" ? (entry as Partial<Line>) : {};
    const id = typeof item.id === "string" && item.id !== "" && !seen.has(item.id) ? item.id : `#${n}`;
    seen.add(id);
    const target = `item:${id}`;
    if (isBlank(item.name)) out.push({ key: `name:${id}`, text: `รายการที่ ${n}: ยังไม่มีชื่อ`, target });
    if (notPositive(item.qty)) out.push({ key: `qty:${id}`, text: `รายการที่ ${n}: จำนวนเป็น 0`, target });
    if (notPositive(item.unitPrice)) out.push({ key: `price:${id}`, text: `รายการที่ ${n}: ราคาเป็น 0`, target });
  });

  // The terms are printed in หมายเหตุ when filled — never compulsory, only asked about.
  if (isBlank(q.paymentTerms)) {
    out.push({ key: "paymentTerms", text: "ยังไม่ได้ใส่เงื่อนไขการชำระเงิน", target: "terms" });
  }
  if (isBlank(q.deliveryTerms)) {
    out.push({ key: "deliveryTerms", text: "ยังไม่ได้ใส่เงื่อนไขการส่งมอบ", target: "terms" });
  }

  if (isBlank(q.approvedDate)) {
    out.push({ key: "approvedDate", text: "ยังไม่ได้ใส่วันที่อนุมัติ", target: "approver" });
  }

  return out;
}
