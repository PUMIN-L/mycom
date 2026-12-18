"use client";

import { Fragment, type Ref } from "react";
import { formatSlashDate } from "../../lib/dateFormat";
import { formatSatang } from "../../lib/accounting/money";
import { receiptTitle } from "../../lib/accounting/paymentRules";
import { receiptPaperFigures, type ReceiptPaysRef } from "../../lib/accounting/receiptPaperTotals";
import type { SellerProfile } from "../../lib/accounting/types";
import { BUILTIN_LOGO_URL } from "../../lib/quotationLogo";
import SheetPaper, { type SheetPaperHandle, type SheetPaperRow, type SheetPaperTable, type SheetPaperTableColumn, type SheetPaperTableRow } from "../SheetPaper";
import { RECEIPT_COLUMN_WIDTHS, RECEIPT_GREEN, RECEIPT_PAY } from "../billing-notes/billingPaperStyle";
import { ourSignatureOf } from "../paperSignature";

/** The role printed under OUR sign line — the page's picker names it ("ลายเซ็นช่อง …"), so the paper and the picker read one constant. */
export const RECEIPT_OUR_SIGN_ROLE = "ผู้รับเงิน";

export interface ReceiptPaperDocument {
  docNo: string | null;
  status: string;
  isTaxInvoice: boolean;
  issueDate: string;
  buyerName: string;
  buyerAddress: string;
  buyerTaxId: string;
  buyerBranch: string;
  /** The customer's PO number — NOT printed on the paper (the owner, 2026-12-10), except as the document a deposit's receipt pays (`pays`). */
  customerPoNo: string;
  projectName: string;
  /** The document's own note (หมายเหตุ); blank / absent: the payment's note is used. */
  note?: string;
  /** OUR side's signature picture (a Cloudinary signatures-folder address) and the day beside it (yyyy-mm-dd) — both optional; the paper draws each only when valid (`ourSignatureOf`). */
  signatureUrl?: string | null;
  signDate?: string | null;
  vatRate: number;
  vatBaseSatang: number;
  vatSatang: number;
  totalSatang: number;
}

/** The payment the receipt records (a billing note's: its payments added up) — what the paper's payment row is filled from. */
export interface ReceiptPaperPayment {
  paidDate: string;
  method: string;
  bankLabel: string;
  /** The bank's name and the account number apart, for a transfer's row. */
  bankName?: string;
  accountNo?: string;
  amountSatang: number;
  whtPercent: number;
  whtSatang: number;
  note: string;
}

/** The billing note a billing note's receipt is for — named under the first invoice it pays. */
export interface ReceiptPaperBilling {
  docNo: string | null;
  issueDate: string;
}

/** What the page's print button asks of the paper before `window.print()`. */
export type ReceiptPaperHandle = SheetPaperHandle;

/** The sample's seven columns; # centred, the document's number's heading centred and its cell left, the dates left, the three amounts right. */
const COLUMN_DEFS: Omit<SheetPaperTableColumn, "width">[] = [
  { label: "#", headAlign: "center", cellAlign: "center" },
  { label: "เลขที่เอกสาร", headAlign: "center", cellAlign: "left" },
  { label: "เอกสารวันที่", headAlign: "left", cellAlign: "left" },
  { label: "วันครบกำหนด", headAlign: "left", cellAlign: "left" },
  // The sample's heading here is "ยอดรวมก่อนภาษี", yet its figure includes the VAT: ours says what it is.
  { label: "ยอดก่อนหัก ณ ที่จ่าย", headAlign: "right", cellAlign: "right" },
  { label: "หัก ณ ที่จ่าย", headAlign: "right", cellAlign: "right" },
  { label: "ยอดชำระ", headAlign: "right", cellAlign: "right" },
];
const COLUMNS: SheetPaperTableColumn[] = COLUMN_DEFS.map((c, i) => ({ ...c, width: RECEIPT_COLUMN_WIDTHS[i] }));

