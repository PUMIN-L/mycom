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
import { CREDIT_NOTE_NAVY } from "../billing-notes/billingPaperStyle";
import { ourSignatureOf } from "../paperSignature";

/** The role printed under OUR sign line — the page's picker names it ("ลายเซ็นช่อง …"), so the paper and the picker read one constant. */
export const CREDIT_NOTE_OUR_SIGN_ROLE = "ผู้อนุมัติ/ผู้รับสินค้าคืน";

/** What the credit-note paper prints — an issued one, or one being written. */
export interface CreditPaperDocument {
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
   * The value it was set against: the invoice's, before VAT, less EARLIER credit notes — kept when it was issued. null: an
   * old credit note that never kept it (its own VAT base then stands in, as the page has always done).
   */
  refValueSatang: number | null;
  discountSatang: number;
  vatBaseSatang: number;
  vatSatang: number;
  totalSatang: number;
  /** Why — printed as "สาเหตุ: …" under หมายเหตุ. */
  note: string;
  /** The free หมายเหตุ the credit note was written with (v63) — printed under the reason, after an empty line; blank prints nothing. */
  remark: string;
  /** ผู้ขาย — the salesperson's name; absent / "" prints —. (The document holds only an id: the page brings the name.) */
  salespersonName?: string;
  /** OUR side's signature picture (a Cloudinary signatures-folder address) and the day beside it (yyyy-mm-dd) — both optional; the paper draws each only when valid (`ourSignatureOf`). */
  signatureUrl?: string | null;
  signDate?: string | null;
  lines: (DocLineInput & { amountSatang?: number })[];
}

/** What the page's print button asks of the paper before `window.print()`. */
export type CreditNotePaperHandle = SheetPaperHandle;

/**
 * The credit note (ใบลดหนี้) on A4 as the owner's FlowAccount credit-note sample has it (2026-12-11), in navy: the title
 * "ใบลดหนี้/ใบกำกับภาษี" in the large size (the invoice's rule "a / means small" is the invoice's alone) — just "ใบลดหนี้" when it
 * is not a tax document — the details (เลขที่, วันที่, เครดิต, ครบกำหนด, ผู้ขาย, อ้างอิง — and, under the box, ชื่องาน when filled),
 * the invoice's own nine columns with each line's description, the totals, หมายเหตุ ("สาเหตุ: …", then the remark) and the two
 * "ในนาม …" signature lines. What §86/10 asks is all there: the original invoice's number and date (อ้างอิง) and value, the
 * correct value, the difference and the VAT on it, and why. The sheets themselves — measuring, pagination, the print root,
 * ต้นฉบับ + สำเนา in one print — are the shared SheetPaper's; this file only supplies the words, the figures and the navy.
 *
 * The values are the credit note's own, laid out by `adjustmentPaperFigures`: มูลค่าตามเอกสารเดิม (`refValueSatang`), มูลค่าที่ถูกต้อง
 * (original − difference) and ผลต่าง, an empty row, then รวมเป็นเงิน … ยอดจ่าย for the note taken as ONE invoice — so the withholding
 * is the invoice paper's rule: `whtPercent`, the customer's usual rate (the page brings it), on the services' share.
 * เครดิต / ครบกำหนด are the INVOICE's credit days counted from the credit note's own date (the owner's choice, 2026-12-11).
 * `printable` false is a paper that is only looked at, with no copy and no print root.
 */
export default function CreditNotePaper({
  doc,
  invoice,
  seller,
  whtPercent = 0,
  printable = true,
  ref,
}: {
  doc: CreditPaperDocument;
  /** The invoice it lowers — null when it is not known. `creditDays` null: the invoice has none to give. */
  invoice: { docNo: string | null; issueDate: string; creditDays: number | null } | null;
  seller: SellerProfile;
  /** The customer's usual withholding rate (%) — what the items' หัก ณ ที่จ่าย column and the totals use; 0 = none. */
  whtPercent?: number;
  /** The print root, with the copy (สำเนา) after the original. false: only looked at. */
  printable?: boolean;
  ref?: Ref<CreditNotePaperHandle>;
}) {
  const voided = doc.status === "void";
  const difference = doc.vatBaseSatang;
  const original = doc.refValueSatang ?? doc.vatBaseSatang;
  // The credit note as ONE paper "credit": its own figures, nothing credited, all of it billed — as InvoicePaper builds its own.
  const note: PaperInvoiceIn = {
    id: "credit",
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
      // A credit note being written has no amounts yet: they are what the lines come to.
      lines: doc.lines.map((l) => ({ lineType: l.lineType, amountSatang: l.amountSatang ?? lineAmountSatang(l) })),
    }),
    lines: paperLinesOf(doc.lines),
  };
  // Cheap, and worked out on each render: the sheets re-measure on the CONTENT of the figures, not on their identity.
  const figures = adjustmentPaperFigures(note, { originalSatang: original, correctSatang: original - difference, differenceSatang: difference }, whtPercent);

  const credit = billingCreditOf({ issueDate: doc.issueDate, dueDate: null, creditDays: invoice?.creditDays ?? 0 });
  const reference = invoice?.docNo ? (invoice.issueDate ? `${invoice.docNo} (${formatSlashDate(invoice.issueDate)})` : invoice.docNo) : "—";
  const detailsAfter: SheetPaperRow[] = [];
  if (doc.projectName.trim()) detailsAfter.push({ label: "ชื่องาน", value: doc.projectName.trim() });
  // หมายเหตุ: the reason, then — only when there is one — an EMPTY line and the remark (the note's paragraph keeps its line breaks).
  const reason = `สาเหตุ: ${doc.note.trim() === "" ? "—" : doc.note}`;
  const remark = doc.remark.trim();

  return (
    <SheetPaper
      idPrefix="credit"
      accent={CREDIT_NOTE_NAVY}
      title={doc.isTaxInvoice ? "ใบลดหนี้/ใบกำกับภาษี" : "ใบลดหนี้"}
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
        { party: `ในนาม ${doc.buyerName || "—"}`, role: "ผู้ส่งสินค้าคืน/ผู้รับบริการ" },
        { party: `ในนาม ${seller.name || "—"}`, role: CREDIT_NOTE_OUR_SIGN_ROLE, ...ourSignatureOf(doc) },
      ]}
      voided={voided}
      printable={printable}
      logoAbove={BUILTIN_LOGO_URL}
      ref={ref}
    />
  );
}
