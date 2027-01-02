// What a quotation is — the shapes the builder page, its paper (QuotationPaper) and the pure modules that read it share.
// They lived inside `page.tsx`; a page file may export only its page, so they moved here, comments and all, unchanged
// but for `creditDays`.

import type { PicturePosition, PictureSize } from "./itemPicture";

export interface QuoteItem {
  id: string;
  productId?: string; // Links back to product for specs
  name: string; // ชื่อเครื่อง / รุ่น
  description: string; // สเปค / รายละเอียดเพิ่มเติม
  imageUrl: string;
  imageUploaded: boolean; // true = uploaded for this quote (deletable); false = from catalog
  qty: number;
  unit: string; // เครื่อง / ชุด / ตัว
  unitPrice: number;
  // ── ส่วนลดรายรายการ (task 7) ────────────────────────────────────────────
  // OPTIONAL on purpose. A quotation is one JSON blob, so every quote saved
  // before per-line discounts existed simply has NO such key — that is
  // `undefined`, which `computeLineTotal` reads as "no discount" and passes the
  // line amount through untouched. The keys are therefore never written unless
  // the user actually types a discount, so reopening an old quote leaves its
  // blob (and its unsaved-changes fingerprint) byte-for-byte unchanged.
  discount?: number;
  /** How to read `discount` — mirrors the document-level field. */
  discountType?: "amount" | "percent";
  // Where the picture prints and how big. OPTIONAL: a quotation saved before
  // has neither, which reads as under the spec, large (itemPicture.ts).
  imagePosition?: PicturePosition;
  imageSize?: PictureSize;
}

export interface QuoteState {
  id: string; // stable key for the saved-quotation record
  docNo: string;
  docDate: string; // yyyy-mm-dd (input[type=date])
  validDays: number; // ยืนราคา (วัน)
  // เครดิต (วัน): how many days the customer has to pay. OPTIONAL like
  // `customerId` / `noCompany`, and for the same reason: a quotation is one
  // JSON blob, so one saved before this has no such key and opens unchanged.
  // The key is written only when a number is typed and REMOVED (never
  // `undefined` / `null` / `NaN` left behind) when the box is emptied —
  // `withCreditDays` (creditDays.ts) is the one place that does it. A BRAND-NEW
  // quotation starts at `DEFAULT_CREDIT_DAYS` (30, the owner 2026-12-15) — the page
  // puts it on `freshState` only, never on an old saved document.
  creditDays?: number;
  sellerId?: string;
  sellerName: string;
  sellerPhone: string;
  sellerEmail: string;
  // ── ลายเซ็น (step 5.2) ─────────────────────────────────────────────────
  // All five are OPTIONAL like `creditDays` / `noCompany`, for the same reason: a
  // quotation is one JSON blob, so one saved before these existed has no such
  // key and opens, compares ("unsaved" or not) and saves exactly as it was. A key
  // is written only when it holds something and REMOVED otherwise — never
  // `undefined` / `null` / `false` left behind (signatures.ts is the one place
  // that does it). The pictures are SNAPSHOTS of the address the person had when
  // they were picked, so a saved quotation prints what it was saved with.
  /** ผู้เสนอราคา's picture — the chosen salesperson's signature address. */
  sellerSignatureUrl?: string;
  /** Ticked "ไม่แสดงลายเซ็นผู้เสนอราคา": written as `true` or not at all, NEVER `false`. */
  hideSellerSignature?: true;
  /** ผู้อนุมัติ: a salesperson's id, name and picture — all three absent = เซ็นมือ (blank line). */
  approverId?: string;
  approverName?: string;
  approverSignatureUrl?: string;
  // ── โลโก้ (step E.3) ────────────────────────────────────────────────────
  // OPTIONAL like `creditDays` / the signature keys, for the same reason: a
  // quotation is one JSON blob, so one saved before this has no such key and
  // opens, compares ("unsaved" or not) and saves exactly as it was. The key is
  // written ONLY for an uploaded logo (an address that passes `isLogoUrl`) and
  // REMOVED otherwise — never `undefined` / `null` / "" left behind
  // (`withLogo`, quoteLogo.ts, is the one place that does it). No key = the
  // built-in PROFINLAB logo. It is a SNAPSHOT of the address the quotation was
  // given: changing the library later does not touch a saved quotation. The
  // server drops a `logoUrl` that is not one of our logos (api/quotations, E.1).
  logoUrl?: string;
  companyPhone: string;
  companyEmail: string;
  companyTaxId: string;
  customerContact: string;
  customerCompany: string;
  // Soft links back to the rows in `customers` / `companies` the two names were
  // picked from (task 14.1). OPTIONAL on purpose: the whole document is stored
  // as one JSON blob in `quotations.data`, so every quotation saved before this
  // existed simply has no such key — that is `undefined`, never an error, and
  // the sale form falls back to matching by name (task 14.4). An id is only
  // ever written together with the name it belongs to, and is cleared the
  // moment the name is typed over, so the two can never disagree.
  customerId?: string;
  companyId?: string;
  // "ไม่มีบริษัท": the customer is a person with no company, so only the
  // contact's name is required to save, print or download (quoteChecks.ts).
  // OPTIONAL like the two ids, for the same reason — and written as `true` or
  // not at all, NEVER `false`: ticking and unticking must give back the same
  // document, so an untouched quotation saved before this existed is never
  // "unsaved" and its fingerprint never changes.
  noCompany?: boolean;
  customerAddress: string;
  customerPhone: string;
  customerEmail: string;
  items: QuoteItem[];
  discount: number;
  discountType: "amount" | "percent";
  vatEnabled: boolean;
  /** Which arithmetic this document was issued under (lib/quotationTotals.ts).
   *  A FRESH document gets the current one (2026-10-07 on); a new version keeps
   *  its source's, so a saved document without it keeps the original for good. */
  totalsVersion?: number;
  paymentTerms?: string;
  deliveryTerms?: string;
  warrantyTerms?: string;
  conditions: { id: string; label: string; value: string }[];
  note: string;
}
