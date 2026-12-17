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
// ยอดจ่าย). The PO's own arithmetic (`computeQuoteTotals`, with its `totalsVersion`) prints unchanged. หมายเหตุ is the PO's note only — the payment
// and delivery terms were never printed on the old paper and still are not. The foot carries TWO signature blocks, each with its date box: ผู้ขาย
// (the supplier signs by hand) and ผู้อนุมัติ (ours — the approver's picture over the line, only with an approver name). It prints no name.
import type { SheetPaperRow, SheetPaperProps, SheetPaperSignature } from "../accounting/SheetPaper";
import type { BillingPaperFigures, PaperRow, PaperTotalsRow } from "../lib/accounting/billingPaperTotals";
import type { SellerProfile } from "../lib/accounting/types";
import { formatSlashDate } from "../lib/dateFormat";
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

  // ── The second group: the supplier's contact, each row only when filled. The contact's name is PRINTED with คุณ in front (`withKhun`) —
  // display only, the PO keeps the name as typed.
  const detailsAfter: SheetPaperRow[] = [];
  const contact = withKhun(text(po.supplierContact));
  if (contact) detailsAfter.push({ label: "ผู้ติดต่อ", value: contact });
  const phone = formatPhone(text(po.supplierPhone));
  if (phone) detailsAfter.push({ label: "เบอร์โทร", value: phone });
  const email = text(po.supplierEmail);
  if (email) detailsAfter.push({ label: "อีเมล", value: email });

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

  // ── หมายเหตุ: the PO's note only, as typed.
  const note = typeof po.note === "string" && po.note.trim() !== "" ? po.note : "";

  // ── The foot: the supplier signs by hand; ours carries the approver's picture — only with an approver name AND an address that is a
  // signature picture (`signatureOf`: a saved PO is client data, and this is a paper that goes to a supplier).
  const picture = text(po.approverName) ? signatureOf({ signatureUrl: po.approverSignatureUrl }) : undefined;
  const signatures: PoPaperParts["signatures"] = [
    { party: `ในนาม ${supplierName}`, role: "ผู้ขาย" },
    { party: `ในนาม ${COMPANY.name}`, role: "ผู้อนุมัติ", ...(picture ? { imageUrl: picture } : {}) },
  ];

  return { details, detailsAfter, seller, buyer, figures, note, signatures };
}
