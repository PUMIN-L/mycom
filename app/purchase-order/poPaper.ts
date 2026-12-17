// The purchase order as its paper prints it (laid out from the owner's FlowAccount purchase-order sample, 2026-12-17) — pure, so every rule
// is pinned by a unit test instead of being read off a rendered page. `PurchaseOrderPaper.tsx` hands these parts to the shared SheetPaper;
// this file only decides WHAT is printed, never how it is drawn.
//
// What the owner decided: the paper is PINK (#E72168), the new PROFINLAB logo stands ABOVE our name, there is no triangle, and the approver is
// picked from the salespeople — their picture is the signature over ผู้อนุมัติ. It is ONE paper (no ต้นฉบับ / สำเนา) and all Thai. The ruled box
// holds เลขที่, วันที่, กำหนดรับสินค้า (the day WE want the goods — not the sample's ครบกำหนด, which a supplier could read as a payment due date)
// and ผู้สั่งซื้อ; under it, with no rules, the supplier's ผู้ติดต่อ (printed with คุณ — display only), เบอร์โทร and อีเมล, each only when filled.
// The supplier's block is labelled ผู้จำหน่าย and holds the company, address and tax id (the contact is in the second group, as in the sample).
// Our tax id is the fixed `COMPANY.taxId`, never the PO's own `companyTaxId` (the same company number — the owner fixed it for the quotation on
// 2026-12-15); our address and phone are the company profile's. The items' table has the accounting papers' full eight columns; the totals are
// theirs too (รวมเป็นเงิน, หักส่วนลด, มูลค่าที่ไม่มี/ยกเว้นภาษี, มูลค่าที่คำนวณภาษี, ภาษีมูลค่าเพิ่ม, จำนวนเงินรวมทั้งสิ้น, หักภาษี ณ ที่จ่ายทั้งสิ้น,
// ยอดจ่าย). The PO's own arithmetic (`computeQuoteTotals`, with its `totalsVersion`) prints unchanged. หมายเหตุ holds, one line each and only
// when filled, เงื่อนไขการชำระเงิน (the payment terms), เงื่อนไขการส่งมอบ (the delivery terms) and then the PO's own note — the owner decided on
// 2026-12-17 to print the terms (the old paper never did), so the block is there when any of the three is filled. The foot carries TWO signature blocks, each with its date box: ผู้ขาย
// (the supplier signs by hand) and ผู้อนุมัติ (ours — the approver's picture over the line, only with an approver name). It prints no name.
// The approver's date box carries the typed วันที่อนุมัติ (`approvedDate`, step P.1) as dd/mm/yyyy — only when it is a real yyyy-mm-dd, and whether or
// not an approver is picked; the supplier's date box is always left to be written by hand.
//
// `poPaperJump` is the other half of the paper for the editor (step P.1): where a click on each part leads (the `jump` of SheetPaper) — the
// supplier's block, each row of the details, each item's row, the totals, the note, each signature block and the approver's date box. It
// lives here, pure, so that it can never drift from `poPaperParts`: the rows under the box are decided ONCE (`afterRows`) and both read them.
import type { SheetPaperJump, SheetPaperRow, SheetPaperProps, SheetPaperSignature } from "../accounting/SheetPaper";
import type { BillingPaperFigures, PaperRow, PaperTotalsRow } from "../lib/accounting/billingPaperTotals";
import type { SellerProfile } from "../lib/accounting/types";
import { formatSlashDate, isValidDateString } from "../lib/dateFormat";
import { withKhun } from "../lib/personName";
import { computeQuoteTotals, round2 } from "../lib/quotationTotals";
import { formatPhone } from "../quotation/formatPhone";
import { COMPANY } from "../quotation/quoteCompany";
import { signatureOf } from "../quotation/signatures";
import type { PoItem, PoState } from "./poTypes";

/** What the sheet prints for a value there is not. */
const NONE = "—";

/** The head office's branch code — the sample prints "(สำนักงานใหญ่)" after our name. */
const HEAD_OFFICE = "00000";

/** A saved PO is client JSON of any age: a text field may be missing or not a string. That reads as empty. Always trimmed. */
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/**
 * A baht figure as satang. `round2` first — the very rounding the stored totals use — so the paper shows the satang the stored total has: a bare
 * `Math.round(1.005 * 100)` is 100, where `round2(1.005)` is 1.01.
 */
const satang = (baht: number): number => Math.round(round2(baht) * 100);

