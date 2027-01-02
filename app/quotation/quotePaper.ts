// The quotation as its paper prints it (laid out from the owner's FlowAccount quotation sample, 2026-12-11) — pure, so every rule is
// pinned by a unit test instead of being read off a rendered page. `QuotationPaper.tsx` hands these parts to the shared
// SheetPaper; this file only decides WHAT is printed, never how it is drawn.
//
// What the owner decided: the paper prints both เครดิต and ยืนราคา; our salesperson's phone and e-mail and the customer's phone
// and e-mail stay on it; the conditions and the note go under หมายเหตุ only when filled; nothing is in English (the owner
// dropped "QUOTATION" and the company's English name); "ในนาม …" names the customer's COMPANY — the contact when there is none
// (the "ไม่มีบริษัท" tick). The contact's name always prints with คุณ in front (`withKhun`, the owner, 2026-12-16) — display only. The items' table has NO ภาษี and NO หัก ณ ที่จ่าย column and the totals NO มูลค่าที่ไม่มี/ยกเว้นภาษี,
// มูลค่าที่คำนวณภาษี or หักภาษี ณ ที่จ่ายทั้งสิ้น row (the owner, 2026-12-15): VAT is worked out only at the end, in ภาษีมูลค่าเพิ่ม and
// the total, whose row names its rate ("ภาษีมูลค่าเพิ่ม 7%", the owner, 2026-12-15) when VAT is on. The ยืนราคา row names the day it
// runs to ("30 วัน (ถึงวันที่ 14/01/2027)", the owner, 2026-12-15) when the quotation has a real date. Our tax id is the fixed
// `COMPANY.taxId`, never the quotation's own. The quotation's own arithmetic (`computeQuoteTotals`, with its `totalsVersion`) prints unchanged. The foot carries THREE signature blocks in one row (step
// 5.2): ผู้สั่งซื้อสินค้า (the customer signs by hand), ผู้เสนอราคา (the quotation's salesperson) and ผู้อนุมัติ (our approver) —
// the last two ONE sign box each — their picture over the line, then their name and the role; no date (the owner took it off).
import type { SheetPaperJump, SheetPaperProps, SheetPaperRow, SheetPaperSignature } from "../accounting/SheetPaper";
import type { BillingPaperFigures, PaperRow, PaperTotalsRow } from "../lib/accounting/billingPaperTotals";
import type { SellerProfile } from "../lib/accounting/types";
import { addDaysToDateString, formatSlashDate, isValidDateString } from "../lib/dateFormat";
import { withKhun } from "../lib/personName";
import { VAT_RATE, computeQuoteTotals, round2 } from "../lib/quotationTotals";
import { COMPANY } from "./quoteCompany";
import { formatPhone } from "./formatPhone";
import { pictureLayoutOf } from "./itemPicture";
import { quoteNoteText } from "./quoteNote";
import type { QuoteState } from "./quoteTypes";
import { signatureOf } from "./signatures";

/** What the sheet prints for a value there is not. */
const NONE = "—";

/** The head office's branch code — the sample prints "(สำนักงานใหญ่)" after our name. */
const HEAD_OFFICE = "00000";

/** A saved quotation of an older shape may lack a text field altogether: that reads as empty. Always trimmed. */
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/**
 * A baht figure as satang. `round2` first — the very rounding the stored totals use — so the paper shows the satang the
 * stored total has: a bare `Math.round(1.005 * 100)` is 100, where `round2(1.005)` is 1.01.
 */
const satang = (baht: number): number => Math.round(round2(baht) * 100);

/**
 * The VAT rate as the paper writes it, from the very constant the arithmetic multiplies by: 0.07 → "7", 0.075 → "7.5". Rounded
 * first — `0.07 * 100` is 7.000000000000001 in JavaScript — so no floating-point tail reaches the paper.
 */
const ratePercent = (rate: number): string => String(Number((rate * 100).toFixed(2)));

/** "30 วัน" for a number of days from 0 up; anything else (an old quotation has no เครดิต) is —. */
const daysText = (days: unknown): string => (typeof days === "number" && Number.isFinite(days) && days >= 0 ? `${days} วัน` : NONE);

/**
 * ยืนราคา: "30 วัน", and — when the quotation has a real date and a whole number of days from 0 up — the day the price holds to
 * written after it: "30 วัน (ถึงวันที่ 14/01/2027)" (the owner, 2026-12-15). The day is the quotation's date + that many calendar
 * days (`addDaysToDateString`), printed as the วันที่ row prints a date (dd/mm/yyyy). No usable date, or days that are not a whole
 * number (half a day would only be a guess), or so many days that the year would not have four digits: exactly `daysText`, with no
 * date and no brackets. Only this row: เครดิต does not run from the quotation's date but from the delivery or the invoice.
 */