/**
 * The receipt on A4 — ใบเสร็จรับเงิน, or ใบเสร็จรับเงิน/ใบกำกับภาษี when it is the tax invoice (services) — as the owner's
 * FlowAccount receipt sample has it, in green, on the shared SheetPaper (the sheets, the measuring, the pagination, ต้นฉบับ +
 * สำเนา in one print are its; this file supplies the words, the figures and the green).
 *
 * It lists the DOCUMENTS it pays — one invoice, the invoices of a billing note, or the customer PO of a deposit — each with
 * what the receipt settles of it, what the customer withheld and what arrives, and (on a receipt that is the tax invoice)
 * the services it is for; then the totals, the amount in words, หมายเหตุ, and — pinned above the signatures — the payment row:
 * the four boxes and ธนาคาร / เลขที่ / วันที่ / จำนวนเงิน, FILLED from the recorded payment (`fillPayment`, on by default) or
 * left blank for handwriting. The customer's PO number is not on the paper — only on a deposit's, where the PO is the document paid.
 *
 * Always printable (the receipt's page prints it): the print root, with the copy after the original.
 */
export default function ReceiptPaper({
  doc,
  seller,
  payment,
  pays,
  billing = null,
  salespersonName = "",
  fillPayment = true,
  ref,
}: {
  doc: ReceiptPaperDocument;
  seller: SellerProfile;
  /** null: no payment on record — the payment row is blank. */
  payment: ReceiptPaperPayment | null;
  /** The documents the receipt pays, in the order the payments were made (what `receiptDetail` brings as `pays`). */
  pays: readonly ReceiptPaysRef[];
  /** A billing note's receipt: the note, named under the first invoice. */
  billing?: ReceiptPaperBilling | null;
  /** ผู้ขาย — the salesperson's name; absent / "" prints —. */
  salespersonName?: string;
  /** Fill the payment row from the recorded payment (default); false: the whole row blank, for handwriting. */
  fillPayment?: boolean;
  ref?: Ref<ReceiptPaperHandle>;
}) {
  const figures = receiptPaperFigures({ doc, pays, payment, billing });

  const rows: SheetPaperTableRow[] = figures.documents.flatMap((d) => [
    {
      key: d.key,
      cells: [String(d.number), d.reference, d.date, d.dueDate, formatSatang(d.amountSatang), formatSatang(d.whtSatang), formatSatang(d.paidSatang)],
      // A document with lines under it is one block: the rule comes under its last line.
      ruleAfter: d.details.length === 0,
    },
    ...d.details.map((detail, i) => ({ key: `${d.key}-${i}`, detail, ruleAfter: i === d.details.length - 1 })),
  ]);
  const table: SheetPaperTable = { className: "bn-docs tabular-nums", columns: COLUMNS, rows };

  const detailsAfter: SheetPaperRow[] = [];
  if (doc.projectName.trim()) detailsAfter.push({ label: "ชื่องาน", value: doc.projectName.trim() });
  const note = (doc.note ?? "").trim() ? (doc.note as string) : (payment?.note ?? "").trim() ? (payment?.note as string) : "";
  const title = receiptTitle(doc.isTaxInvoice);

  return (
    <SheetPaper
      idPrefix="receipt"
      accent={RECEIPT_GREEN}
      title={title}
      copyWords={doc.isTaxInvoice ? { original: "ต้นฉบับ (เอกสารออกเป็นชุด)", duplicate: "สำเนา (เอกสารออกเป็นชุด)" } : { original: "ต้นฉบับ", duplicate: "สำเนา" }}
      details={[
        { label: "เลขที่", value: doc.docNo ?? "—" },
        { label: "วันที่", value: formatSlashDate(doc.issueDate) },
        { label: "ผู้ขาย", value: salespersonName || "—" },
      ]}
      detailsAfter={detailsAfter}
      seller={seller}
      buyer={{ name: doc.buyerName, address: doc.buyerAddress, taxId: doc.buyerTaxId, branch: doc.buyerBranch }}
      figures={figures}
      table={table}
      note={note}
      closingBlock={{ topPx: RECEIPT_PAY.topPx, content: <PaymentRow payment={fillPayment ? payment : null} receivedSatang={figures.payableSatang} /> }}
      signatures={[
        { party: `ในนาม ${doc.buyerName || "—"}`, role: "ผู้จ่ายเงิน" },
        { party: `ในนาม ${seller.name || "—"}`, role: RECEIPT_OUR_SIGN_ROLE, ...ourSignatureOf(doc) },
      ]}
      voided={doc.status === "void"}
      logoAbove={BUILTIN_LOGO_URL}
      ref={ref}
    />
  );
}

