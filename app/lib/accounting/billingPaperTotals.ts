// The money on the billing note's paper (ใบวางบิล) — pure, shared by the paper
// and its tests (ARCHITECTURE.md §8g, step 7).
//
// The paper lists the ITEMS of the invoices the note bills and, under them, the
// totals the way the owner's FlowAccount sample does:
//
//   รวมเป็นเงิน                     Σ the items' values as each invoice's own paper shows them
//   หักส่วนลด                       Σ the bills' discounts            (only when there is one)
//   หักเงินมัดจำ                     Σ the deposits                    (only when there is one)
//   มูลค่าที่ไม่มี/ยกเว้นภาษี          the VAT base of invoices without VAT
//   มูลค่าที่คำนวณภาษี               the VAT base of the others
//   ภาษีมูลค่าเพิ่ม                   Σ the invoices' VAT
//   จำนวนเงินรวมทั้งสิ้น              Σ the invoices' totals  (= the three rows above, to the satang)
//   หักลดหนี้                       Σ what their credit notes took off (only when there is one)
//   บวกเพิ่มหนี้                      Σ what their debit notes added (only when there is one; v64 — a debit note
//                                   is added to the ORIGINAL invoice, so it is collected on this very note)
//   หักรับชำระแล้ว                   what had been received before the note (only when there is some)
//   หักภาษี ณ ที่จ่ายทั้งสิ้น           withholding on the BILLED share of the services — or, on a note of typed
//                                   items (`lineWht`), each line's own rate on its share of the base
//   ยอดจ่าย                         what the note asks for, less the withholding
//
// Nothing here is a new rule — each figure is the invoice's own (computeTotals:
// VAT added on the base for exclusive prices, taken out of inclusive ones; an
// inclusive deposit comes off WITH its VAT, as on InvoicePaper), and the
// withholding is the payment dialog's suggestion (`suggestedWhtSatang`, half
// up at the satang, invoice by invoice) — so what the paper says is what the
// dialog would offer for paying the whole note. A note of typed items (owner, 2026-12-08) has a
// rate on EACH LINE instead: `lineWhtSatang` (billingRules.ts), the same function the editor shows.
import { lineWhtSatang } from "./billingRules";
import { lineAmountSatang } from "./money";
import { suggestedWhtSatang } from "./paymentRules";

/** One item of an invoice. The value is worked out as InvoicePaper does: qty × price less the line's discount. */
export interface PaperLineIn {
  lineType: string;
  name: string;
  qty: number;
  unit: string;
  unitPriceSatang: number;
  discountSatang: number;
  /** The line's own withholding rate (%) — only a note of typed items has one (see `PaperInvoiceIn.lineWht`); null / absent = none. */
  whtPercent?: number | null;
  /** Lines printed under the item's name, one each — its description (line breaks kept), then an invoice's serial numbers ("S/N: A1, A2"); absent / empty = none. */
  detailLines?: string[];
  /** The item's picture (an address): printed in a row of its own under the item (the quotation's paper) — absent / empty = none. */
  imageUrl?: string;
}

/** What the paper prints of a billed invoice: its own figures (BEFORE any credit note) and its items. */
export interface BillingInvoicePaper {
  priceMode: "exclusive" | "inclusive";
  vatRate: number;
  /** The bill-level discount, and the deposit deducted (before VAT) — as on the invoice. */
  discountSatang: number;
  depositSatang: number;
  /** The invoice's own figures, BEFORE any credit note. */
  vatBaseSatang: number;
  vatSatang: number;
  totalSatang: number;
  /** What its issued credit notes took off it, VAT included. */
  creditedSatang: number;
  /**
   * What its issued debit notes added to it, VAT included (v64) — absent = 0. On a billing note's paper it is what the paper
   * SHOWS of them (`paperDebitedSatang`): the debit notes issued after the note was made are not on it.
   */
  debitedSatang?: number;
  /**
   * The services before VAT the withholding is worked on, where it differs from the invoice's own (`PaperInvoiceIn.serviceBaseSatang`):
   * when the paper shows less debit than the invoice has now, the services are scaled to the paper's own net so the
   * withholding equals what the payment dialog offers. Absent = use the invoice's own.
   */
  serviceBaseSatang?: number;
  lines: PaperLineIn[];
}

/** A billed invoice, as the paper needs it. */
export interface PaperInvoiceIn extends BillingInvoicePaper {
  id: string;
  docNo: string | null;
  issueDate: string;
  /** What it owed when billed (a snapshot, `acc_billing_items.amountSatang`). */
  billedSatang: number;
  /** Its services before VAT, shrunk with its credit notes — the withholding base. */
  serviceBaseSatang: number;
  /**
   * True: each line carries its own withholding rate (a note of typed items) — the rows say it, the withholding
   * is worked out from them, and the customer's usual rate is NOT used. Absent / false: as ever — the customer's
   * rate on the services.
   */
  lineWht?: boolean;
}