/** An address tidied as the quotation's paper does: runs of blanks (a no-break space too) → one space, each line trimmed, empty lines dropped. */
const tidyAddress = (address: string): string =>
  address
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(/[ \t\u00a0]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");

/** One row of the second group under the box, and the form field a click on it leads to. */
interface AfterRow {
  row: SheetPaperRow;
  target: string;
}

/**
 * The second group under the ruled box — the supplier's contact, each row only when filled — decided in ONE place, because the paper's rows
 * (`poPaperParts`) and where each leads (`poPaperJump`) must always be the same length, in the same order, under the same conditions. The
 * contact's name is PRINTED with คุณ in front (`withKhun`) — display only, the PO keeps the name as typed.
 */
function afterRows(po: PoState): AfterRow[] {
  const rows: AfterRow[] = [];
  const contact = withKhun(text(po.supplierContact));
  if (contact) rows.push({ row: { label: "ผู้ติดต่อ", value: contact }, target: "supplierContact" });
  const phone = formatPhone(text(po.supplierPhone));
  if (phone) rows.push({ row: { label: "เบอร์โทร", value: phone }, target: "supplierPhone" });
  const email = text(po.supplierEmail);
  if (email) rows.push({ row: { label: "อีเมล", value: email }, target: "supplierEmail" });
  return rows;
}

export interface PoPaperParts {
  /** The ruled box under the title. */
  details: SheetPaperRow[];
  /** The rows UNDER the box, with no rules (the supplier's contact) — empty when none is filled. */
  detailsAfter: SheetPaperRow[];
  /** Our block. */
  seller: SellerProfile;
  /** The supplier's block. */
  buyer: SheetPaperProps["buyer"];
  /** The items and the totals. */
  figures: BillingPaperFigures;
  /** หมายเหตุ — "" when there is nothing to say. */
  note: string;
  /** [the supplier's, ours] — always two. */
  signatures: readonly [SheetPaperSignature, SheetPaperSignature];
}

/** What the paper needs from the company profile (the page loads it): our address and phone. */
export interface PoPaperProfile {
  address: string;
  phone: string;
}

export function poPaperParts(po: PoState, profile: PoPaperProfile): PoPaperParts {
  const supplierName = text(po.supplierCompany) || NONE;

  // ── The ruled box.
  const details: SheetPaperRow[] = [
    { label: "เลขที่", value: text(po.docNo) || NONE },
    { label: "วันที่", value: formatSlashDate(text(po.docDate)) || NONE },
    { label: "กำหนดรับสินค้า", value: formatSlashDate(text(po.deliveryDate)) || NONE },
    { label: "ผู้สั่งซื้อ", value: text(po.issuedBy) || NONE },
  ];

  // ── The second group: the supplier's contact, each row only when filled (see `afterRows`).
  const detailsAfter: SheetPaperRow[] = afterRows(po).map((r) => r.row);

  // ── Our block: the profile's address (tidied), else the company's own; the tax id ALWAYS the fixed one.
  const seller: SellerProfile = {
    name: COMPANY.name,
    address: tidyAddress(text(profile?.address)) || tidyAddress(COMPANY.address),
    taxId: COMPANY.taxId,
    branchCode: HEAD_OFFICE,
    phone: formatPhone(text(profile?.phone)),
    email: "",
  };

  // ── The supplier's block. The contact is not here (it is in the second group); the tax id is as typed.
  const buyer: SheetPaperProps["buyer"] = {
    name: supplierName,
    address: text(po.supplierAddress),
    taxId: text(po.supplierTaxId),
    branch: "",
  };

  // ── The figures, from the PO's own arithmetic.
  const items: unknown[] = Array.isArray(po.items) ? po.items : [];
  const totals = computeQuoteTotals({
    items: items as PoItem[],
    discount: po.discount,
    discountType: po.discountType,
    vatEnabled: po.vatEnabled,
    totalsVersion: po.totalsVersion,
  });
  const rows: PaperRow[] = items.map((entry, i) => {
    // An entry of the list that is not an item is an empty one.
    const item: Partial<PoItem> = entry !== null && typeof entry === "object" ? (entry as Partial<PoItem>) : {};
    const line = totals.lines[i];
    const description = typeof item.description === "string" ? item.description : "";
    return {
      number: i + 1,
      // A line with no name prints "-", as the quotation's sheet does.
      name: text(item.name) || "-",
      qty: Number(item.qty) || 0,
      unit: text(item.unit),
      unitPriceSatang: satang(Number(item.unitPrice) || 0),
      discountSatang: satang(line.discountValue),
      vatText: po.vatEnabled ? "7 %" : "-",
      whtText: "ไม่หัก",
      valueSatang: satang(line.netAmount),
      // The description under the name, its own line breaks kept; a blank one is none.
      ...(description.trim() !== "" ? { detailLines: [description] } : {}),
    };
  });

  const subtotalSatang = satang(totals.afterLineDiscounts);
  const discountSatang = satang(totals.discountValue);
  const baseSatang = satang(totals.afterDiscount);
  const vatSatang = satang(totals.vat);
  const grandTotalSatang = satang(totals.grandTotal);
  // With VAT the base is the taxable value; without it, the exempt one.
  const exemptSatang = po.vatEnabled ? 0 : baseSatang;
  const taxableSatang = po.vatEnabled ? baseSatang : 0;

  const totalRows: PaperTotalsRow[] = [{ key: "subtotal", label: "รวมเป็นเงิน", amountSatang: subtotalSatang }];
  // A bill discount that takes nothing off has no row; one in percent says how many (the percent the arithmetic used: 0 to 100).
  if (discountSatang > 0) {
    const percent = Math.min(Math.max(Number(po.discount) || 0, 0), 100);
    totalRows.push({ key: "discount", label: po.discountType === "percent" ? `หักส่วนลด ${percent}%` : "หักส่วนลด", amountSatang: discountSatang });
  }
  totalRows.push(
    { key: "exempt", label: "มูลค่าที่ไม่มี/ยกเว้นภาษี", amountSatang: exemptSatang },
    { key: "taxable", label: "มูลค่าที่คำนวณภาษี", amountSatang: taxableSatang },
    { key: "vat", label: "ภาษีมูลค่าเพิ่ม", amountSatang: vatSatang },
    { key: "grand", label: "จำนวนเงินรวมทั้งสิ้น", amountSatang: grandTotalSatang },
    // Nothing is withheld on a purchase order: the amount to pay is the total.
    { key: "wht", label: "หักภาษี ณ ที่จ่ายทั้งสิ้น", amountSatang: 0 },
    { key: "payable", label: "ยอดจ่าย", amountSatang: grandTotalSatang },
  );

  const figures: BillingPaperFigures = {
    // ONE group, so the sheet puts no sub-heading above the items.
    groups: [{ invoiceId: text(po.id) || "purchase-order", docNo: null, issueDate: text(po.docDate), inclusive: false, rows }],
    rows: totalRows,
    subtotalSatang,
    discountSatang,
    depositSatang: 0,
    exemptSatang,
    taxableSatang,
    vatSatang,
    grandTotalSatang,
    creditedSatang: 0,
    debitedSatang: 0,
    earlierSatang: 0,
    whtSatang: 0,
    payableSatang: grandTotalSatang,
    allInclusive: false,
  };

  // ── หมายเหตุ: the payment terms and the delivery terms (each a line with its label, only when filled — trimmed, the words after the label as
  // typed), then the PO's own note as typed, its line breaks kept. All three blank = "" = no block.
  const paymentTerms = text(po.paymentTerms);
  const deliveryTerms = text(po.deliveryTerms);
  const noteLines = [
    ...(paymentTerms ? [`เงื่อนไขการชำระเงิน: ${paymentTerms}`] : []),
    ...(deliveryTerms ? [`เงื่อนไขการส่งมอบ: ${deliveryTerms}`] : []),
    ...(typeof po.note === "string" && po.note.trim() !== "" ? [po.note] : []),
  ];
  const note = noteLines.join("\n");

  // ── The foot: the supplier signs by hand; ours carries the approver's picture — only with an approver name AND an address that is a
  // signature picture (`signatureOf`: a saved PO is client data, and this is a paper that goes to a supplier).
  const picture = text(po.approverName) ? signatureOf({ signatureUrl: po.approverSignatureUrl }) : undefined;
  // The typed วันที่อนุมัติ goes on OUR date line as dd/mm/yyyy — only a real yyyy-mm-dd (anything else, or nothing, leaves the line to be written
  // by hand and the key out), picked approver or not. The supplier's date line is never filled.
  const approvedDate = text(po.approvedDate);
  const signatures: PoPaperParts["signatures"] = [
    { party: `ในนาม ${supplierName}`, role: "ผู้ขาย" },
    {
      party: `ในนาม ${COMPANY.name}`,
      role: "ผู้อนุมัติ",
      ...(picture ? { imageUrl: picture } : {}),
      ...(isValidDateString(approvedDate) ? { dateText: formatSlashDate(approvedDate) } : {}),
    },
  ];

  return { details, detailsAfter, seller, buyer, figures, note, signatures };
}

/**
 * Where a click on each part of the paper leads in the editor (the `jump` of SheetPaper; the page's own `jumpTo` knows the targets), so the
 * owner clicks what is printed and lands in the field that makes it. The parts, in the order the paper has them:
 *  - the supplier's block → "supplier";
 *  - the four rows of the ruled box → docNo, docDate, deliveryDate, issuedBy (the same order as `details`);
 *  - the rows under the box → one target per row `poPaperParts` puts there (contact, phone, e-mail), in the same order and under the same
 *    conditions — both read `afterRows`;
 *  - the items' head → "items"; each item's row, by the number the paper gives it (`i + 1`), → `item:<id>` — an entry whose id is not a
 *    non-empty text (an old or damaged PO) has none;
 *  - the totals → "totals", หมายเหตุ → "note";
 *  - the two signature blocks → "supplier", "approver"; the approver's DATE box → "approvedDate" (the supplier's has none of its own).
 * No `logo`: a PO's logo is fixed.
 */
export function poPaperJump(po: PoState): SheetPaperJump {
  const rows: Record<number, string> = {};
  if (Array.isArray(po.items)) {
    (po.items as unknown[]).forEach((entry, i) => {
      const id = entry !== null && typeof entry === "object" ? (entry as Partial<PoItem>).id : undefined;
      if (typeof id === "string" && id !== "") rows[i + 1] = `item:${id}`;
    });
  }
  return {
    buyer: "supplier",
    details: ["docNo", "docDate", "deliveryDate", "issuedBy"],
    detailsAfter: afterRows(po).map((r) => r.target),
    items: "items",
    rows,
    totals: "totals",
    note: "note",
    signatures: ["supplier", "approver"],
    signatureDates: [undefined, "approvedDate"],
  };
}
