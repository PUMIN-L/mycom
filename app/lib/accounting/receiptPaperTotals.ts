// The figures on the receipt's paper (ใบเสร็จรับเงิน) — pure, shared by the paper and its tests (ARCHITECTURE.md §8g).
//
// The owner's FlowAccount receipt sample (2026-12-10) is a table of the DOCUMENTS the receipt pays — one line for an
// invoice, one per invoice of a billing note, one for the customer PO of a deposit — each with its number, its date, its
// due date, what the receipt settles of it, what the customer withheld and what arrives; under it the totals:
//
//   จำนวนรวม                       "{n} รายการ" — a TEXT row, not an amount
//   รวมเป็นเงิน                     the receipt's VAT base
//   ─ a light rule ─
//   มูลค่าที่ไม่มี/ยกเว้นภาษี          the part of the base that carries no VAT (the invoices without VAT)
//   มูลค่าที่คำนวณภาษี               the rest of the base
//   ภาษีมูลค่าเพิ่ม 7%               the receipt's VAT (the rate is written only when there is VAT)
//   จำนวนเงินรวมทั้งสิ้น              the receipt's total — exempt + taxed + VAT, to the satang
//   ─ the heavy rule ─
//   หักภาษี ณ ที่จ่ายทั้งสิ้น           the withholding — the SUM of the table's own หัก ณ ที่จ่าย column
//   ยอดชำระ                        the total less the withholding
//
// ONE source for the withholding: the documents' rows. The table's column and this total are the same figures, so they
// can never disagree (receiptDetail builds each row from the very payments the receipt records). Only a receipt with
// no document to list at all (its invoice is gone) falls back on the payment's own withholding.
//
// Nothing here is a new rule: the receipt's own base, VAT and total are the ones paymentRules already worked out when
// the payment was recorded (`receiptVatSatang`, the share of an invoice's VAT); this only lays them out. The bank's
// fee is ours, not the customer's, and is NOT on the paper. Money is in satang (whole numbers).
import { formatSlashDate } from "../dateFormat";
import { formatSatang } from "./money";
import type { BillingPaperFigures, PaperTotalsRow } from "./billingPaperTotals";

/** One document the receipt pays — what `receiptDetail` brings: its own figures, what THIS receipt settles of it, and its items. */
export interface ReceiptPaysRef {
  id: string;
  /** "INV", or "SO" — a deposit's receipt pays a customer PO. */
  docType: string;
  docNo: string | null;
  /** A PO's number from the customer — the document's own name on a deposit's receipt. */
  customerPoNo: string;
  issueDate: string;
  /** null: none (a PO has no due date). */
  dueDate: string | null;
  vatRate: number;
  /** What the document is worth. */
  totalSatang: number;
  /** What this receipt settles of it. */
  amountSatang: number;
  /** What the customer withheld on that. */
  whtSatang: number;
  lines: { name: string; qty: number; unit: string }[];
}

/** One row of the paper's table: the document, and the lines printed under it. */
export interface ReceiptPaperDocRow {
  /** The document's id — the row's key. */
  key: string;
  /** Running, from 1. */
  number: number;
  /** The invoice's number, or "PO {number}" for a deposit (the number as it stands when it already begins with PO). */
  reference: string;
  /** DD/MM/YYYY. */
  date: string;
  /** DD/MM/YYYY, or "" when there is none. */
  dueDate: string;
  amountSatang: number;
  whtSatang: number;
  /** amount − withholding: what arrives. */
  paidSatang: number;
  /** Printed under the row, one line each. */
  details: string[];
}

export interface ReceiptPaperFigures extends BillingPaperFigures {
  documents: ReceiptPaperDocRow[];
}

export interface ReceiptPaperInput {
  doc: { isTaxInvoice: boolean; vatRate: number; vatBaseSatang: number; vatSatang: number; totalSatang: number };
  pays: readonly ReceiptPaysRef[];
  /** The receipt's payment — only its withholding, and only when there is no document to list; null = none on record. */
  payment: { whtSatang: number } | null;
  /** The billing note a billing note's receipt is for — named under the first invoice. */
  billing?: { docNo: string | null; issueDate: string } | null;
}

/**
 * A deposit's document is its customer PO: "PO {number}". The customers' own numbers often begin with "PO" already
 * ("PO-6611"), and the paper then says it once — a number that begins with PO (any case) not followed by a letter is printed
 * as it stands; "POL-1" or "Polar-9" is a word, not the prefix. A blank number is just "PO".
 */
function poReference(customerPoNo: string): string {
  const no = customerPoNo.trim();
  return /^po(?![a-z])/i.test(no) ? no : `PO ${no}`.trim();
}

