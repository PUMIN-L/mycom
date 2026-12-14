// The Excel list that goes with the 30-day notice before accounting documents are deleted (ARCHITECTURE.md §8g, Q7.2) —
// pure, so every column is tested without a database. It is the owner's COPY of what is about to go: three sheets, the
// documents, their lines and the money received against them, for the sets named in ONE notice. Money is satang in and
// baht out, as numbers (listed in `moneyColumns`, so Excel shows #,##0.00 and still adds it up). Nothing here reads the
// database (retentionNotice.ts does) and nothing here deletes.
import type { ExcelSheet } from "../xlsxExport";
import { formatDisplayDate } from "../dateFormat";
import { branchLabel, formatTaxId } from "../thaiTaxId";
import { docTypeLabel } from "./exportRules";
import { satangToBaht } from "./money";
import { methodLabel } from "./paymentRules";
import type { RetentionSet } from "./retentionRules";

/** A document in full — what the notice reads back from acc_documents for the documents of its sets. */
export interface RetentionSheetDoc {
  id: string;
  docType: string;
  docNo: string | null;
  status: string; // draft | issued | void
  isTaxInvoice: boolean;
  issueDate: string;
  buyerName: string;
  buyerTaxId: string;
  buyerBranch: string;
  /** On a customer PO this is the customer's own number; on the others, the PO the customer quoted. */
  customerPoNo: string;
  projectName: string;
  vatBaseSatang: number;
  vatSatang: number;
  totalSatang: number;
  paidSatang: number;
  voidReason: string | null;
}
/** One line of a document (acc_document_lines). */
export interface RetentionSheetLine {
  documentId: string;
  sortOrder: number;
  name: string;
  description: string;
  qty: number;
  unit: string;
  unitPriceSatang: number;
  discountSatang: number;
  amountSatang: number;
  serials: string;
}
/** One row of money received (acc_payments): it names a document, and maybe the receipt and the billing note it went through. */
export interface RetentionSheetPayment {
  id: string;
  documentId: string | null;
  receiptId: string | null;
  billingNoteId: string | null;
  paidDate: string;
  method: string;
  amountSatang: number;
  whtSatang: number;
  feeSatang: number;
  note: string;
  voidedAt: string | null;
}

export interface RetentionSheetsInput {
  /** The sets of the notice, numbered 1..N in this order (ชุดที่); each lists its members in its own order. */
  sets: RetentionSet[];
  /** The day the delete may run, "YYYY-MM-DD". */
  deleteOn: string;
  documents: RetentionSheetDoc[];
  lines: RetentionSheetLine[];
  payments: RetentionSheetPayment[];
}

export const RETENTION_SHEET_NAMES = { documents: "เอกสาร", lines: "รายการสินค้า", payments: "รับชำระ" } as const;

/** The file the notice attaches. */
export function retentionFileName(deleteOn: string): string {
  return `เอกสารบัญชีครบ6ปี-ลบวันที่-${deleteOn}.xlsx`;
}

// Plain code-unit order, never the locale's: the same rows come out in the same order on every machine.
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const statusText = (status: string) => (status === "draft" ? "ร่าง" : status === "void" ? "ยกเลิกแล้ว" : "ออกแล้ว");

/** The number a document is known by: a customer PO has the customer's own; a draft has none yet. */
function numberText(d: { docType: string; docNo: string | null; customerPoNo: string; status: string }): string {
  const own = d.docType === "SO" ? d.customerPoNo || d.docNo : d.docNo;
  return own || (d.status === "draft" ? "(ร่าง)" : "");
}

