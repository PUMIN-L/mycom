"use client";

import type { Ref } from "react";
import { formatSlashDate } from "../../lib/dateFormat";
import { billingCreditOf } from "../../lib/accounting/billingRules";
import { invoiceTitle, type DocLineInput } from "../../lib/accounting/invoiceRules";
import { billingPaperFigures, type PaperInvoiceIn } from "../../lib/accounting/billingPaperTotals";
import { paperLinesOf } from "../../lib/accounting/paperLines";
import { serviceBaseSatang } from "../../lib/accounting/paymentRules";
import { BUILTIN_LOGO_URL } from "../../lib/quotationLogo";
import type { SellerProfile } from "../../lib/accounting/types";
import SheetPaper, { type SheetPaperHandle, type SheetPaperRow } from "../SheetPaper";
import { INVOICE_BLUE } from "../billing-notes/billingPaperStyle";
import { ourSignatureOf } from "../paperSignature";

/** The role printed under OUR sign line — the page's picker names it ("ลายเซ็นช่อง …"), so the paper and the picker read one constant. */
export const INVOICE_OUR_SIGN_ROLE = "ผู้อนุมัติ";

/** What the paper prints — an issued document, or a draft being edited. */
export interface PaperDocument {
  docNo: string | null;
  isTaxInvoice: boolean;
  issueDate: string;
  dueDate: string | null;
  creditDays: number;
  buyerName: string;
  buyerAddress: string;
  buyerTaxId: string;
  buyerBranch: string;
  projectName: string;
  note: string;
  priceMode: "exclusive" | "inclusive";
  vatRate: number;
  subtotalSatang: number;
  discountSatang: number;
  /** A delivery's share of the PO's deposit, before VAT (its VAT was on the deposit's receipt). */
  depositSatang?: number;
  vatBaseSatang: number;
  vatSatang: number;
  totalSatang: number;
  /** ผู้ขาย — the salesperson's name; absent / "" prints —. (The document holds only an id: the page brings the name.) */
  salespersonName?: string;
  /** OUR side's signature picture (a Cloudinary signatures-folder address) and the day beside it (yyyy-mm-dd) — both optional; the paper draws each only when valid (`ourSignatureOf`). */
  signatureUrl?: string | null;
  signDate?: string | null;
  lines: (DocLineInput & { amountSatang: number })[];
}

/** What the page's print button asks of the paper before `window.print()`. */
export type InvoicePaperHandle = SheetPaperHandle;

/**
 * The invoice / tax invoice (ใบส่งสินค้า/ใบแจ้งหนี้/ใบกำกับภาษี) on A4, as the
 * owner's FlowAccount sample has it, in blue: the title as the document's kind
 * says it (no spaces round the "/"), the details (เลขที่, วันที่, เครดิต, ครบกำหนด,
 * ผู้ขาย — and, under the box, ชื่องาน when filled), the items with
 * their description under the name and a serial-number line under a machine, the totals, หมายเหตุ and the two
 * "ในนาม …" signature lines. The customer's PO number is NOT on the paper — it is on the page only, in its
 * side panel (the owner, 2026-12-10). The sheets themselves — measuring, pagination,
 * the print root, ต้นฉบับ + สำเนา in one print — are the shared SheetPaper's;
 * this file only supplies the words, the figures and the blue.
 *
 * The numbers are the invoice's own, laid out by `billingPaperFigures` (the
 * billing note's) as one invoice: รวมเป็นเงิน … จำนวนเงินรวมทั้งสิ้น from the
 * document, the amount in words, and the withholding — `whtPercent` is the
 * customer's usual rate (the page brings it: the document does not hold it) on
 * the SERVICES' share of the VAT base, as the payment dialog would suggest it,
 * so ยอดจ่าย is what the customer pays. A draft (`draft`) wears "ร่าง" and has no
 * number yet. `printable` false is a paper that is only looked at — an invoice
 * issued elsewhere, the editor's preview — with no copy and no print root, so
 * Ctrl+P there prints the page as it is.
 */