const validityText = (docDate: unknown, validDays: unknown): string => {
  const days = daysText(validDays);
  const start = text(docDate);
  if (days === NONE || !isValidDateString(start) || !Number.isInteger(validDays)) return days;
  const end = addDaysToDateString(start, validDays as number);
  // A year past 9999 (or before 1000) would not be a dd/mm/yyyy date at all.
  return /^\d{4}-\d{2}-\d{2}$/.test(end) ? `${days} (ถึงวันที่ ${formatSlashDate(end)})` : days;
};

export interface QuotePaperParts {
  /** The ruled box under the title. */
  details: SheetPaperRow[];
  /** Our block. */
  seller: SellerProfile;
  /** The customer's block. */
  buyer: SheetPaperProps["buyer"];
  /** The items and the totals. */
  figures: BillingPaperFigures;
  /** หมายเหตุ — "" when there is nothing to say. */
  note: string;
  /** [the customer's, the salesperson's, the approver's] — always three. */
  signatures: readonly [SheetPaperSignature, SheetPaperSignature, SheetPaperSignature];
}

export function quotePaperParts(q: QuoteState): QuotePaperParts {
  // The customer: the company, or the contact's name when there is no company (nothing typed, or the "ไม่มีบริษัท" tick —
  // a company still typed behind a ticked box is not printed).
  const company = q.noCompany === true ? "" : text(q.customerCompany);
  const contact = text(q.customerContact);

  // ── The ruled box: the salesperson's phone and e-mail are rows only when filled.
  const details: SheetPaperRow[] = [
    { label: "เลขที่", value: text(q.docNo) || NONE },
    { label: "วันที่", value: formatSlashDate(text(q.docDate)) || NONE },
    { label: "เครดิต", value: daysText(q.creditDays) },
    { label: "ยืนราคา", value: validityText(q.docDate, q.validDays) },
    { label: "ผู้ขาย", value: text(q.sellerName) || NONE },
  ];
  const sellerPhone = formatPhone(text(q.sellerPhone));
  if (sellerPhone) details.push({ label: "โทร.", value: sellerPhone });
  const sellerEmail = text(q.sellerEmail);
  if (sellerEmail) details.push({ label: "อีเมล", value: sellerEmail });

  // ── Our block. The address keeps the line break it is stored with (the owner, 2026-12-15: the quotation breaks BEFORE
  // ตำบล, so "ตำบล บางเขน" opens the second line). The sheet leaves an address that has a break of its own above the
  // district as it is, so this paper no longer breaks before อำเภอ — the accounting papers still do. Only the white space
  // inside each line is tidied (runs of blanks → one space, each line trimmed, empty lines dropped). Never the English name.
  // The tax id is ALWAYS the fixed `COMPANY.taxId` (the owner, 2026-12-15) — every quotation, old ones too; the quotation's own
  // `companyTaxId` (blank on a new one, anything on an old one) is not read. The phone and e-mail still come from the quotation.
  const seller: SellerProfile = {
    name: COMPANY.name,
    address: COMPANY.address
      .split(/\r\n|\r|\n/)
      .map((line) => line.replace(/[ \t\u00a0]+/g, " ").trim())
      .filter(Boolean)
      .join("\n"),
    taxId: COMPANY.taxId,
    branchCode: HEAD_OFFICE,
    phone: text(q.companyPhone),
    email: text(q.companyEmail),
  };

  // ── The customer's block: "ผู้ติดต่อ …" under the company's name (only when there are both), "โทร. … · …" at the end. A
  // quotation keeps no customer tax id, so the tax id and the branch are empty.
  const customerPhone = formatPhone(text(q.customerPhone));
  const customerEmail = text(q.customerEmail);
  const lastLine = [customerPhone && `โทร. ${customerPhone}`, customerEmail].filter(Boolean).join(" · ");
  // The contact's name is PRINTED with คุณ in front (`withKhun`, the owner 2026-12-16) — as the customer's name when there is no company,
  // on the ผู้ติดต่อ line and in "ในนาม …"; only the paper, the quotation keeps the name as typed. A company's name never gets it.
  const contactPrinted = withKhun(contact);
  const buyer: SheetPaperProps["buyer"] = {
    name: company || contactPrinted,
    address: text(q.customerAddress),
    taxId: "",
    branch: "",
    ...(company && contact ? { linesAfterName: [`ผู้ติดต่อ ${contactPrinted}`] } : {}),
    ...(lastLine ? { linesAtEnd: [lastLine] } : {}),
  };

  // ── The figures, from the quotation's own arithmetic.
  const items = Array.isArray(q.items) ? q.items : [];
  const totals = computeQuoteTotals({
    items,
    discount: q.discount,
    discountType: q.discountType,
    vatEnabled: q.vatEnabled,
    totalsVersion: q.totalsVersion,
  });
  const rows: PaperRow[] = items.map((item, i) => {
    const line = totals.lines[i];
    const description = typeof item.description === "string" ? item.description : "";
    const picture = text(item.imageUrl);
    const layout = pictureLayoutOf(item);
    return {
      number: i + 1,
      // A line with no name prints "-", as today's sheet does.
      name: text(item.name) || "-",
      qty: Number(item.qty) || 0,
      unit: text(item.unit),
      unitPriceSatang: satang(Number(item.unitPrice) || 0),
      discountSatang: satang(line.discountValue),
      // The sheet draws no ภาษี / หัก ณ ที่จ่าย column for this paper (`taxColumns={false}`); the texts only fill what the row type asks for.
      vatText: q.vatEnabled ? "7 %" : "-",
      whtText: "ไม่หัก",
      valueSatang: satang(line.netAmount),
      // The description under the name, its own line breaks kept; a blank one is none. Likewise the picture's address.
      ...(description.trim() !== "" ? { detailLines: [description] } : {}),
      ...(picture !== "" ? { imageUrl: picture } : {}),
      // Only what differs from the picture as it always printed (under the spec, large), so an old quotation's parts do not change.
      ...(picture !== "" && layout.position !== "below" ? { imagePosition: layout.position } : {}),
      ...(picture !== "" && layout.size !== "large" ? { imageSize: layout.size } : {}),
    };
  });

  const subtotalSatang = satang(totals.afterLineDiscounts);
  const discountSatang = satang(totals.discountValue);
  const baseSatang = satang(totals.afterDiscount);
  const vatSatang = satang(totals.vat);
  const grandTotalSatang = satang(totals.grandTotal);
  // The base is worked out as ever (with VAT the taxable value, without it the exempt one) — `figures` still carries both — but the
  // paper prints neither as a row (the owner, 2026-12-15): only รวมเป็นเงิน, the discount, the VAT, the total and the amount to pay.
  const exemptSatang = q.vatEnabled ? 0 : baseSatang;
  const taxableSatang = q.vatEnabled ? baseSatang : 0;

  const totalRows: PaperTotalsRow[] = [{ key: "subtotal", label: "รวมเป็นเงิน", amountSatang: subtotalSatang }];
  // A bill discount that takes nothing off has no row; one in percent says how many.
  if (discountSatang > 0) {
    totalRows.push({ key: "discount", label: q.discountType === "percent" ? `หักส่วนลด ${q.discount}%` : "หักส่วนลด", amountSatang: discountSatang });
  }
  // The VAT row names its rate — "ภาษีมูลค่าเพิ่ม 7%" (the owner, 2026-12-15) — built from VAT_RATE so the label and the arithmetic can never
  // disagree. With VAT off the row stays (0.00) but no rate is charged, so it says no rate. Only the quotation: the accounting papers' row is as ever.
  totalRows.push(
    { key: "vat", label: q.vatEnabled ? `ภาษีมูลค่าเพิ่ม ${ratePercent(VAT_RATE)}%` : "ภาษีมูลค่าเพิ่ม", amountSatang: vatSatang },
    { key: "grand", label: "จำนวนเงินรวมทั้งสิ้น", amountSatang: grandTotalSatang },
    // Nothing is withheld on a quotation: the amount to pay is the total.
    { key: "payable", label: "ยอดจ่าย", amountSatang: grandTotalSatang },
  );

  const figures: BillingPaperFigures = {
    // ONE group, so the sheet puts no sub-heading above the items.
    groups: [{ invoiceId: q.id || "quotation", docNo: null, issueDate: q.docDate, inclusive: false, rows }],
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

  // ── หมายเหตุ: the conditions that have text, one bullet each; then — after an EMPTY line — the note. Each part only when filled.
  // `quoteNoteText` is the one place that decides this (the summary bar's warning reads it too), "" when there is nothing to say.
  const note = quoteNoteText(q);

  return {
    details,
    seller,
    buyer,
    figures,
    note,
    signatures: signatureBlocks(q, `ในนาม ${company || contactPrinted || NONE}`),
  };
}

/**
 * The three signature blocks of the foot (step 5.2), left to right:
 *  1. ผู้สั่งซื้อสินค้า — "ในนาม <customer>"; the customer signs by hand, so only a row of dots to write the name in. It keeps its date box
 *     (a blank line for the customer to date).
 *  2. ผู้เสนอราคา — no "ในนาม" line (the salesperson is the person, not a company); their picture (unless the tick
 *     "ไม่แสดงลายเซ็นผู้เสนอราคา" is on) and their name.
 *  3. ผู้อนุมัติ — "ในนาม <our company>"; the approver's picture and name. Nobody picked: the name row to sign by hand.
 * Blocks 2 and 3 have NO date box (`dateBox: false`) and no date text — the owner took the date off them (2026-12-13); the quotation's
 * date is in the วันที่ row of the ruled box. A person with no picture still prints the name (the line above is left empty); a picture
 * with no approver name does not print. Only an address that passes `isSignatureUrl` is ever printed — a saved document is client
 * data, and this is a paper that goes to a customer.
 */
function signatureBlocks(q: QuoteState, customerParty: string): QuotePaperParts["signatures"] {
  const sellerName = text(q.sellerName);
  const sellerPicture = q.hideSellerSignature === true ? undefined : signatureOf({ signatureUrl: q.sellerSignatureUrl });
  const seller: SheetPaperSignature = {
    party: "",
    role: "ผู้เสนอราคา",
    ...(sellerName ? { name: sellerName } : { nameRow: true }),
    ...(sellerPicture ? { imageUrl: sellerPicture } : {}),
    dateBox: false,
  };

  const approverName = text(q.approverName);
  const approverPicture = signatureOf({ signatureUrl: q.approverSignatureUrl });
  const approver: SheetPaperSignature = {
    party: `ในนาม ${COMPANY.name}`,
    role: "ผู้อนุมัติ",
    ...(approverName ? { name: approverName, ...(approverPicture ? { imageUrl: approverPicture } : {}) } : { nameRow: true }),
    dateBox: false,
  };

  return [{ party: customerParty, role: "ผู้สั่งซื้อสินค้า", nameRow: true }, seller, approver];
}

/** The ruled box's rows: which part of the form makes each (a Map, so a label such as "constructor" finds nothing). */
const JUMP_BY_LABEL: ReadonlyMap<string, string> = new Map([
  ["เลขที่", "document"],
  ["วันที่", "document"],
  ["เครดิต", "document"],
  ["ยืนราคา", "document"],
  ["ผู้ขาย", "seller"],
  ["โทร.", "seller"],
  ["อีเมล", "seller"],
]);

/**
 * Where a click on each part of the quotation paper leads in the editor (the `jump` of SheetPaper; the page's `jumpTo` knows the
 * targets). The four big regions are fixed; the ruled box is read by each row's LABEL — never by its place, because the
 * salesperson's โทร. and อีเมล rows come and go — so เลขที่, วันที่, เครดิต and ยืนราคา lead to the document's fields, ผู้ขาย and
 * the salesperson's phone and e-mail to the seller's, and any other label to nothing. An item's row is keyed by the number the
 * paper gives it (`i + 1`, as `quotePaperParts` numbers them); an old saved quotation whose items are not a list has none. The note
 * block leads to "conditions" when it has something in it and to "note" when it is empty (the hint the editor's paper draws there).
 */
export function quotePaperJump(q: QuoteState, details: readonly SheetPaperRow[]): SheetPaperJump {
  const rows: Record<number, string> = {};
  if (Array.isArray(q.items)) q.items.forEach((item, i) => (rows[i + 1] = `item:${item.id}`));
  return {
    buyer: "customer",
    // The logo above our name leads to the logo picker of section 1 (step E.3).
    logo: "logo",
    details: details.map((row) => JUMP_BY_LABEL.get(row.label)),
    items: "items",
    rows,
    totals: "totals",
    // A FILLED note block holds the conditions and the note — a click leads to the conditions' area, where a condition is made (the note's
    // box is right under it). An EMPTY block is the editor's hint (the paper draws it only while the quotation is being made): there
    // is nothing to look at yet, so a click leads straight to the note's box (the owner, 2026-12-19). The very test the warning uses.
    note: quoteNoteText(q) === "" ? "note" : "conditions",
    // The customer signs by hand: nothing to edit. The salesperson's and the approver's blocks lead to the seller section,
    // where the picture, the tick and the approver are.
    signatures: [undefined, "seller", "seller"],
  };
}