export interface PaperRow {
  /** Running across the invoices. */
  number: number;
  name: string;
  qty: number;
  unit: string;
  unitPriceSatang: number;
  discountSatang: number;
  /** "7 %", or "-" for an invoice without VAT. */
  vatText: string;
  /** "{rate} %" for a service when the customer withholds, else "ไม่หัก" — on a note of typed items, the line's own rate. */
  whtText: string;
  valueSatang: number;
  /** Printed under the name, one per line — present only when the item has some. */
  detailLines?: string[];
  /** The item's picture, printed in a row of its own under the item — absent = none. */
  imageUrl?: string;
  /** The picture stands inside the item's row instead: right of the text, or under the name. Only the quotation's paper. */
  imagePosition?: "right" | "name";
  /** A smaller picture — absent = the full size. Only the quotation's paper. */
  imageSize?: "small" | "medium";
}

export interface PaperGroup {
  invoiceId: string;
  docNo: string | null;
  issueDate: string;
  /** Its prices include VAT. */
  inclusive: boolean;
  rows: PaperRow[];
}

export type PaperTotalKey =
  | "count"
  | "subtotal"
  | "discount"
  | "deposit"
  | "exempt"
  | "taxable"
  | "vat"
  | "grand"
  | "credited"
  | "debited"
  | "earlier"
  | "wht"
  | "payable"
  // The credit note's paper (adjustmentPaperTotals.ts): the document's value before, what it should be, the difference —
  // and "gap", an empty row that only keeps one line's height between them and รวมเป็นเงิน.
  | "original"
  | "correct"
  | "difference"
  | "gap";

export interface PaperTotalsRow {
  key: PaperTotalKey;
  label: string;
  amountSatang: number;
  /** The receipt's paper (receiptPaperTotals.ts): a row that says a TEXT ("1 รายการ") in the amount's place, and no บาท. */
  text?: string;
  /** The receipt's paper: the sample's light rule is drawn before this row. */
  ruleBefore?: boolean;
}

export interface BillingPaperFigures {
  groups: PaperGroup[];
  rows: PaperTotalsRow[];
  subtotalSatang: number;
  discountSatang: number;
  depositSatang: number;
  exemptSatang: number;
  taxableSatang: number;
  vatSatang: number;
  grandTotalSatang: number;
  creditedSatang: number;
  /** What the invoices' debit notes added (v64). */
  debitedSatang: number;
  /** Received before the note was made (the invoice's total less credit, plus debit, less what the note billed). */
  earlierSatang: number;
  whtSatang: number;
  payableSatang: number;
  /** Every invoice's prices include VAT — the paper says so once, as the invoice's does. */
  allInclusive: boolean;
}

/**
 * The debit notes a billing note's paper SHOWS of one invoice (v64, step 3.2b). A debit note issued after the note was made
 * must not be printed as "บวกเพิ่มหนี้" and then taken straight off again as "หักรับชำระแล้ว" — money nobody received. So
 * the paper shows the debit notes that existed when the note was made (`debitedBeforeSatang`) — or more, when the note
 * billed more than the invoice came to without them (an invoice put on the note by an edit after a debit note), so the
 * paper never asks for less than was billed. Never below 0, never above everything now debited.
 */
export function paperDebitedSatang(o: {
  totalSatang: number;
  creditedSatang: number;
  /** All its issued debit notes now. */
  debitedSatang: number;
  /** Those issued before the note was made. */
  debitedBeforeSatang: number;
  /** What the note billed for it. */
  billedSatang: number;
}): number {
  const billedBeyondInvoice = o.billedSatang - (o.totalSatang - o.creditedSatang);
  return Math.max(0, Math.min(o.debitedSatang, Math.max(o.debitedBeforeSatang, billedBeyondInvoice)));
}

/** A VAT rate in hundredths of a percent — the same reading as money.ts. */
const rateHundredths = (vatRate: number) => Math.round(Number(vatRate) * 100);

/** The deposit as the invoice's own paper shows it: with its VAT when the prices include it. */
function depositShownSatang(inv: PaperInvoiceIn): number {
  const deposit = Math.round(inv.depositSatang || 0);
  return inv.priceMode === "inclusive" ? Math.round((deposit * (10000 + rateHundredths(inv.vatRate))) / 10000) : deposit;
}

/** รวมเป็นเงิน of one invoice: its items' values — or, with none to list, what its own figures say. */
function subtotalOf(inv: PaperInvoiceIn): number {
  if (inv.lines.length > 0) return inv.lines.reduce((sum, l) => sum + lineAmountSatang(l), 0);
  const discount = Math.round(inv.discountSatang || 0);
  return (inv.priceMode === "inclusive" ? inv.totalSatang : inv.vatBaseSatang) + discount + depositShownSatang(inv);
}

/** A line's own rate as the paper says it: "3 %", "1.5 %", or ไม่หัก. */
const lineWhtText = (whtPercent: number | null | undefined) => (Number(whtPercent) > 0 ? `${Number(whtPercent)} %` : "ไม่หัก");