const qtyText = (qty: number) => Number(qty).toLocaleString("en-US", { maximumFractionDigits: 2 });

/** `{name} {qty} {unit}` — a part that is empty is left out, so there is never a stray space. */
const itemLine = (l: { name: string; qty: number; unit: string }) => [l.name, qtyText(l.qty), l.unit].filter((p) => p !== "" && p !== undefined && p !== null).join(" ");

function detailsOf(p: ReceiptPaysRef, index: number, input: ReceiptPaperInput): string[] {
  const details: string[] = [];
  if (index === 0 && input.billing) {
    details.push(`ตามใบวางบิล เลขที่ ${input.billing.docNo ?? ""} ลงวันที่ ${formatSlashDate(input.billing.issueDate)}`);
  }
  if (p.docType === "SO") {
    details.push(`เงินมัดจำ ตาม PO ลูกค้า ลงวันที่ ${formatSlashDate(p.issueDate)} (มูลค่า PO ${formatSatang(p.totalSatang)} บาท)`);
  } else if (p.amountSatang < p.totalSatang) {
    details.push(`ชำระบางส่วน จากยอด ${formatSatang(p.totalSatang)} บาท`);
  }
  // Only on a receipt that is the tax invoice: it must name what it is for (a plain receipt's invoice already did).
  if (input.doc.isTaxInvoice) details.push(...p.lines.map(itemLine));
  return details;
}

export function receiptPaperFigures(input: ReceiptPaperInput): ReceiptPaperFigures {
  const { doc, pays, payment } = input;

  const documents: ReceiptPaperDocRow[] = pays.map((p, i) => {
    const wht = Math.round(p.whtSatang);
    const amount = Math.round(p.amountSatang);
    return {
      key: p.id,
      number: i + 1,
      reference: p.docType === "SO" ? poReference(p.customerPoNo) : p.docNo ?? "",
      date: formatSlashDate(p.issueDate),
      dueDate: p.dueDate ? formatSlashDate(p.dueDate) : "",
      amountSatang: amount,
      whtSatang: wht,
      paidSatang: amount - wht,
      details: detailsOf(p, i, input),
    };
  });

  const base = Math.round(doc.vatBaseSatang);
  const vat = Math.round(doc.vatSatang);
  const total = Math.round(doc.totalSatang);
  const hasVat = vat > 0 && Number(doc.vatRate) > 0;
  // What carries no VAT: all of it when the receipt has none, else the documents that have none — never more than the base.
  const noVatAmounts = pays.filter((p) => !(Number(p.vatRate) > 0)).reduce((sum, p) => sum + Math.round(p.amountSatang), 0);
  const exempt = hasVat ? Math.max(0, Math.min(noVatAmounts, base)) : base;
  const taxable = base - exempt;
  // The table's column and this total are ONE figure: the rows' sum. The payment speaks only for a receipt with no row.
  const wht = documents.length > 0 ? documents.reduce((sum, d) => sum + d.whtSatang, 0) : payment ? Math.round(payment.whtSatang) : 0;
  const payable = total - wht;

  const rows: PaperTotalsRow[] = [
    { key: "count", label: "จำนวนรวม", amountSatang: 0, text: `${pays.length} รายการ` },
    { key: "subtotal", label: "รวมเป็นเงิน", amountSatang: base },
    { key: "exempt", label: "มูลค่าที่ไม่มี/ยกเว้นภาษี", amountSatang: exempt, ruleBefore: true },
    { key: "taxable", label: "มูลค่าที่คำนวณภาษี", amountSatang: taxable },
    { key: "vat", label: hasVat ? `ภาษีมูลค่าเพิ่ม ${Number(doc.vatRate)}%` : "ภาษีมูลค่าเพิ่ม", amountSatang: vat },
    { key: "grand", label: "จำนวนเงินรวมทั้งสิ้น", amountSatang: total },
    { key: "wht", label: "หักภาษี ณ ที่จ่ายทั้งสิ้น", amountSatang: wht },
    { key: "payable", label: "ยอดชำระ", amountSatang: payable },
  ];

  return {
    documents,
    groups: [],
    rows,
    subtotalSatang: base,
    discountSatang: 0,
    depositSatang: 0,
    exemptSatang: exempt,
    taxableSatang: taxable,
    vatSatang: vat,
    grandTotalSatang: total,
    creditedSatang: 0,
    debitedSatang: 0,
    earlierSatang: 0,
    whtSatang: wht,
    payableSatang: payable,
    allInclusive: false,
  };
}
