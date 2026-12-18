"use client";

import type { Ref } from "react";
import { formatSlashDate } from "../../lib/dateFormat";
import { lineAmountSatang } from "../../lib/accounting/money";
import { billingCreditOf } from "../../lib/accounting/billingRules";
import type { DocLineInput } from "../../lib/accounting/invoiceRules";
import { adjustmentPaperFigures } from "../../lib/accounting/adjustmentPaperTotals";
import type { PaperInvoiceIn } from "../../lib/accounting/billingPaperTotals";
import { paperLinesOf } from "../../lib/accounting/paperLines";
import { serviceBaseSatang } from "../../lib/accounting/paymentRules";
import { BUILTIN_LOGO_URL } from "../../lib/quotationLogo";
import type { SellerProfile } from "../../lib/accounting/types";
import SheetPaper, { type SheetPaperHandle, type SheetPaperRow } from "../SheetPaper";
import { DEBIT_NOTE_NAVY } from "../billing-notes/billingPaperStyle";
import { ourSignatureOf } from "../paperSignature";

/** The role printed under OUR sign line — the page's picker names it ("ลายเซ็นช่อง …"), so the paper and the picker read one constant. */
export const DEBIT_NOTE_OUR_SIGN_ROLE = "ผู้อนุมัติ";

/** What the debit-note paper prints — an issued one, or one being written. */
export interface DebitPaperDocument {
  docNo: string | null;
  status: string;
  isTaxInvoice: boolean;
  issueDate: string;
  buyerName: string;
  buyerAddress: string;
  buyerTaxId: string;
  buyerBranch: string;
  projectName: string;
  priceMode: "exclusive" | "inclusive";
  vatRate: number;
  /**
   * The value it was added to: the invoice's, before VAT, less credit notes and plus EARLIER debit notes — kept when it was
   * issued. null: an older row that never kept it (0 stands in — nothing is invented).
   */
  refValueSatang: number | null;
  discountSatang: number;
  vatBaseSatang: number;
  vatSatang: number;
  totalSatang: number;
  /** Why — printed as "สาเหตุ: …" under หมายเหตุ. */
  note: string;
  /** The free หมายเหตุ the debit note was written with — printed under the reason, after an empty line; blank prints nothing. */
  remark: string;
  /** ผู้ขาย — the salesperson's name; absent / "" prints —. (The document holds only an id: the page brings the name.) */
  salespersonName?: string;
  /** OUR side's signature picture (a Cloudinary signatures-folder address) and the day beside it (yyyy-mm-dd) — both optional; the paper draws each only when valid (`ourSignatureOf`). */
  signatureUrl?: string | null;
  signDate?: string | null;
  lines: (DocLineInput & { amountSatang?: number })[];
}

/** What the page's print button asks of the paper before `window.print()`. */
export type DebitNotePaperHandle = SheetPaperHandle;

/**
 * The debit note (ใบเพิ่มหนี้) on A4, the mirror of the credit note's paper (`CreditNotePaper`), in navy: the title
 * "ใบเพิ่มหนี้/ใบกำกับภาษี" in the large size — just "ใบเพิ่มหนี้" when it is not a tax document — the details (เลขที่, วันที่, เครดิต,
 * ครบกำหนด, ผู้ขาย, อ้างอิง — and, under the box, ชื่องาน when filled), the invoice's own nine columns with each line's description,
 * the totals, หมายเหตุ ("สาเหตุ: …", then the remark) and the two "ในนาม …" signature lines. What §86/9 asks is all there: the
 * original invoice's number and date (อ้างอิง) and value, the correct value, the difference and the VAT on it, and why. The sheets
 * themselves — measuring, pagination, the print root, ต้นฉบับ + สำเนา in one print — are the shared SheetPaper's; this file only
 * supplies the words, the figures and the colour.
 *
 * The values are the debit note's own, laid out by `adjustmentPaperFigures`: มูลค่าตามเอกสารเดิม (`refValueSatang`), มูลค่าที่ถูกต้อง
 * (original PLUS difference — where a credit note's is the original less it) and ผลต่าง, an empty row, then รวมเป็นเงิน … ยอดจ่าย for
 * the note taken as ONE invoice — so the withholding is the invoice paper's rule: `whtPercent`, the customer's usual rate (the page
 * brings it), on the services' share of the lines. เครดิต / ครบกำหนด are the INVOICE's credit days counted from the debit note's own
 * date, as on the credit note. The owner gave no debit-note sample: the colour is the credit note's (`DEBIT_NOTE_NAVY`) and the two
 * signatures are the owner's choice — the customer's ผู้รับสินค้า/ผู้รับบริการ, ours ผู้อนุมัติ.
 * `printable` false is a paper that is only looked at, with no copy and no print root.
 */