/** `whtPercent` is the customer's usual rate (0 = none withheld) — for the invoices without `lineWht`. */
export function billingPaperFigures(invoices: readonly PaperInvoiceIn[], whtPercent: number): BillingPaperFigures {
  const rate = Number(whtPercent) > 0 ? Number(whtPercent) : 0;
  let number = 0;
  const groups: PaperGroup[] = invoices.map((inv) => ({
    invoiceId: inv.id,
    docNo: inv.docNo,
    issueDate: inv.issueDate,
    inclusive: inv.priceMode === "inclusive",
    rows: inv.lines.map((l) => ({
      number: ++number,
      name: l.name,
      qty: l.qty,
      unit: l.unit,
      unitPriceSatang: l.unitPriceSatang,
      discountSatang: l.discountSatang,
      vatText: inv.vatRate > 0 ? `${inv.vatRate} %` : "-",
      whtText: inv.lineWht ? lineWhtText(l.whtPercent) : l.lineType === "service" && rate > 0 ? `${rate} %` : "ไม่หัก",
      valueSatang: lineAmountSatang(l),
      ...(l.detailLines && l.detailLines.length > 0 ? { detailLines: [...l.detailLines] } : {}),
      // An address of blanks is no picture; one with blanks around it is kept without them.
      ...(typeof l.imageUrl === "string" && l.imageUrl.trim() !== "" ? { imageUrl: l.imageUrl.trim() } : {}),
    })),
  }));

  let subtotalSatang = 0;
  let discountSatang = 0;
  let depositSatang = 0;
  let exemptSatang = 0;
  let taxableSatang = 0;
  let vatSatang = 0;
  let grandTotalSatang = 0;
  let creditedSatang = 0;
  let debitedSatang = 0;
  let earlierSatang = 0;
  let whtSatang = 0;
  let payableSatang = 0;
  for (const inv of invoices) {
    subtotalSatang += subtotalOf(inv);
    discountSatang += Math.round(inv.discountSatang || 0);
    depositSatang += depositShownSatang(inv);
    if (inv.vatRate > 0) taxableSatang += inv.vatBaseSatang;
    else exemptSatang += inv.vatBaseSatang;
    vatSatang += inv.vatSatang;
    grandTotalSatang += inv.totalSatang;
    creditedSatang += inv.creditedSatang;
    const debited = inv.debitedSatang ?? 0;
    debitedSatang += debited;
    // What it owes by its own figures now (its total less its credit notes, plus its debit notes).
    // A credit note made AFTER the note was billed can leave this below what was billed: the
    // paper then asks for what is owed now, not a larger, stale amount — so no row is ever negative.
    const net = inv.totalSatang - inv.creditedSatang + debited;
    const billed = Math.max(0, Math.min(inv.billedSatang, net));
    earlierSatang += net - billed;
    payableSatang += billed;
    whtSatang += inv.lineWht
      ? lineWhtSatang(inv.lines.map((l) => ({ amountSatang: lineAmountSatang(l), whtPercent: Number(l.whtPercent) || 0 })), inv.vatBaseSatang, billed, net)
      : suggestedWhtSatang(billed, net, inv.serviceBaseSatang, rate);
  }
  payableSatang -= whtSatang;

  const allInclusive = invoices.length > 0 && invoices.every((i) => i.priceMode === "inclusive");
  const rows: PaperTotalsRow[] = [{ key: "subtotal", label: "รวมเป็นเงิน", amountSatang: subtotalSatang }];
  if (discountSatang > 0) rows.push({ key: "discount", label: "หักส่วนลด", amountSatang: discountSatang });
  if (depositSatang > 0) rows.push({ key: "deposit", label: allInclusive ? "หักเงินมัดจำ (รวม VAT)" : "หักเงินมัดจำ", amountSatang: depositSatang });
  rows.push(
    { key: "exempt", label: "มูลค่าที่ไม่มี/ยกเว้นภาษี", amountSatang: exemptSatang },
    { key: "taxable", label: "มูลค่าที่คำนวณภาษี", amountSatang: taxableSatang },
    { key: "vat", label: "ภาษีมูลค่าเพิ่ม", amountSatang: vatSatang },
    { key: "grand", label: "จำนวนเงินรวมทั้งสิ้น", amountSatang: grandTotalSatang }
  );
  if (creditedSatang > 0) rows.push({ key: "credited", label: "หักลดหนี้", amountSatang: creditedSatang });
  if (debitedSatang > 0) rows.push({ key: "debited", label: "บวกเพิ่มหนี้", amountSatang: debitedSatang });
  if (earlierSatang > 0) rows.push({ key: "earlier", label: "หักรับชำระแล้ว", amountSatang: earlierSatang });
  rows.push({ key: "wht", label: "หักภาษี ณ ที่จ่ายทั้งสิ้น", amountSatang: whtSatang }, { key: "payable", label: "ยอดจ่าย", amountSatang: payableSatang });

  return { groups, rows, subtotalSatang, discountSatang, depositSatang, exemptSatang, taxableSatang, vatSatang, grandTotalSatang, creditedSatang, debitedSatang, earlierSatang, whtSatang, payableSatang, allInclusive };
}
