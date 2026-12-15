// Debit notes (ใบเพิ่มหนี้, docType DN) — pure, the mirror of creditRules.ts; shared by the editor, the paper
// and the API (v64, ARCHITECTURE.md §8g). Issuing and voiding are in debitNotes.ts; the pages and the paper come later.
//
// §86/9 of the Revenue Code: a debit note ADDS value to an issued invoice. Its cases are
//   • goods beyond the quantity agreed,
//   • a service beyond the terms agreed,
//   • a price worked out lower than it really was.
//
// When the invoice was the tax invoice, the debit note is a tax document too (it raises output VAT in ITS month);
// a services invoice that is not yet the tax invoice gets a plain one.
//
// What it changes (the owner, 2026-12-11): it raises what the invoice owes, and the extra is COLLECTED ON THAT SAME
// INVOICE — through its own รับชำระ, receipt and billing note. The invoice keeps what its issued debit notes added
// (`debitedSatang` / `debitedVatSatang`, one writer: `recomputeDebitedTx`), as it keeps what its credit notes took off.
// A debit note has NO upper limit: it adds value, it takes none away.
import { isValidDateString } from "../dateFormat";
import { computeTotals, type DocTotals, type PriceMode } from "./money";
import { cleanInvoiceInput, invoiceProblems, type DocLineInput, type InvoiceProblems } from "./invoiceRules";

/** The cases the Revenue Code allows a debit note for (§86/9), as the admin picks them. */
export const DEBIT_REASONS = [
  "เพิ่มราคาสินค้า เนื่องจากสินค้าเกินกว่าจำนวนที่ตกลงซื้อขาย",
  "เพิ่มราคาค่าบริการ เนื่องจากให้บริการเกินกว่าข้อกำหนดที่ตกลงกัน",
  "คำนวณราคาสินค้า/บริการผิดพลาด ต่ำกว่าที่เป็นจริง",
] as const;

export interface DebitNoteInput {
  invoiceId: string;
  issueDate: string;
  /** Why — printed on the paper (required). Stored in `acc_documents.note`, as a credit note's reason. */
  reason: string;
  /** The หมายเหตุ printed under the reason (v63, `acc_documents.remark`) — free text, "" = none. */
  remark: string;
  /**
   * What is added: more goods or services, or a value corrected upward — at the invoice's price mode and VAT rate.
   * A line's `description` (v62) is the line printed under its name.
   */
  lines: DocLineInput[];
}

export const DEBIT_LIMITS = { reason: 500, remark: 1000, voidReason: 300 } as const;

const text = (v: unknown, max: number) => (typeof v === "string" || typeof v === "number" ? String(v) : "").trim().slice(0, max);

/** What the browser sent, as the API takes it. A debit note registers no machine and delivers nothing of a PO. */
export function cleanDebitNoteInput(raw: unknown): DebitNoteInput {
  const b = (raw ?? {}) as Record<string, unknown>;
  return {
    invoiceId: text(b.invoiceId, 36),
    issueDate: text(b.issueDate, 10),
    // One character past the limit is kept, so the check can say it is too long instead of silently cutting it.
    reason: text(b.reason, DEBIT_LIMITS.reason + 1),
    remark: text(b.remark, DEBIT_LIMITS.remark + 1),
    lines: cleanInvoiceInput({ lines: b.lines }).lines.map((l) => ({ ...l, isMachine: false, serials: "", warrantyMonths: null, sourceLineId: "" })),
  };
}

/** The invoice a debit note is set against, as it stands. */
export interface DebitInvoice {
  issueDate: string;
  isTaxInvoice: boolean;
  priceMode: PriceMode;
  vatRate: number;
  totalSatang: number;
  vatSatang: number;
  vatBaseSatang: number;
  /** What its issued credit notes took off already — VAT included, and before VAT. */
  creditedSatang: number;
  creditedBaseSatang: number;
  /** What its issued debit notes added already — VAT included, and before VAT. */
  debitedSatang: number;
  debitedBaseSatang: number;
  paidSatang: number;
}

/** A debit note's figures: its lines at the invoice's price mode and VAT rate. */
export const debitTotals = (input: Pick<DebitNoteInput, "lines">, invoice: Pick<DebitInvoice, "priceMode" | "vatRate">): DocTotals =>
  computeTotals({ lines: input.lines, priceMode: invoice.priceMode, vatRate: invoice.vatRate });

/**
 * What the paper prints: the invoice's value as it stands (less what its credit notes took, plus what earlier
 * debit notes added), the correct value, the difference — all before VAT.
 */
export function debitValues(invoice: Pick<DebitInvoice, "vatBaseSatang" | "creditedBaseSatang" | "debitedBaseSatang">, differenceSatang: number) {
  const originalSatang = invoice.vatBaseSatang - invoice.creditedBaseSatang + invoice.debitedBaseSatang;
  return { originalSatang, correctSatang: originalSatang + differenceSatang, differenceSatang };
}