/** The three sheets for the sets of one notice. */
export function retentionSheets(input: RetentionSheetsInput): ExcelSheet[] {
  const detailById = new Map<string, RetentionSheetDoc>();
  for (const d of input.documents) if (!detailById.has(d.id)) detailById.set(d.id, d);

  // Every document of the notice, in the order of the first sheet: set by set, then the set's own member order. A
  // document whose full row could not be read (it went between the two reads) is still listed, from what the rules
  // (7.1) know of it — a copy that quietly left a document out would not be a copy.
  const setNoById = new Map<string, number>();
  const numberById = new Map<string, string>();
  const documentRows: Record<string, unknown>[] = [];
  const order: { setNo: number; id: string; number: string }[] = [];
  const deleteDay = formatDisplayDate(input.deleteOn);

  input.sets.forEach((set, index) => {
    const setNo = index + 1;
    for (const rule of set.documents) {
      if (setNoById.has(rule.id)) continue;
      const full = detailById.get(rule.id);
      const docType = rule.docType;
      const status = full?.status ?? rule.status;
      const docNo = full ? full.docNo : rule.docNo;
      const customerPoNo = full ? full.customerPoNo : rule.customerPoNo;
      const number = numberText({ docType, docNo, customerPoNo, status });
      // The money of a document whose full row is gone stays an empty cell: a 0 would say something that was never read.
      const money = (satang: number | undefined) => (full && satang !== undefined ? satangToBaht(satang) : "");
      setNoById.set(rule.id, setNo);
      numberById.set(rule.id, number);
      order.push({ setNo, id: rule.id, number });
      documentRows.push({
        "ชุดที่": setNo,
        "วันที่จะลบ": deleteDay,
        "ประเภทเอกสาร": docType === "SO" ? "PO ลูกค้า" : docTypeLabel(docType, full?.isTaxInvoice ?? false),
        "เลขที่": number,
        "สถานะ": statusText(status),
        "วันที่เอกสาร": formatDisplayDate(full?.issueDate ?? rule.issueDate),
        "ลูกค้า": full?.buyerName ?? rule.buyerName,
        "เลขประจำตัวผู้เสียภาษี": formatTaxId(full?.buyerTaxId),
        "สาขา": branchLabel(full?.buyerBranch),
        "PO ลูกค้า": customerPoNo,
        "โปรเจค": full?.projectName ?? "",
        "มูลค่าก่อนภาษี": money(full?.vatBaseSatang),
        "ภาษีมูลค่าเพิ่ม": money(full?.vatSatang),
        "ยอดรวม": satangToBaht(full ? full.totalSatang : rule.totalSatang),
        "รับชำระแล้ว": money(full?.paidSatang),
        "เหตุผลที่ยกเลิก": status === "void" ? full?.voidReason ?? "" : "",
      });
    }
  });

  // The lines, document by document in that same order, each document's by sortOrder (then as they came).
  const linesByDoc = new Map<string, RetentionSheetLine[]>();
  input.lines
    .map((line, i) => ({ line, i }))
    .sort((a, b) => a.line.sortOrder - b.line.sortOrder || a.i - b.i)
    .forEach(({ line }) => {
      const list = linesByDoc.get(line.documentId);
      if (list) list.push(line);
      else linesByDoc.set(line.documentId, [line]);
    });
  const lineRows: Record<string, unknown>[] = [];
  for (const { setNo, id, number } of order) {
    (linesByDoc.get(id) ?? []).forEach((line, i) => {
      lineRows.push({
        "ชุดที่": setNo,
        "เลขที่เอกสาร": number,
        "ลำดับ": i + 1,
        "สินค้า/บริการ": line.name,
        "รายละเอียด": line.description,
        "จำนวน": Number(line.qty),
        "หน่วย": line.unit,
        "ราคาต่อหน่วย": satangToBaht(line.unitPriceSatang),
        "ส่วนลด": satangToBaht(line.discountSatang),
        "จำนวนเงิน": satangToBaht(line.amountSatang),
        "หมายเลขเครื่อง": line.serials,
      });
    });
  }

  // The money received that names a document of the notice (through the document, its receipt or its billing note).
  const paymentRows: Record<string, unknown>[] = [];
  const ofNotice = input.payments
    .map((p) => ({ p, setNo: [p.documentId, p.receiptId, p.billingNoteId].map((id) => (id ? setNoById.get(id) : undefined)).find((n) => n !== undefined) }))
    .filter((x): x is { p: RetentionSheetPayment; setNo: number } => x.setNo !== undefined)
    .sort((a, b) => compare(a.p.paidDate, b.p.paidDate) || compare(a.p.id, b.p.id));
  const numberOf = (id: string | null) => (id ? numberById.get(id) ?? "" : "");
  for (const { p, setNo } of ofNotice) {
    paymentRows.push({
      "ชุดที่": setNo,
      "เอกสาร": numberOf(p.documentId),
      "ใบเสร็จ": numberOf(p.receiptId),
      "ใบวางบิล": numberOf(p.billingNoteId),
      "วันที่รับ": formatDisplayDate(p.paidDate),
      "วิธีรับ": methodLabel(p.method),
      "จำนวนเงิน": satangToBaht(p.amountSatang),
      "หัก ณ ที่จ่าย": satangToBaht(p.whtSatang),
      "ค่าธรรมเนียม": satangToBaht(p.feeSatang),
      "หมายเหตุ": p.note,
      "สถานะ": p.voidedAt ? "ยกเลิกแล้ว" : "",
    });
  }

  const headline = `เอกสารบัญชีที่ครบ 6 ปี — ${input.sets.length} ชุด ${documentRows.length} ใบ`;
  const deleting = `ระบบจะลบวันที่ ${deleteDay} เป็นต้นไป`;
  return [
    {
      name: RETENTION_SHEET_NAMES.documents,
      title: [`${headline} — เอกสารที่จะถูกลบ`, `${deleting} · เอกสารที่เกี่ยวโยงกันถูกลบพร้อมกันเป็นชุด (ดูคอลัมน์ ชุดที่)`],
      rows: documentRows,
      moneyColumns: ["มูลค่าก่อนภาษี", "ภาษีมูลค่าเพิ่ม", "ยอดรวม", "รับชำระแล้ว"],
      autoSizeColumns: true,
    },
    {
      name: RETENTION_SHEET_NAMES.lines,
      title: [`${headline} — รายการสินค้าของเอกสารที่จะถูกลบ (${lineRows.length} รายการ)`, deleting],
      rows: lineRows,
      moneyColumns: ["ราคาต่อหน่วย", "ส่วนลด", "จำนวนเงิน"],
      autoSizeColumns: true,
    },
    {
      name: RETENTION_SHEET_NAMES.payments,
      title: [`${headline} — รับชำระของเอกสารที่จะถูกลบ (${paymentRows.length} รายการ)`, deleting],
      rows: paymentRows,
      moneyColumns: ["จำนวนเงิน", "หัก ณ ที่จ่าย", "ค่าธรรมเนียม"],
      autoSizeColumns: true,
    },
  ];
}