export default function DebitNotePaper({
  doc,
  invoice,
  seller,
  whtPercent = 0,
  printable = true,
  ref,
}: {
  doc: DebitPaperDocument;
  /** The invoice it was added to — null when it is not known. `creditDays` null: the invoice has none to give. */
  invoice: { docNo: string | null; issueDate: string; creditDays: number | null } | null;
  seller: SellerProfile;
  /** The customer's usual withholding rate (%) — what the items' หัก ณ ที่จ่าย column and the totals use; 0 = none. */
  whtPercent?: number;
  /** The print root, with the copy (สำเนา) after the original. false: only looked at. */
  printable?: boolean;
  ref?: Ref<DebitNotePaperHandle>;
}) {
  const voided = doc.status === "void";
  const difference = doc.vatBaseSatang;
  // Every debit note keeps what it was set against; an older row without it counts it as 0 rather than invent a value.
  const original = doc.refValueSatang ?? 0;
  // The debit note as ONE paper "debit": its own figures, nothing credited, all of it billed — as InvoicePaper builds its own.
  const note: PaperInvoiceIn = {
    id: "debit",
    docNo: doc.docNo,
    issueDate: doc.issueDate,
    priceMode: doc.priceMode,
    vatRate: doc.vatRate,
    discountSatang: doc.discountSatang,
    depositSatang: 0,
    vatBaseSatang: doc.vatBaseSatang,
    vatSatang: doc.vatSatang,
    totalSatang: doc.totalSatang,
    creditedSatang: 0,
    billedSatang: doc.totalSatang,
    serviceBaseSatang: serviceBaseSatang({
      vatBaseSatang: doc.vatBaseSatang,
      // A debit note being written has no amounts yet: they are what the lines come to.
      lines: doc.lines.map((l) => ({ lineType: l.lineType, amountSatang: l.amountSatang ?? lineAmountSatang(l) })),
    }),
    lines: paperLinesOf(doc.lines),
  };
  // Cheap, and worked out on each render: the sheets re-measure on the CONTENT of the figures, not on their identity.
  const figures = adjustmentPaperFigures(note, { originalSatang: original, correctSatang: original + difference, differenceSatang: difference }, whtPercent);

  const credit = billingCreditOf({ issueDate: doc.issueDate, dueDate: null, creditDays: invoice?.creditDays ?? 0 });
  const reference = invoice?.docNo ? (invoice.issueDate ? `${invoice.docNo} (${formatSlashDate(invoice.issueDate)})` : invoice.docNo) : "—";
  const detailsAfter: SheetPaperRow[] = [];
  if (doc.projectName.trim()) detailsAfter.push({ label: "ชื่องาน", value: doc.projectName.trim() });
  // หมายเหตุ: the reason, then — only when there is one — an EMPTY line and the remark (the note's paragraph keeps its line breaks).
  const reason = `สาเหตุ: ${doc.note.trim() === "" ? "—" : doc.note}`;
  const remark = doc.remark.trim();

  return (
    <SheetPaper
      idPrefix="debit"
      accent={DEBIT_NOTE_NAVY}
      title={doc.isTaxInvoice ? "ใบเพิ่มหนี้/ใบกำกับภาษี" : "ใบเพิ่มหนี้"}
      titleSize="large"
      copyWords={printable ? { original: "ต้นฉบับ (เอกสารออกเป็นชุด)", duplicate: "สำเนา (เอกสารออกเป็นชุด)" } : null}
      details={[
        { label: "เลขที่", value: doc.docNo ?? "(ได้เลขตอนออกเอกสาร)" },
        { label: "วันที่", value: formatSlashDate(doc.issueDate) },
        { label: "เครดิต", value: credit.days === null ? "—" : `${credit.days} วัน` },
        { label: "ครบกำหนด", value: credit.dueDate ? formatSlashDate(credit.dueDate) : "—" },
        { label: "ผู้ขาย", value: doc.salespersonName || "—" },
        { label: "อ้างอิง", value: reference },
      ]}
      detailsAfter={detailsAfter}
      seller={seller}
      buyer={{ name: doc.buyerName, address: doc.buyerAddress, taxId: doc.buyerTaxId, branch: doc.buyerBranch }}
      figures={figures}
      note={remark ? `${reason}\n\n${remark}` : reason}
      signatures={[
        { party: `ในนาม ${doc.buyerName || "—"}`, role: "ผู้รับสินค้า/ผู้รับบริการ" },
        { party: `ในนาม ${seller.name || "—"}`, role: DEBIT_NOTE_OUR_SIGN_ROLE, ...ourSignatureOf(doc) },
      ]}
      voided={voided}
      printable={printable}
      logoAbove={BUILTIN_LOGO_URL}
      ref={ref}
    />
  );
}
