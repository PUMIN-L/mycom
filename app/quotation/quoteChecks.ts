// What a quotation still lacks before it can go to a customer. Pure, with one
// import (`quoteNoteText`, itself pure): the builder's summary bar lists these
// (each a jump to the field), and "บันทึก + ดาวน์โหลด PDF" asks before downloading when there are
// any. Only the customer's two names hold anything back — with either blank
// nothing is saved, printed or downloaded (`missingPartyNames`, the owner,
// 2026-12-10); everything else is only asked about, and a draft quotation is
// saved as it is. The หมายเหตุ block is the softest of the asks (the owner,
// 2026-12-19): empty, it is listed as the LAST problem — "ไม่บังคับ", never held
// back — and the paper shows a hint where it would go while the quotation is
// being made (quotePaper / SheetPaper), printing nothing for it.
import { quoteNoteText } from "./quoteNote";

/** The fields the checks read. Structural on purpose, so the page's own
 *  `QuoteState` fits without this module knowing about it. */
export interface QuoteCheckInput {
  customerContact: string;
  customerCompany: string;
  /** "ไม่มีบริษัท": the customer is a person with no company, so only the
   *  contact's name is required. OPTIONAL — a quotation saved before it
   *  existed has no such key — and only `true` counts. */
  noCompany?: boolean;
  items: { id: string; name: string; qty: number; unitPrice: number }[];
  sellerName: string;
  docNo: string;
  docDate: string;
  /** The conditions under หมายเหตุ. OPTIONAL — a quotation saved before they
   *  existed has no such key; read through `quoteNoteText`, so whatever is not
   *  a list, and every card with nothing in it, counts as none. */
  conditions?: { id?: string; label?: string; value?: string }[];
  /** The free note under หมายเหตุ. OPTIONAL like `conditions`; blank (or
   *  missing, or not a string) is the same as none. */
  note?: string;
}

export interface QuoteProblem {
  /** Unique within one result (React key). For a line it is `<field>:<line id>`
   *  with `<field>` one of name / qty / price, so the page knows which box. The
   *  two customer names are `contact` and `company`; the empty หมายเหตุ is `note`. */
  key: string;
  /** What the admin reads, in Thai. */
  text: string;
  /** Where it lives: "customer", "items", "seller", "document", "note" (the
   *  note's box), or `item:<line id>` for one line's card. */
  target: string;
}

/** Nothing, or only spaces. A saved quotation of an older shape may lack the
 *  field altogether, which is just as blank. */
const isBlank = (v: unknown) => typeof v !== "string" || v.trim() === "";

/** A quantity or price that is not above zero — `NaN` and a missing value too,
 *  which `<= 0` would let through. */
const notPositive = (v: unknown) => !(Number(v) > 0);

/**
 * The customer's names a quotation cannot go without: the contact's, then the
 * company's — unless the quotation says the customer has no company. These two
 * are the ONLY problems that hold back a save, a print and a download.
 */
export function missingPartyNames(
  q: Pick<QuoteCheckInput, "customerContact" | "customerCompany" | "noCompany">
): QuoteProblem[] {
  const out: QuoteProblem[] = [];
  if (isBlank(q.customerContact)) {
    out.push({ key: "contact", text: "ยังไม่ได้ใส่ชื่อลูกค้า (ผู้ติดต่อ)", target: "customer" });
  }
  if (isBlank(q.customerCompany) && q.noCompany !== true) {
    out.push({ key: "company", text: "ยังไม่ได้ใส่ชื่อบริษัทลูกค้า", target: "customer" });
  }
  return out;
}

/**
 * Everything missing, in the order the form is read: the customer's two names,
 * lines (each line's name, quantity, price), salesperson, the document's
 * number and date, and last an empty หมายเหตุ (no condition with text and a
 * blank note — the very test the paper uses, `quoteNoteText`). Lines are
 * numbered from 1 as the sheet numbers them. The names come first and are the
 * only ones that hold a save back; the rest never do — the note least of all:
 * its text says "ไม่บังคับ".
 */
export function quoteProblems(q: QuoteCheckInput): QuoteProblem[] {
  const out: QuoteProblem[] = [...missingPartyNames(q)];

  const items = Array.isArray(q.items) ? q.items : [];
  if (items.length === 0) {
    out.push({ key: "items", text: "ยังไม่มีรายการสินค้า", target: "items" });
  }
  items.forEach((it, idx) => {
    const n = idx + 1;
    const target = `item:${it.id}`;
    if (isBlank(it.name)) out.push({ key: `name:${it.id}`, text: `รายการที่ ${n}: ยังไม่มีชื่อ`, target });
    if (notPositive(it.qty)) out.push({ key: `qty:${it.id}`, text: `รายการที่ ${n}: จำนวนเป็น 0`, target });
    if (notPositive(it.unitPrice)) out.push({ key: `price:${it.id}`, text: `รายการที่ ${n}: ราคาเป็น 0`, target });
  });

  if (isBlank(q.sellerName)) {
    out.push({ key: "seller", text: "ยังไม่ได้ใส่ชื่อพนักงานขาย", target: "seller" });
  }

  if (isBlank(q.docNo) || isBlank(q.docDate)) {
    out.push({ key: "document", text: "ยังไม่มีเลขที่หรือวันที่", target: "document" });
  }

  // The softest problem, and the last (the owner, 2026-12-19): หมายเหตุ may stay empty — then the paper simply has none.
  if (quoteNoteText(q) === "") {
    out.push({ key: "note", text: "ยังไม่ได้ใส่หมายเหตุ (ไม่บังคับ)", target: "note" });
  }

  return out;
}
