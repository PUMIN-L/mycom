// What the /dashboard says about a sale that an accounting document made.
// Pure (no server-only, no React) — the store and the routes build the refusals
// from it, and the sale form, the table and the view window read the same names
// and links, so the Thai on screen and in an error are one text.
//
// A sale an invoice (or a credit or debit note) created belongs to that document: its
// amounts, date, customer, salesperson, product and document numbers change
// only by changing the document. The dashboard keeps what the accounting
// module does not own — costs, note, delivery note, warranty, serials.
import type { SaleAccountingDoc, SalesRecord } from "./types";

type DocRef = Pick<SaleAccountingDoc, "docType"> & Partial<Pick<SaleAccountingDoc, "id" | "docNo">>;

/** What the document is called: ใบแจ้งหนี้ / ใบลดหนี้ / ใบเพิ่มหนี้, or เอกสารบัญชี for any other. */
export function accountingDocLabel(doc: DocRef): string {
  if (doc.docType === "INV") return "ใบแจ้งหนี้";
  if (doc.docType === "CN") return "ใบลดหนี้";
  if (doc.docType === "DN") return "ใบเพิ่มหนี้";
  return "เอกสารบัญชี";
}

/** "ใบแจ้งหนี้ INV-2026-0001" — or just the label while the document has no number yet. */
export function accountingDocName(doc: DocRef): string {
  const label = accountingDocLabel(doc);
  return doc.docNo ? `${label} ${doc.docNo}` : label;
}

/** Where the document is opened (the accounting module's own page for it). */
export function accountingDocHref(doc: Pick<SaleAccountingDoc, "id" | "docType"> & Partial<Pick<SaleAccountingDoc, "docNo">>): string {
  if (doc.docType === "INV") return `/accounting/invoices/${encodeURIComponent(doc.id)}`;
  if (doc.docType === "CN") return `/accounting/credit-notes/${encodeURIComponent(doc.id)}`;
  if (doc.docType === "DN") return `/accounting/debit-notes/${encodeURIComponent(doc.id)}`;
  return "/accounting";
}

/**
 * A credit note's sale: made by a credit note, or with negative amounts. Its
 * reduction belongs to the credit note — the sale form would clamp it to ฿0 —
 * so it is never edited from the dashboard (the server refuses it as well).
 */
export function isCreditNoteSale(sale: Pick<SalesRecord, "totalAmount"> & { accountingDoc?: SaleAccountingDoc | null }): boolean {
  return sale.accountingDoc?.docType === "CN" || Number(sale.totalAmount) < 0;
}

/** The answer to deleting a sale a document made. */
export function saleDeleteRefusal(doc: DocRef): string {
  const label = accountingDocLabel(doc);
  return `ยอดขายนี้มาจาก${accountingDocName(doc)} — ลบจาก Dashboard ไม่ได้ ถ้าต้องการยกเลิก ให้ยกเลิก${label}ที่ระบบบัญชี`;
}

/** The answer to changing, on a sale a document made, `fields` (Thai names) the document owns. */
export function saleEditRefusal(doc: DocRef, fields: string[]): string {
  return (
    `ยอดขายนี้มาจาก${accountingDocName(doc)} — แก้ ${fields.join(" / ")} จาก Dashboard ไม่ได้ ต้องแก้ที่ระบบบัญชี ` +
    `(ต้นทุน หมายเหตุ เลขใบส่งของ การรับประกัน และ Serial ยังแก้ที่นี่ได้)`
  );
}

/** Said by `POST /api/admin/sales` while the accounting module is on: a sale is made by issuing an invoice. */
export const ACCOUNTING_ONLY_SALE_MESSAGE =
  "บันทึกยอดขายได้จากการออกใบแจ้งหนี้ในระบบบัญชีเท่านั้น (เมนู บัญชี › ใบแจ้งหนี้ › สร้างใบใหม่)";

/** The banner over a locked sale's form (the dashboard's and the CRM's alike). */
export const LOCKED_SALE_NOTICE =
  "ยอดเงิน วันที่ขาย ลูกค้า เซลล์ สินค้า และเลขเอกสาร แก้ได้ที่ระบบบัญชีเท่านั้น — ที่นี่แก้ได้เฉพาะ ต้นทุน หมายเหตุ เลขใบส่งของ การรับประกัน และ Serial";