/**
 * The payment row, in the sample's places (RECEIPT_PAY): the sentence, the four boxes with their words, and the second line's
 * labels each followed by a rule to write on. `payment` null: nothing ticked and nothing written — the paper is only printed
 * as a form. Filled: the method's box ticked (a black ✓ in the box — บัตรเครดิต is a box only: the system has no such
 * method), วันที่ = the day it was paid, จำนวนเงิน = what arrived — the totals' own ยอดชำระ (the receipt's total less the
 * withholding of its rows), so the paper never says two amounts; ธนาคาร and เลขที่ (the account number) only for a
 * TRANSFER — a cheque's bank and number are the customer's, which we do not know.
 */
function PaymentRow({ payment, receivedSatang }: { payment: ReceiptPaperPayment | null; receivedSatang: number }) {
  const P = RECEIPT_PAY;
  const transfer = payment?.method === "transfer";
  const values: Record<(typeof P.fields)[number]["key"], string> = {
    bank: transfer ? (payment?.bankName ?? "") : "",
    no: transfer ? (payment?.accountNo ?? "") : "",
    date: payment ? formatSlashDate(payment.paidDate) : "",
    amount: payment ? formatSatang(receivedSatang) : "",
  };
  return (
    <>
      <span className="bn-pay-text" style={{ left: P.sentence.left, top: P.sentence.top }}>
        การชำระเงินจะสมบูรณ์เมื่อบริษัทได้รับเงินเรียบร้อยแล้ว
      </span>
      {P.methods.map((m) => {
        const checked = payment?.method === m.key;
        return (
          <Fragment key={m.key}>
            <span data-testid={`receipt-pay-box-${m.key}`} data-checked={checked ? "true" : "false"} className="bn-pay-box" style={{ left: m.boxLeft, top: P.boxTop }}>
              {/* The box and its tick are drawn in the SVG: the stylesheet keeps one rule colour (#d5d5d5), and the box's line is #999999. */}
              <svg width={P.boxPx} height={P.boxPx} viewBox={`0 0 ${P.boxPx} ${P.boxPx}`} aria-hidden="true">
                <rect x="0.5" y="0.5" width={P.boxPx - 1} height={P.boxPx - 1} rx={P.boxRadiusPx} ry={P.boxRadiusPx} fill="none" stroke={P.boxColor} strokeWidth="1" />
                {checked && <path d="M3.6 8.4 L6.8 11.5 L12.4 4.7" fill="none" stroke="#000000" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />}
              </svg>
            </span>
            <span className="bn-pay-text" style={{ left: m.wordLeft, top: P.wordTop }}>
              {m.label}
            </span>
          </Fragment>
        );
      })}
      {P.fields.map((f) => (
        <Fragment key={f.key}>
          <span className="bn-pay-text" style={{ left: f.labelLeft, top: P.labelTop }}>
            {f.label}
          </span>
          <span aria-hidden="true" className="bn-pay-rule" style={{ left: f.ruleLeft, top: P.ruleTop, width: f.ruleWidth }} />
          {/* On one line, clipped with an ellipsis before it can run into the next word. */}
          <span data-testid={`receipt-pay-field-${f.key}`} className="bn-pay-value" style={{ left: f.ruleLeft + P.valuePadLeft, top: P.valueTop, width: f.ruleWidth - P.valuePadLeft }}>
            {values[f.key]}
          </span>
        </Fragment>
      ))}
    </>
  );
}
