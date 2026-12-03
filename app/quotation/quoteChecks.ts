// What a quotation still lacks before it can go to a customer. Pure and
// dependency-free: the builder's summary bar lists these (each a jump to the
// field), and "บันทึก + ดาวน์โหลด PDF" asks before downloading when there are
// any. It never blocks anything itself — a draft quotation is saved as it is.

/** The fields the checks read. Structural on purpose, so the page's own
 *  `QuoteState` fits without this module knowing about it. */
export interface QuoteCheckInput {
  customerContact: string;
  customerCompany: string;
  items: { id: string; name: string; qty: number; unitPrice: number }[];
  sellerName: string;
  docNo: string;
  docDate: string;
}

export interface QuoteProblem {
  /** Unique within one result (React key). For a line it is `<field>:<line id>`
   *  with `<field>` one of name / qty / price, so the page knows which box. */
  key: string;
  /** What the admin reads, in Thai. */
  text: string;
  /** Where it lives: "customer", "items", "seller", "document", or
   *  `item:<line id>` for one line's card. */
  target: string;
}

/** Nothing, or only spaces. A saved quotation of an older shape may lack the
 *  field altogether, which is just as blank. */
const isBlank = (v: unknown) => typeof v !== "string" || v.trim() === "";

/** A quantity or price that is not above zero — `NaN` and a missing value too,
 *  which `<= 0` would let through. */
const notPositive = (v: unknown) => !(Number(v) > 0);

/**
 * Everything missing, in the order the form is read: customer, lines (each
 * line's name, quantity, price), salesperson, then the document's number and
 * date. Lines are numbered from 1 as the sheet numbers them.
 */
export function quoteProblems(q: QuoteCheckInput): QuoteProblem[] {
  const out: QuoteProblem[] = [];

  if (isBlank(q.customerContact) && isBlank(q.customerCompany)) {
    out.push({ key: "customer", text: "ยังไม่ได้ใส่ชื่อลูกค้าหรือบริษัท", target: "customer" });
  }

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

  return out;
}