export default function InvoicePaper({
  doc,
  seller,
  whtPercent = 0,
  draft = false,
  printable = false,
  voided = false,
  ref,
}: {
  doc: PaperDocument;
  seller: SellerProfile;
  /** The customer's usual withholding rate (%) — what the items' หัก ณ ที่จ่าย column and the totals use; 0 = none. */
  whtPercent?: number;
  /** A draft prints "ร่าง" across it — it is not a document yet. */
  draft?: boolean;
  /** The print root, with the copy (สำเนา) after the original. false: only looked at. */
  printable?: boolean;
  /** Voided (step 8): "ยกเลิก" across it — printed so, never as a live document. */
  voided?: boolean;
  ref?: Ref<InvoicePaperHandle>;
}) {
  // The invoice as ONE paper "invoice": its own figures, nothing credited, all of it billed.
  const invoice: PaperInvoiceIn = {
    id: "invoice",
    docNo: doc.docNo,
    issueDate: doc.issueDate,
    priceMode: doc.priceMode,
    vatRate: doc.vatRate,
    discountSatang: doc.discountSatang,
    depositSatang: doc.depositSatang ?? 0,
    vatBaseSatang: doc.vatBaseSatang,
    vatSatang: doc.vatSatang,
    totalSatang: doc.totalSatang,
    creditedSatang: 0,
    billedSatang: doc.totalSatang,
    serviceBaseSatang: serviceBaseSatang({ vatBaseSatang: doc.vatBaseSatang, lines: doc.lines }),
    // Under each name: its description, then a machine's serial numbers (paperLines.ts — the credit note's paper lays them out the same way).
    lines: paperLinesOf(doc.lines),
  };
  // Cheap, and worked out on each render: the sheets re-measure on the CONTENT of the figures, not on their identity.
  const figures = billingPaperFigures([invoice], whtPercent);

  const title = invoiceTitle(doc).replace(/\s*\/\s*/g, "/");
  const credit = billingCreditOf({ issueDate: doc.issueDate, dueDate: doc.dueDate, creditDays: doc.creditDays });
  const detailsAfter: SheetPaperRow[] = [];
  if (doc.projectName.trim()) detailsAfter.push({ label: "ชื่องาน", value: doc.projectName.trim() });

  return (
    <SheetPaper
      idPrefix="invoice"
      accent={INVOICE_BLUE}
      title={title}
      titleSize={title.includes("/") ? "small" : "large"}
      copyWords={printable ? { original: "ต้นฉบับ (เอกสารออกเป็นชุด)", duplicate: "สำเนา (เอกสารออกเป็นชุด)" } : null}
      details={[
        { label: "เลขที่", value: doc.docNo ?? "(ได้เลขตอนออกเอกสาร)" },
        { label: "วันที่", value: formatSlashDate(doc.issueDate) },
        { label: "เครดิต", value: credit.days === null ? "—" : `${credit.days} วัน` },
        { label: "ครบกำหนด", value: credit.dueDate ? formatSlashDate(credit.dueDate) : "—" },
        { label: "ผู้ขาย", value: doc.salespersonName || "—" },
      ]}
      detailsAfter={detailsAfter}
      seller={seller}
      buyer={{ name: doc.buyerName, address: doc.buyerAddress, taxId: doc.buyerTaxId, branch: doc.buyerBranch }}
      figures={figures}
      note={doc.note}
      signatures={[
        { party: `ในนาม ${doc.buyerName || "—"}`, role: "ผู้รับสินค้า / บริการ" },
        { party: `ในนาม ${seller.name || "—"}`, role: INVOICE_OUR_SIGN_ROLE, ...ourSignatureOf(doc) },
      ]}
      voided={voided}
      draft={draft}
      printable={printable}
      logoAbove={BUILTIN_LOGO_URL}
      ref={ref}
    />
  );
}