export type DebitProblems = {
  fields: Partial<Record<"issueDate" | "reason" | "remark" | "lines" | "total", string>>;
  lines: InvoiceProblems["lines"];
  first: string | null;
};

/** What is wrong with a debit note against `invoice` — in Thai, by field and line. No upper limit on its value. */
export function debitNoteProblems(input: DebitNoteInput, invoice: DebitInvoice): DebitProblems {
  const fields: DebitProblems["fields"] = {};
  if (!isValidDateString(input.issueDate)) fields.issueDate = "กรุณาเลือกวันที่ใบเพิ่มหนี้";
  else if (input.issueDate < invoice.issueDate) fields.issueDate = "วันที่ใบเพิ่มหนี้ต้องไม่ก่อนวันที่ใบแจ้งหนี้";
  if (!input.reason) fields.reason = "กรุณาระบุเหตุที่เพิ่มหนี้";
  else if (input.reason.length > DEBIT_LIMITS.reason) fields.reason = `เหตุผลยาวเกิน ${DEBIT_LIMITS.reason} ตัวอักษร`;
  // The หมายเหตุ is optional; only its length is checked, and nothing else waits on it.
  if (input.remark.length > DEBIT_LIMITS.remark) fields.remark = `หมายเหตุยาวเกิน ${DEBIT_LIMITS.remark} ตัวอักษร`;
  // The lines follow an invoice's own rules (a name, a quantity, a price).
  const asInvoice = invoiceProblems(
    {
      issueDate: invoice.issueDate, creditDays: 0, companyId: "", customerId: "", salespersonId: "", buyerName: "-", buyerAddress: "", buyerTaxId: "", buyerNoTaxId: false,
      buyerBranch: "", priceMode: invoice.priceMode, discountSatang: 0, isTaxInvoice: false, customerPoNo: "", projectName: "", note: "", lines: input.lines,
    },
    invoice.vatRate
  );
  if (asInvoice.fields.lines) fields.lines = asInvoice.fields.lines.replace("สินค้าหรือบริการ", "ที่เพิ่มหนี้");
  if (Object.keys(asInvoice.lines).length === 0 && !fields.lines) {
    // Only that it adds something: whatever the invoice has had paid or credited, a debit note is never held back by it.
    if (debitTotals(input, invoice).totalSatang <= 0) fields.total = "ยอดเพิ่มหนี้ต้องมากกว่า 0 บาท";
  }
  const first =
    (["issueDate", "reason", "remark", "lines"] as const).map((k) => fields[k]).find(Boolean) ??
    Object.values(asInvoice.lines).flatMap((p) => Object.values(p)).find(Boolean) ??
    fields.total ??
    null;
  return { fields, lines: asInvoice.lines, first };
}

/** The line under the paper's title "ใบเพิ่มหนี้" — whether it is a tax document. */
export const debitNoteKind = (isTaxInvoice: boolean) =>
  isTaxInvoice ? "เอกสารทางภาษี ตามมาตรา 86/9 แห่งประมวลรัษฎากร" : "ไม่ใช่เอกสารทางภาษี — เพิ่มยอดที่ต้องชำระ";

/**
 * Whether the reason adds UNITS to the dashboard's quantities: only goods beyond the quantity agreed (the first case)
 * do. A service beyond the terms, or a price worked out too low, adds value alone — a sale of quantity 0.
 */
export const debitAddsGoods = (reason: string) => reason === DEBIT_REASONS[0];

/**
 * Why a debit note may not be taken away (voided or deleted) — null when it may. A debit note the customer has
 * ALREADY PAID INTO stays: its receipts declared its VAT, so taking it back would leave them declaring VAT on nothing.
 * It is paid into when what the invoice has had paid is more than the invoice comes to WITHOUT it
 * (total − credited + debited − this note). Paid exactly up to that is fine: the note was never touched.
 * The figures are read under the invoice's lock (a locking read), by whoever takes the note away.
 */
export function debitWithdrawProblem(
  invoice: Pick<DebitInvoice, "totalSatang" | "creditedSatang" | "debitedSatang" | "paidSatang">,
  noteTotalSatang: number,
  action: "void" | "delete"
): string | null {
  const withoutIt = invoice.totalSatang - invoice.creditedSatang + invoice.debitedSatang - noteTotalSatang;
  if (invoice.paidSatang <= withoutIt) return null;
  return `ลูกค้าชำระยอดของใบเพิ่มหนี้นี้แล้ว — ยกเลิกรายการรับชำระก่อนจึงจะ${action === "void" ? "ยกเลิก" : "ลบ"}ใบเพิ่มหนี้ได้`;
}
