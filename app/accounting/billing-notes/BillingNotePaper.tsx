"use client";

import { useMemo, type Ref } from "react";
import { formatSlashDate } from "../../lib/dateFormat";
import { billingCreditOf } from "../../lib/accounting/billingRules";
import { billingPaperFigures, type PaperInvoiceIn } from "../../lib/accounting/billingPaperTotals";
import type { SellerProfile } from "../../lib/accounting/types";
import { BUILTIN_LOGO_URL } from "../../lib/quotationLogo";
import SheetPaper, { type SheetPaperHandle } from "../SheetPaper";
import { BILLING_PURPLE } from "./billingPaperStyle";
import { ourSignatureOf } from "../paperSignature";

/** The role printed under OUR sign line — the page's picker names it ("ลายเซ็นช่อง …"), so the paper and the picker read one constant. */
export const BILLING_OUR_SIGN_ROLE = "ผู้วางบิล";

export interface BillingPaperDocument {
  docNo: string | null;
  status: string;
  issueDate: string;
  /** The date it falls due, and the credit it was made with — an old note may have only the date. */
  dueDate: string | null;
  creditDays: number;
  buyerName: string;
  buyerAddress: string;
  buyerTaxId: string;
  buyerBranch: string;
  note: string;
  /** ผู้ขาย — the note's salesperson; "" when none. */
  salespersonName: string;
  /** OUR side's signature picture (a Cloudinary signatures-folder address) and the day beside it (yyyy-mm-dd) — both optional; the paper draws each only when valid (`ourSignatureOf`). */
  signatureUrl?: string | null;
  signDate?: string | null;
}

export type BillingPaperInvoice = PaperInvoiceIn;

/** What the page's print button asks of the paper before `window.print()`. */
export type BillingPaperHandle = SheetPaperHandle;

/**
 * The billing note (ใบวางบิล) on A4, as the owner's FlowAccount samples have it,
 * in purple: the words, the details (เลขที่, วันที่, เครดิต, ครบกำหนด, ผู้ขาย), the
 * signatures and the figures of the invoices billed. The sheets themselves —
 * measuring, pagination, ต้นฉบับ + สำเนา — are the shared SheetPaper.
 */
export default function BillingNotePaper({
  doc,
  invoices,
  seller,
  whtPercent,
  ref,
}: {
  doc: BillingPaperDocument;
  invoices: BillingPaperInvoice[];
  seller: SellerProfile;
  /** The customer's usual withholding rate — what the items' หัก ณ ที่จ่าย column and the totals use. */
  whtPercent: number;
  ref?: Ref<BillingPaperHandle>;
}) {
  const figures = useMemo(() => billingPaperFigures(invoices, whtPercent), [invoices, whtPercent]);
  const credit = billingCreditOf(doc);
  return (
    <SheetPaper
      idPrefix="billing"
      accent={BILLING_PURPLE}
      title="ใบวางบิล"
      copyWords={{ original: "ต้นฉบับ", duplicate: "สำเนา" }}
      details={[
        { label: "เลขที่", value: doc.docNo ?? "" },
        { label: "วันที่", value: formatSlashDate(doc.issueDate) },
        { label: "เครดิต", value: credit.days === null ? "—" : `${credit.days} วัน` },
        { label: "ครบกำหนด", value: credit.dueDate ? formatSlashDate(credit.dueDate) : "—" },
        { label: "ผู้ขาย", value: doc.salespersonName || "—" },
      ]}
      seller={seller}
      buyer={{ name: doc.buyerName, address: doc.buyerAddress, taxId: doc.buyerTaxId, branch: doc.buyerBranch }}
      figures={figures}
      note={doc.note}
      signatures={[
        { party: `ในนาม ${doc.buyerName || "—"}`, role: "ผู้รับวางบิล" },
        { party: `ในนาม ${seller.name || "—"}`, role: BILLING_OUR_SIGN_ROLE, ...ourSignatureOf(doc) },
      ]}
      voided={doc.status === "void"}
      logoAbove={BUILTIN_LOGO_URL}
      ref={ref}
    />
  );
}
