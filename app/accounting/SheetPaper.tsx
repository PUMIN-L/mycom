"use client";

import { Fragment, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { flushSync } from "react-dom";
import { bahtText } from "../lib/bahtText";
import { cloudinaryResized } from "../lib/cloudinaryUrl";
import { formatSlashDate } from "../lib/dateFormat";
import { branchLabel, formatTaxIdPlain } from "../lib/thaiTaxId";
import { formatSatang, satangToBaht } from "../lib/accounting/money";
import type { BillingPaperFigures, PaperGroup, PaperRow } from "../lib/accounting/billingPaperTotals";
import { BILLING_SHEET, billingBodyLimits, closingRuledLines, paginateBillingPaper, type PaperPage } from "../lib/accounting/billingPages";
import { breakAtDistrict } from "../lib/accounting/billingAddress";
import type { SellerProfile } from "../lib/accounting/types";
import SellerLogo from "./SellerLogo";
import FitToWidth from "../quotation/FitToWidth";
import { PAPER_PRINT_CSS } from "./paperPrint";
import { spaceAddressLabels } from "../lib/thaiAddressSpacing";
import { BILLING_PAPER_CSS, BILLING_SCREEN_MAX_SCALE, SHEET_HANDWRITING_CSS } from "./billing-notes/billingPaperStyle";
import { measureBillingPaper, type BillingPaperMeasure, type TallRow } from "./billing-notes/measureBillingPaper";

/** What the page's print button asks of the paper before `window.print()`. */
export interface SheetPaperHandle {
  /**
   * Make sure the sheets on the page are the ones to print: the font in, the
   * item pictures in (an item's picture changes its row's height) — and the
   * signature pictures too, so none is half-drawn on paper — the parts
   * measured, the sheets dealt. Returns nothing when that is already done
   * (the usual case — the paper itself is on screen, so the font has long been
   * loaded, and a paper with no item picture has nothing else to wait for);
   * otherwise a promise that settles when it is — or after `PICTURE_WAIT_MS`
   * at the latest, so a picture that never arrives cannot hold the print forever.
   */
  prepareForPrint(): Promise<void> | void;
}

/** One line of the ruled box under the title: the label (in the accent colour) and its value (in black). */
export interface SheetPaperRow {
  label: string;
  value: string;
  /**
   * true: when the value is empty (or only spaces) the row draws a LINE TO WRITE ON in its place (`<span class="bn-blank">`, a rule at
   * the foot of the value's cell) instead of nothing — the job sheet's technician name, left empty by the office, is written by hand
   * (the sheet is a paper the technician fills in). A value that is there is printed as it is, whatever this says. Works in `details` and
   * in `detailsAfter`. Left out (every other paper): the value is printed as it always was, an empty one an empty cell.
   */
  blank?: boolean;
}

/**
 * "ในนาม {party}" over a pair of lines — one to sign on for the role, one for the date. `imageUrl` and `dateText` are read by BOTH feet
 * (the accounting papers' two blocks give them to OURS only — the owner, 2026-12-16); `name`, `nameRow` and `dateBox` are for the
 * THREE-block foot only (the quotation's, step 5.2): a paper with two blocks ignores those, so its markup is what it always was.
 */
export interface SheetPaperSignature {
  party: string;
  role: string;
  /**
   * The signer's picture, drawn standing on the sign line (a Cloudinary address; the page has already checked its shape). On the two-block
   * foot it is absolutely placed in the room above the line, so nothing on the sheet moves, and only when given — an unsigned paper's markup
   * is byte for byte what it was.
   */
  imageUrl?: string;
  /**
   * A date, already written (dd/mm/yyyy), drawn centred on the วันที่ line — TWO-block foot only (the three-block foot's date box stays
   * blank: the quotation's date is written by hand). Absolutely placed like the picture; nothing given, nothing drawn.
   */
  dateText?: string;
  /** The signer's name, printed as it is (no brackets) under the line, before the role. Three blocks only — no name is ever printed on a two-block foot. */
  name?: string;
  /**
   * Whether the block has a date box (a second line, "วันที่", beside the sign box). Left out = true. false: the block is ONE sign box
   * (`bn-sig-solo`, narrower) — the quotation's salesperson and approver, whose date the owner took off (2026-12-13).
   */
  dateBox?: boolean;
  /** Print the name row even with no name: a row of dots to write the name in by hand. */
  nameRow?: boolean;
}

/**
 * The foot: two blocks (the customer's left, ours right), three in one row — the quotation's — or ONE block: the sole signer's block (the
 * job sheet's: the customer who received the service, who signs by hand), drawn flush right in the place our block has on the two-block foot.
 */
export type SheetPaperSignatures =
  | readonly [SheetPaperSignature]
  | readonly [SheetPaperSignature, SheetPaperSignature]
  | readonly [SheetPaperSignature, SheetPaperSignature, SheetPaperSignature];

/**
 * The handwriting area that stands in the closing sheet's note block (the job sheet's): a label in the accent colour over `lines` ruled
 * lines to write on — real bordered boxes, not a gradient, so they still print with "Background graphics" off.
 */
export interface SheetPaperRuledNote {
  label: string;
  /** How many ruled lines, 8.5 mm each: a whole number from 1 to 30 (anything else is rounded, then clamped). */
  lines: number;
  /**
   * On the closing sheet, grow the lines into the room left above the signatures, up to this many (a whole number from 1 to 30, held there like
   * `lines`). The job sheet's §13 rule: "the note area takes back what the machine table does not use". `lines` stays the MINIMUM — what the
   * paginator reserves and what the MEASURING copy always draws, so the measure never depends on the fill (or measuring and filling would chase
   * each other); on a real closing sheet with a usable measure the area draws `lines` plus every whole ruled line that still fits above the
   * signatures (`closingRuledLines` in billingPages.ts), never past `fillTo` and never fewer than `lines`. Not measured yet, a sheet that begins
   * with the rest of a split row, or no `fillTo` (every other paper): exactly `lines`.
   */
  fillTo?: number;
}

/**
 * Another table than the items' — the documents a receipt pays (the owner's FlowAccount receipt sample, 2026-12-10).
 * Drawn in place of the items' table (`figures.groups` is then not used at all); each column has its heading and width.
 */
export interface SheetPaperTableColumn {
  label: string;
  /** In % of the table. */
  width: number;
  headAlign: "left" | "center" | "right";
  cellAlign: "left" | "center" | "right";
}

/**
 * A row of that table is either a document's — one cell per column — or a DETAIL line: a text that spans from the
 * second column to the end (its first cell empty). `ruleAfter`: the rule under it — drawn only under the LAST row of
 * a document, so a document and its detail lines read as one block. Every row is one unit of the paginator.
 */
export interface SheetPaperTableRow {
  key: string;
  /** A document's cells (one per column). */
  cells?: string[];
  /** A detail line's text (when `cells` is absent). */
  detail?: string;
  ruleAfter: boolean;
}

export interface SheetPaperTable {
  /** The table's classes, as the stylesheet knows them (`bn-docs …`). */
  className: string;
  columns: SheetPaperTableColumn[];
  rows: SheetPaperTableRow[];
}

/** Something pinned above the signatures, on the closing sheet only (the receipt's payment row). */
export interface SheetPaperClosingBlock {
  /** Its top, in px from the sheet's top — the closing room ends `signGapPx` above it instead of above the signatures. */
  topPx: number;
  content: ReactNode;
}

/**
 * Where a click on each part of the paper leads — the quotation's editor jumps to the field that makes it. Each part named here
 * carries `data-jump="<value>"` on the sheets (never on the measuring copy). Absent — every accounting paper — nothing carries
 * it, so their markup is exactly what it was. No part is inside another, so a hover outline never lights two at once — except the one-
 * and two-block feet's date box (`signatureDates`), which lies inside its signature block's (the page's click handler reads `closest()`).
 *
 * The items' table has `items` (its head) and `rows` (each item); the CUSTOM table (`table` — the job sheet's machine table, the receipt's list of
 * documents) has `tableHead` and `tableRows` (step S.1). With no jump, or a jump that names none of them, the markup is byte for byte what it was.
 */
export interface SheetPaperJump {
  /** The customer's block (`.bn-customer`). */
  buyer?: string;
  /** The rows of the ruled box under the title, by their place in `details` — on the label (`dt`) and on the value (`dd`). */
  details?: readonly (string | undefined)[];
  /** The rows UNDER the ruled box (`detailsAfter`, no rules — the purchase order's supplier contact), by their place — on the label (`dt`) and on the value (`dd`), as `details` does for the box. */
  detailsAfter?: readonly (string | undefined)[];
  /** The items' table head (`thead` of `.bn-items`) — with no items, the table is only its head. */
  items?: string;
  /**
   * The head (`thead`) of the CUSTOM table (`table`, drawn by `DocsTable`: the job sheet's machine table) — its own, because the items' table's is `items`.
   * Drawn on every sheet the heading repeats on. Ignored by a paper with no `table`.
   */
  tableHead?: string;
  /**
   * The rows of the custom table, by `SheetPaperTableRow.key`: each named one carries `data-jump` on its `<tr>` — a document's row and a detail row alike.
   * A row whose key is not here (and a key only the object's prototype has) carries none. Ignored by a paper with no `table`.
   */
  tableRows?: Readonly<Record<string, string>>;
  /** An item by its row's `number`: its row (`tr.bn-row`, every piece of it on a later sheet too) and its picture's row (`tr.bn-pic`). */
  rows?: Readonly<Record<number, string>>;
  /** The totals (the `.bn-totals` box, `data-testid="{prefix}-paper-totals"`). */
  totals?: string;
  /** หมายเหตุ (`.bn-note`) — the filled block and, while the editor shows one, the empty block's hint (`noteHint`) alike. */
  note?: string;
  /** The quotation's logo above our name (`img.bn-logo-above`, step E.3) — only when the paper has one (`logoAbove`); without it there is nothing to carry it. */
  logo?: string;
  /**
   * The blocks of the foot, by their place — every foot: each named one carries `data-jump` on its outer `div` (`.bn-sig-3` on the three-block
   * foot; the block's own `div` on the one- and two-block feet, the purchase order's, step P.1) — the picture, the name and the lines inside
   * lead the same way through `closest()`. The row itself never carries one. A one-block foot reads the first entry.
   */
  signatures?: readonly (string | undefined)[];
  /**
   * The DATE boxes of the foot, by the block's place — the one- and two-block feet only (the three-block foot ignores this: the quotation's date
   * is written by hand and has no field): each named one (the second `.bn-sig-box` of the block's pair) carries its own `data-jump`, so a click on
   * the date box finds it first through `closest()` and the rest of the block finds the block's own (`signatures`). The date box is therefore the
   * one part that lies inside another. A one-block foot reads the first entry.
   */
  signatureDates?: readonly (string | undefined)[];
}

export interface SheetPaperProps {
  /**
   * Prefix of every data-testid: "billing" gives "billing-paper", "billing-sheet", "billing-copy-original",
   * "billing-copy-duplicate", "billing-measurer", "billing-copy-corner", "billing-seller-name",
   * "billing-seller-address", "billing-buyer-name", "billing-buyer-address", "billing-copy-label",
   * "billing-paper-items", "billing-paper-totals", "billing-totals-rule", "billing-baht-text",
   * "billing-signatures", "billing-page-number", "billing-void-mark" (a cancelled document's stamp) and
   * "billing-draft-mark" (a draft's); "invoice" gives "invoice-paper", …
   */
  idPrefix: string;
  /** The colour of the title, the copy word, every label (details, ลูกค้า — or `buyerLabel` —, totals, หมายเหตุ) and the copy's triangle. */
  accent: string;
  title: string;
  /** "large" (the default) is the billing note's 21 pt; "small" 17 pt — for a long title such as the invoice's. */
  titleSize?: "large" | "small";
  /** The word under the title: on the original's sheets / on the copy's. null: no word at all. */
  copyWords: { original: string; duplicate: string } | null;
  /** The rows of the ruled box under the title, in order (label in the accent colour, value in black). */
  details: SheetPaperRow[];
  /** Rows UNDER the ruled box, in the same label / value columns and with no rules (the invoice's ชื่องาน). */
  detailsAfter?: SheetPaperRow[];
  seller: SellerProfile;
  /**
   * The word over the customer's block, in the accent colour. Left out (every paper but one): "ลูกค้า". The purchase order's second party is its
   * supplier, so it says "ผู้จำหน่าย". Only the word changes; a paper that leaves it out has exactly the markup it always had.
   */
  buyerLabel?: string;
  buyer: {
    name: string;
    address: string;
    taxId: string;
    branch: string;
    /**
     * Lines of the customer's block right UNDER the name, before the address — each its own `<p>` (the quotation's
     * "ผู้ติดต่อ …"). Empty (and blank) strings are skipped. Absent on every accounting paper, whose markup is then what it
     * always was.
     */
    linesAfterName?: string[];
    /**
     * Lines AFTER the tax ID line, at the end of the block — each its own `<p>` (the quotation's "โทร. … · …"). Empty (and
     * blank) strings are skipped. Absent on every accounting paper.
     */
    linesAtEnd?: string[];
  };
  figures: BillingPaperFigures;
  /** Another table in place of the items' (the receipt's documents); `figures.groups` is then not used. */
  table?: SheetPaperTable;
  /**
   * true (the default): the totals box (the rows, the amount in words, "prices include VAT") closes the table — every paper but one.
   * false: no totals box on any real sheet — the job sheet has no money on it. The MEASURING copy keeps an EMPTY `<div data-bn-totals>`
   * (no height): `measureBillingPaper` gives no measure at all without that element, so without it the paper could not be paginated, and
   * the empty one makes the totals take no room. Part of what is measured, so a switch measures again.
   */
  totals?: boolean;
  note: string;
  /**
   * The job sheet's handwriting area, in place of the note block on the closing sheet: `label` in the accent colour over `lines` ruled lines
   * (each a `<div class="bn-rule-line">`, 8.5 mm tall with a rule at its foot — real boxes with a border, because the owner prints with
   * "Background graphics" off and a gradient would vanish; the job sheet is a paper the technician fills in BY HAND). The block carries
   * `data-bn-note` on the measuring copy like the note, so the paginator keeps its room on the closing sheet. The `note` text is not drawn
   * when this is given, and the block is drawn even with no `note`. `lines` is a whole number from 1 to 30. Absent (every other paper): the
   * note block is what it always was. Part of what is measured.
   */
  ruledNote?: SheetPaperRuledNote;
  /**
   * The quotation editor's hint for an EMPTY หมายเหตุ (the owner, 2026-12-19: the word หมายเหตุ is on the paper from the start, to click and fill in,
   * and printed only when filled). With this given, an empty `note` ("") and no `ruledNote`, the closing sheet draws the note block all the same: the
   * label in the accent colour and this text as ONE muted line (`text-gray-400`, a gray the papers' own text can be told from) under it — the same
   * `<div class="bn-note">`, plus `print:hidden` (a plain Ctrl+P must not print it) and `data-testid="{prefix}-note-hint"` on a real sheet. It carries the
   * note's `data-jump` like the filled block and is on the measuring copy too (`data-bn-note`: the block's room is measured, so the sheets are cut with it).
   * A filled `note` or a `ruledNote` wins — the hint is not drawn. The page leaves it out for whatever goes OUT (the print, the image PDF, a saved
   * quotation that is only viewed), so what is drawn then is exactly the paper without it. Part of what is measured. Absent or "" (every paper but the
   * quotation's editor): no block for an empty note, the markup exactly as it always was.
   */
  noteHint?: string;
  /** Something pinned above the signatures on the closing sheet only (not on the measuring copy). */
  closingBlock?: SheetPaperClosingBlock;
  /**
   * true: the closing sheet always has a row of the table on it — the job sheet's (its signatures are the customer's acknowledgement of the
   * machines listed above them, so a last sheet with a heading, the ruled area and the signature but NO machine would be a signature that belongs to
   * no listed machine). When the note and the signatures do not fit under the last rows, the LAST row (with the rows glued to it) moves down
   * to the closing sheet instead of the closing part getting a sheet of its own — see `closingTakesLastUnit` in billingPages.ts for when it
   * cannot (one row on the sheet, no room) and the closing part stays alone. Part of what is paginated, so a change deals the sheets again.
   * Absent or false (every other paper): the sheets are dealt exactly as they were, and the paginator is given nothing new.
   */
  closingWithLastRow?: boolean;
  /**
   * Two blocks — [the customer's (left), ours (right)], "ในนาม …" over the role / วันที่ lines — or three in ONE row (the quotation's:
   * ผู้สั่งซื้อสินค้า, ผู้เสนอราคา, ผู้อนุมัติ), each a sign box and — unless its `dateBox` is false — a date box, with the optional
   * picture and name of the block. The two-block foot also draws a block's `imageUrl` (on its sign line) and `dateText` (on its วันที่
   * line) when given — the accounting papers give them to OURS (the owner, 2026-12-16), never to the customer's. ONE block is the sole
   * signer's (the job sheet's: the customer who received the service, who signs by hand), drawn flush right in the place our block has on the
   * two-block foot — the very same markup — with its `party`, `role`, `imageUrl` and `dateText` as that block has them.
   */
  signatures: SheetPaperSignatures;
  voided: boolean;
  /** A draft: a grey "ร่าง" across every sheet (not on the measuring copy). */
  draft?: boolean;
  /**
   * true (the default): the paper is the print root — printing hides the rest of the page — and carries the copy
   * (สำเนา) after the original. false: a paper that is only looked at (an invoice issued elsewhere, the editor's
   * preview): no print root, no print stylesheet and no copy, so Ctrl+P prints the page as it is, not a blank sheet.
   */
  printable?: boolean;
  /**
   * true: ONE paper, no copy (the quotation is printed once). There is no duplicate section even when `printable` is true —
   * the print root and its stylesheet stay, so the page's print button still prints only the paper. The root carries
   * `bn-single`, which moves the details box up to where the sample has it when no copy word sits above it
   * (pass `copyWords={null}`); and the original's LAST sheet carries `bn-sheet-last` — printing, every sheet ends its page
   * (to start the copy on a new one), which with no copy would print a blank page at the end. There is no corner triangle on a
   * single paper (the owner took the quotation's off, 2026-12-13). false (the default): as ever.
   */
  single?: boolean;
  /**
   * true (the default): the items' table has the sample's nine columns, ภาษี and หัก ณ ที่จ่าย among them — every accounting paper.
   * false: those two columns are left out of the heading, the `<colgroup>`, every row's cells and every colSpan, and their width goes
   * to รายละเอียด, so the columns still add up to the same total — the quotation's paper (the owner, 2026-12-15: VAT only at the
   * end). It applies to the real sheets and to the measuring copy alike (the row heights are measured on the same table). The
   * documents' table (`table`) has its own columns and ignores it.
   */
  taxColumns?: boolean;
  /**
   * true (the default): the items' table has the ส่วนลด column (the sixth of the nine) — every accounting paper.
   * false: that column is left out of the heading, the `<colgroup>`, every row's cells and every colSpan, and its width (11.08 %)
   * goes to รายละเอียด, exactly as `taxColumns` does for the two tax columns — the quotation's paper when no line has a discount (the
   * owner, 2026-12-16: the column is cut from what is printed and downloaded, and shown while the quotation is being made). It
   * combines with `taxColumns`: all four sets (nine, eight, seven, six columns) add up to the same total. It applies to the real
   * sheets and to the measuring copy alike (the row heights are measured on the same table) and is part of what is measured, so a
   * switch measures again. The documents' table (`table`) has its own columns and ignores it.
   */
  discountColumn?: boolean;
  /**
   * The address of a logo drawn ABOVE our company's name, in place of the website's logo that sits BESIDE it. Every paper that prints passes one now:
   * the quotation (the owner, 2026-12-16: the new PROFINLAB logo, placed as on the owner's FlowAccount sample; its OWN logo since step E.3), the
   * purchase order and the job sheet (the built-in logo) and — since the owner's word of 2026-12-18 — the five accounting papers (invoice / tax
   * invoice, receipt, billing note, credit note, debit note: the built-in logo, fixed). It is a plain `<img class="bn-logo-above">` straight in
   * the heading's left column, over our company's lines (the stylesheet gives it a fixed height, so the heading measures the same before the
   * picture has loaded); it is on every sheet and in the measuring copy (the heading's height is measured), carries `data-jump={jump.logo}`
   * on the sheets only (step E.3: a click on it leads to the quotation's logo picker) and is not an item's picture, so the print never waits for it. Part of what is measured, so a change measures again. Absent (the default): the website's
   * logo beside the name (`SellerLogo`), the markup exactly as it was before the logo moved above the name — a fallback no paper uses any more.
   */
  logoAbove?: string;
  /**
   * Click-to-jump regions (the quotation's editor): which parts of the paper carry a `data-jump` and what it says — see
   * `SheetPaperJump`. Only the sheets carry it, never the measuring copy, and it changes no size, so it is not part of what is
   * measured. Absent (the default, every accounting paper): no part carries one and the markup is what it always was.
   */
  jump?: SheetPaperJump;
  ref?: Ref<SheetPaperHandle>;
}

/** The sample's nine columns — the unit has a column of its own, its heading empty. */
const COLUMNS = ["#", "รายละเอียด", "จำนวน", "", "ราคาต่อหน่วย", "ส่วนลด", "ภาษี", "หัก ณ ที่จ่าย", "มูลค่า"];
/** Their widths, in % of the table, as the sample's cells are (36 | 69 | 165.3 | 216.3 | 259.3 | 327.3 | 385.3 | 433.3 | 491.3 | 559.3 pt). */
const COLUMN_WIDTHS = [6.31, 18.4, 9.75, 8.22, 12.99, 11.08, 9.17, 11.08, 12.99];
/** How a heading is aligned: # and รายละเอียด centred, the unit left, the figures right. */
const HEAD_ALIGN = ["text-center", "text-center", "text-right", "text-left", "text-right", "text-right", "text-right", "text-right", "text-right"];
/** …and its cells: the description and the unit left. */
const CELL_ALIGN = ["text-center", "text-left", "text-right", "text-left", "text-right", "text-right", "text-right", "text-right", "text-right"];

/**
 * The columns of the items' table, left to right: where each one sits among the nine (`keep`), the heading, the width in %, and
 * how the heading and its cells are aligned. A row builds all nine cells and draws `keep.map((at) => cells[at])`.
 */
interface ItemColumns {
  keep: number[];
  labels: string[];
  widths: number[];
  headAlign: string[];
  cellAlign: string[];
}
/** Where ส่วนลด sits among the nine — the column the quotation leaves out when no line has a discount (`discountColumn` false). */
const DISCOUNT_COLUMN_AT = 5;
/** Where ภาษี and หัก ณ ที่จ่าย sit among the nine — the two columns the quotation leaves out (`taxColumns` false). */
const TAX_COLUMN_AT: readonly number[] = [6, 7];
/**
 * The columns that are left once `leftOut` (their places among the nine) are gone: the heading, alignment and cell of each stay with their own column, and the
 * width of the ones gone is given to รายละเอียด (the second), so every set adds up to the same total as the nine do (99.99 %),
 * rounded to the hundredth as every width is written. With nothing left out it is the nine exactly.
 */
function columnsWithout(leftOut: readonly number[]): ItemColumns {
  const keep = COLUMNS.map((_, at) => at).filter((at) => !leftOut.includes(at));
  const freed = leftOut.reduce((sum, at) => sum + COLUMN_WIDTHS[at], 0);
  return {
    keep,
    labels: keep.map((at) => COLUMNS[at]),
    widths: keep.map((at) => (at === 1 && freed > 0 ? Math.round((COLUMN_WIDTHS[at] + freed) * 100) / 100 : COLUMN_WIDTHS[at])),
    headAlign: keep.map((at) => HEAD_ALIGN[at]),
    cellAlign: keep.map((at) => CELL_ALIGN[at]),
  };
}
/** The four sets, built once: nine, seven (no tax), eight (no discount) and six (neither). */
const COLUMN_SETS = {
  all: columnsWithout([]),
  noTax: columnsWithout(TAX_COLUMN_AT),
  noDiscount: columnsWithout([DISCOUNT_COLUMN_AT]),
  noTaxNoDiscount: columnsWithout([DISCOUNT_COLUMN_AT, ...TAX_COLUMN_AT]),
};
const itemColumns = (taxColumns: boolean, discountColumn: boolean): ItemColumns =>
  taxColumns
    ? discountColumn ? COLUMN_SETS.all : COLUMN_SETS.noDiscount
    : discountColumn ? COLUMN_SETS.noTax : COLUMN_SETS.noTaxNoDiscount;
/**
 * The stylesheet pads a row's SIXTH cell 5.33px on the right (the discount's, `.bn-items td:nth-child(6)`) and every later one 9.33px.
 * With ส่วนลด gone the sixth cell is another column's — ภาษี or มูลค่า, which sat past the sixth place and keeps the 9.33px it had.
 */
const SIXTH_CELL_AT = 5;
const LATER_CELL_PADDING = { paddingRight: "9.33px" } as const;
/** Which totals rows belong to which group of the sample (the second group sits looser, between the two gaps). */
const TAX_GROUP = new Set(["exempt", "taxable", "vat", "grand"]);
/**
 * The credit note's rows that sit one pitch under the row before (the sample's 17.1 pt = a line + `.bn-trow-b`'s 5.33 px): the
 * two values under มูลค่าตามเอกสารเดิม (which the totals' own margin places) and the empty row after them — and, after that
 * empty row, รวมเป็นเงิน (see `Totals`). No other paper has these keys, so nothing changes for them.
 */
const ADJUSTMENT_GAPPED = new Set(["correct", "difference", "gap"]);
const ALL_INCLUSIVE_NOTE = "ราคาสินค้า/บริการรวมภาษีมูลค่าเพิ่มแล้ว";

/**
 * One thing the paginator moves as a whole: an item row, with its invoice's sub-heading when it is the invoice's first — or
 * an item's PICTURE (`picture`, the row it belongs to; then `subhead` and `row` are null): a unit of its own right after its
 * row's, kept with it by the paginator.
 */
interface TableUnit {
  key: string;
  subhead: PaperGroup | null;
  row: PaperRow | null;
  picture: PaperRow | null;
}

function unitsOf(groups: PaperGroup[]): TableUnit[] {
  const withHeadings = groups.length > 1;
  const units: TableUnit[] = [];
  for (const g of groups) {
    if (g.rows.length === 0) {
      // An invoice with no items still shows its heading, as before.
      if (withHeadings) units.push({ key: `${g.invoiceId}-heading`, subhead: g, row: null, picture: null });
      continue;
    }
    g.rows.forEach((row, j) => {
      units.push({ key: `row-${row.number}`, subhead: withHeadings && j === 0 ? g : null, row, picture: null });
      // A picture is a row of its own right under its item (the quotation's paper) — unless it stands inside the item's row
      // (`imagePosition`); an address of blanks is none.
      if (!row.imagePosition && row.imageUrl && row.imageUrl.trim() !== "") units.push({ key: `pic-${row.number}`, subhead: null, row: null, picture: row });
    });
  }
  return units;
}

/**
 * How long `prepareForPrint` waits for item pictures that are still loading, at the most: a picture that is dead or very slow
 * must not hold the print forever (the owner would be left with a button that does nothing).
 */
const PICTURE_WAIT_MS = 5000;

/** A promise for the moment a picture has loaded OR failed (either way its row has its final height), and the way to take its listeners off again. */
function pictureSettled(img: HTMLImageElement): { settled: Promise<void>; cancel: () => void } {
  let cancel = () => {};
  const settled = new Promise<void>((resolve) => {
    const done = () => {
      cancel();
      resolve();
    };
    cancel = () => {
      img.removeEventListener("load", done);
      img.removeEventListener("error", done);
    };
    img.addEventListener("load", done);
    img.addEventListener("error", done);
  });
  return { settled, cancel };
}

const NO_ROWS: SheetPaperRow[] = [];

/** What every sheet shares. */
interface PaperContext {
  idPrefix: string;
  /** `{ color: accent }` — the style of every label. */
  accentStyle: { color: string };
  accent: string;
  title: string;
  titleSize: "large" | "small";
  copyWords: { original: string; duplicate: string } | null;
  details: SheetPaperRow[];
  detailsAfter: SheetPaperRow[];
  seller: SellerProfile;
  /** The word over the customer's block (`SheetPaperProps.buyerLabel`, ลูกค้า by default). */
  buyerLabel: string;
  buyer: SheetPaperProps["buyer"];
  figures: BillingPaperFigures;
  units: TableUnit[];
  /** The documents' table, when the paper has one instead of the items'. */
  table: SheetPaperTable | undefined;
  /** How many units the paginator moves: the items', or the documents' table's rows. */
  unitCount: number;
  closingBlock: SheetPaperClosingBlock | undefined;
  /** The totals box is drawn (every paper but the job sheet) — or not: the real sheets have none and the measuring copy an empty marker. */
  totals: boolean;
  note: string;
  /** The job sheet's handwriting area in place of the note block — or none. The measuring copy has the same. */
  ruledNote: SheetPaperRuledNote | undefined;
  /** The hint drawn in an EMPTY note block (the quotation editor's) — or none: then no block. The measuring copy has the same. */
  noteHint: string | undefined;
  signatures: SheetPaperSignatures;
  voided: boolean;
  draft: boolean;
  /** One paper, no copy: `bn-single` on the root, no duplicate section, `bn-sheet-last` on the original's last sheet. */
  single: boolean;
  /** The items' table has ภาษี and หัก ณ ที่จ่าย (every accounting paper) — or not (the quotation's). The measuring copy has the same. */
  taxColumns: boolean;
  /** The items' table has ส่วนลด (every accounting paper) — or not (the quotation's, when no line has a discount). The measuring copy has the same. */
  discountColumn: boolean;
  /** The logo above our company's name (every paper that prints, since 2026-12-18) — or none: the website's logo beside it (a fallback no paper uses any more). The measuring copy has the same. */
  logoAbove: string | undefined;
  /** The click-to-jump regions, when the paper has any (the sheets only — see `SheetPaperJump`). */
  jump: SheetPaperJump | undefined;
}

/**
 * Does the paper use a handwriting option — a `ruledNote`, a details row with `blank: true`, or a table with the `bn-job` class (a whole word of
 * `table.className`)? Only then does it bring `SHEET_HANDWRITING_CSS` (a second `<style>`, right after the paper's own): every other paper's
 * markup, its style text included, is exactly what it was.
 */
function usesHandwriting(ruledNote: SheetPaperRuledNote | undefined, rows: readonly SheetPaperRow[], rowsAfter: readonly SheetPaperRow[], table: SheetPaperTable | undefined): boolean {
  return (
    ruledNote !== undefined ||
    rows.some((row) => row.blank === true) ||
    rowsAfter.some((row) => row.blank === true) ||
    (table !== undefined && table.className.split(/\s+/).includes("bn-job"))
  );
}

/**
 * How many ruled lines the job sheet's handwriting area draws (`ruledNote.lines`): a whole number from 1 to 30. A fraction is rounded to
 * the nearest, a number past either end is held there, and anything that is no number at all (NaN) is one line — so a bad figure can never
 * draw no area, or a page of rules.
 */
const RULED_LINES_MAX = 30;
function ruledLineCount(lines: number): number {
  const whole = Math.round(lines);
  return Number.isNaN(whole) ? 1 : Math.min(RULED_LINES_MAX, Math.max(1, whole));
}

const near = (x: number, y: number) => Math.abs(x - y) < 0.01;

/** The tall rows of two measures are the same: the same units, with the same pitch, padding AND words (the same height with other words is another measure). */
const sameTall = (a: Record<number, TallRow> | undefined, b: Record<number, TallRow> | undefined) => {
  if (a === b) return true;
  const keys = Object.keys(a ?? {});
  if (!a || !b || keys.length !== Object.keys(b).length) return false;
  return keys.every((k) => {
    const x = a[Number(k)];
    const y = b[Number(k)];
    return !!y && near(x.pitch, y.pitch) && near(x.pad, y.pad) && x.firstLines === y.firstLines && x.nameLines === y.nameLines && x.lines.length === y.lines.length && x.lines.every((line, i) => line === y.lines[i]);
  });
};

const sameMeasure = (a: BillingPaperMeasure | null, b: BillingPaperMeasure | null) => {
  if (a === b) return true;
  if (!a || !b || a.units.length !== b.units.length) return false;
  return (
    near(a.bodyTop, b.bodyTop) &&
    near(a.tableHead, b.tableHead) &&
    near(a.totals, b.totals) &&
    near(a.note, b.note) &&
    a.units.every((u, i) => near(u, b.units[i])) &&
    sameTall(a.tall, b.tall)
  );
};

/** What the paginator needs of a tall row: how many lines it has, not which (and how many its first piece needs). */
const tallCounts = (tall: Record<number, TallRow>) =>
  Object.fromEntries(Object.entries(tall).map(([i, t]) => [i, { lines: t.lines.length, pitch: t.pitch, pad: t.pad, ...(t.firstLines !== undefined ? { firstLines: t.firstLines } : {}) }]));

/** What of a row's text a sheet draws when the row is split: those lines, and whether they continue a row begun on the sheet before. */
interface Piece {
  lines: string[];
  continued: boolean;
  /** How many of the row's lines are its name's, for a picture drawn under the name. */
  nameLines?: number;
}

/**
 * The pieces a sheet draws, by the unit's place among the sheet's units: its FIRST unit from `fromLine` and its LAST up to
 * `toLine` (one row can be both). Nothing for a sheet that holds no piece — and nothing for a row the measure has no lines
 * for (the whole row is drawn, as it would be unsplit).
 */
function piecesOf(page: PaperPage, tall: Record<number, TallRow> | undefined): Record<number, Piece> | undefined {
  if (!tall || page.to <= page.from) return undefined;
  const pieces: Record<number, Piece> = {};
  const add = (unit: number) => {
    const row = tall[unit];
    if (!row) return;
    const start = unit === page.from && page.fromLine !== undefined ? page.fromLine : 0;
    const end = unit === page.to - 1 && page.toLine !== undefined ? page.toLine : row.lines.length;
    pieces[unit - page.from] = { lines: row.lines.slice(start, end), continued: start > 0, nameLines: row.nameLines };
  };
  if (page.fromLine !== undefined) add(page.from);
  if (page.toLine !== undefined) add(page.to - 1);
  return Object.keys(pieces).length > 0 ? pieces : undefined;
}

/**
 * The A4 papers in the owner's FlowAccount style — first the billing note
 * (ใบวางบิล), next the invoice — as ONE component, given the words, the details,
 * the colour and the figures: who bills whom, the items (a heading above each
 * invoice's when there are several), the totals, the note, and where both sides
 * sign. ONE print root holds both copies — the original, then the copy; on screen
 * only the original shows. Printing hides everything else on the page, as the
 * other papers do — no PDF is stored (a paper that is not `printable` has no
 * copy and does not take over the page).
 *
 * The text, the rules and the signatures are the sample's, measured (see
 * billing-notes/billingPaperStyle.ts): nothing is bold, the ink is black with
 * labels in the accent colour, and there is no corner at the top; the copy carries
 * a small triangle in the same colour at the bottom right.
 *
 * The paper is a pile of fixed A4 SHEETS. When the items run past one the paper
 * cuts itself (billingPages.ts) the way FlowAccount does: every sheet repeats the
 * whole heading and the table head, a row is kept whole — unless it is taller than an
 * empty sheet (a long description): then its text goes on, line by line, over the next
 * sheet(s), the figures on the first piece only — the totals stay whole
 * (or move to the next sheet under a repeated head), the note and the signatures
 * close the LAST sheet — or have one to themselves — and each sheet says
 * "หน้าที่ n/N" when there is more than one. The browser can do none of that, so
 * the parts are MEASURED in a hidden copy in the real layout and the real font
 * (measureBillingPaper.ts), again when the data changes, when the font arrives and
 * just before printing. For a row taller than a sheet it also reads the row's text
 * line by line as the browser wrapped it (`tall`), and the sheets draw those lines —
 * each in a block that cannot wrap again — so the words land where they were measured.
 * Until there is a measure (the first paint, or no layout engine) the paper is ONE
 * sheet holding everything.
 *
 * Four papers stand on it: the billing note (purple, BillingNotePaper), the
 * invoice (blue, InvoicePaper), the receipt (green, ReceiptPaper) and the credit
 * note (navy, CreditNotePaper — whose totals open with three rows of their own and
 * an empty one, see `Totals`). A paper that is only looked at (`printable`
 * false) is the original's sheets alone, not the print root — see the prop.
 *
 * The quotation's paper (laid out from the owner's FlowAccount sample) asks two more things, which no other
 * paper uses: `single` (one paper, no copy — see the prop) and an item's picture
 * (`imageUrl` on its row): a unit of its own right under the item's, kept with it by the
 * paginator (`keepWithPrevious`), measured again when it has loaded, and waited for by
 * `prepareForPrint` (never longer than `PICTURE_WAIT_MS`).
 *
 * The quotation's editor also asks for `jump`: the parts of the paper (the customer's block, the rows of the details box, the
 * items' table head, each item's row and picture, the totals, the note) carry a `data-jump` the page reads when the paper is
 * clicked. It is drawn on the sheets only — never on the measuring copy — and it changes no size, so it is not part of what is
 * measured; without it nothing carries the attribute. The purchase order's editor (step P.1) names three more parts: the rows under the ruled
 * box (`detailsAfter`), the blocks of the one- and two-block feet (`signatures`) and their date boxes (`signatureDates`).
 *
 * The job sheet (ใบบันทึกงานบริการ — a paper the technician fills in BY HAND) asks four more, which no other paper uses: `totals` false (no
 * totals box — it has no money on it), `ruledNote` (the handwriting area in place of the note), `blank` on a details row (a line to write the
 * technician's name on when the office leaves it empty) and a ONE-block signature foot (the sole signer's block — the customer who received
 * the service, who signs by hand — flush right, where our block sits on the two-block foot). Each left out, the markup is byte for byte what
 * it was; the three that need a rule of their own (`ruledNote`, `blank`, a `bn-job` table) bring it in a second `<style>`
 * (`SHEET_HANDWRITING_CSS`), which a paper that uses none of them does not have.
 *
 * The quotation's editor asks one more (2026-12-19): `noteHint`, the muted line under the word หมายเหตุ that an EMPTY note block is drawn with
 * (print:hidden, part of what is measured). Left out, an empty note has no block, as ever.
 *
 * The CSS classes (`billing-paper`, `bn-…`) and the `data-bn-…` markers are the
 * billing note's, kept for every paper that stands on this one; only the
 * data-testids take the `idPrefix` of the paper.
 */
export default function SheetPaper({
  idPrefix,
  accent,
  title,
  titleSize = "large",
  copyWords,
  details,
  detailsAfter,
  seller,
  buyerLabel = "ลูกค้า",
  buyer,
  figures,
  table,
  totals = true,
  note,
  ruledNote,
  noteHint: noteHintProp,
  closingBlock,
  closingWithLastRow = false,
  signatures,
  voided,
  draft = false,
  printable = true,
  single = false,
  taxColumns = true,
  discountColumn = true,
  logoAbove,
  jump,
  ref,
}: SheetPaperProps) {
  const units = useMemo(() => (table ? [] : unitsOf(figures.groups)), [figures, table]);
  // The items' table: which units are pictures, one letter a unit — a picture is kept on the sheet of the row above it; as a string,
  // the sheets are dealt again only when this changes, not when the figures are rebuilt.
  const pictureKey = units.map((u) => (u.picture ? "p" : "-")).join("");
  const hasPictures = pictureKey.includes("p");
  const unitCount = table ? table.rows.length : units.length;
  const hasTable = table !== undefined;
  const closingTop = closingBlock ? closingBlock.topPx : BILLING_SHEET.signTopPx;
  const after = detailsAfter ?? NO_ROWS;
  // An empty hint is no hint: one spelling for "none", so the paper is not measured again for "" turning into undefined.
  const noteHint = noteHintProp ? noteHintProp : undefined;
  const ctx: PaperContext = {
    idPrefix,
    accentStyle: { color: accent },
    accent,
    title,
    titleSize,
    copyWords,
    details,
    detailsAfter: after,
    seller,
    buyerLabel,
    buyer,
    figures,
    units,
    table,
    unitCount,
    closingBlock,
    totals,
    note,
    ruledNote,
    noteHint,
    signatures,
    voided,
    draft,
    single,
    taxColumns,
    discountColumn,
    logoAbove,
    jump,
  };

  // ── The sheets ──────────────────────────────────────────────────────────────
  const [measured, setMeasured] = useState<BillingPaperMeasure | null>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  /** The paper's root: where `prepareForPrint` looks for the item and signature pictures still loading. */
  const rootRef = useRef<HTMLDivElement>(null);
  const measureNow = useCallback(() => {
    const el = measureRef.current;
    if (!el) return;
    const next = measureBillingPaper(el);
    setMeasured((prev) => (sameMeasure(prev, next) ? prev : next));
  }, []);

  // A measure that does not match the rows on the page (data just changed, not measured again yet) is not believed.
  const usable = measured && measured.units.length === unitCount && Number.isFinite(measured.bodyTop) ? measured : null;
  // The documents' table: which of its rows are detail lines (no cells — see DocsTable), one letter a row. A line is kept on the
  // sheet of the document above it; as a string, the sheets are dealt again only when this changes, not when the table is rebuilt.
  const detailRows = table ? table.rows.map((r) => (r.cells ? "-" : "d")).join("") : "";
  const pages: PaperPage[] = useMemo(
    () =>
      usable
        ? paginateBillingPaper({
            ...billingBodyLimits(usable.bodyTop, closingTop),
            tableHead: usable.tableHead,
            units: usable.units,
            totals: usable.totals,
            note: usable.note,
            // The documents' table: a row is one line of a document, so none can be taller than a sheet (it is never split
            // by lines), but a document's row and the detail lines under it are ONE block — kept on one sheet when they fit one.
            // The items' table, when some item has a picture: the picture is a row of its own that stays on the sheet of the item
            // above it. With none, nothing is passed at all, so the input is exactly what it always was.
            ...(hasTable
              ? { keepWithPrevious: Array.from(detailRows, (c) => c === "d") }
              : hasPictures
                ? { keepWithPrevious: Array.from(pictureKey, (c) => c === "p") }
                : {}),
            ...(usable.tall && !hasTable ? { tall: tallCounts(usable.tall) } : {}),
            // The job sheet: the closing part never stands alone on a sheet with no row (the last row goes down with it). Only when asked for.
            ...(closingWithLastRow ? { closingTakesLastUnit: true } : {}),
          })
        : [{ from: 0, to: unitCount, tableHead: true, totals: true, closing: true }],
    [usable, unitCount, closingTop, hasTable, detailRows, hasPictures, pictureKey, closingWithLastRow],
  );

  // When the data changes. The key is the CONTENT, so a parent that renders again with new objects but
  // the same note does not measure again. (The figures come from the invoices and the rate, so they change
  // exactly when those do.)
  const dataKey = useMemo(
    () => JSON.stringify([title, titleSize, copyWords, details, after, seller, buyer, figures, note, signatures, table, single, taxColumns, discountColumn, logoAbove, totals, ruledNote, noteHint]),
    [title, titleSize, copyWords, details, after, seller, buyer, figures, note, signatures, table, single, taxColumns, discountColumn, logoAbove, totals, ruledNote, noteHint],
  );
  useLayoutEffect(() => {
    measureNow();
  }, [dataKey, measureNow]);

  // When the font arrives (the measure made before it is of the fallback font), or the measuring copy changes size.
  // Also when a picture arrives (or fails, and is gone): an item's picture changes its row's height once it has loaded. `load` and
  // `error` do not bubble, but a CAPTURE listener on an ancestor — the measuring copy — receives them from every image inside it.
  useEffect(() => {
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    let alive = true;
    const onDone = () => measureNow();
    if (fonts) {
      void fonts.ready?.then(() => {
        if (alive) measureNow();
      });
      fonts.addEventListener?.("loadingdone", onDone);
    }
    let observer: ResizeObserver | undefined;
    const measuring = measureRef.current;
    const sheet = measuring?.querySelector("[data-bn-sheet]");
    if (typeof ResizeObserver !== "undefined" && sheet) {
      observer = new ResizeObserver(() => measureNow());
      observer.observe(sheet);
    }
    const onPicture = () => measureNow();
    measuring?.addEventListener("load", onPicture, true);
    measuring?.addEventListener("error", onPicture, true);
    return () => {
      alive = false;
      fonts?.removeEventListener?.("loadingdone", onDone);
      observer?.disconnect();
      measuring?.removeEventListener("load", onPicture, true);
      measuring?.removeEventListener("error", onPicture, true);
    };
  }, [measureNow]);

  // Just before the browser prints (Ctrl+P too): whatever the sheets are by now, they are measured. The
  // sheets are committed to the page at once (flushSync) — the print layout comes straight after this.
  useEffect(() => {
    const before = () => flushSync(measureNow);
    window.addEventListener("beforeprint", before);
    return () => window.removeEventListener("beforeprint", before);
  }, [measureNow]);

  useImperativeHandle(
    ref,
    () => ({
      prepareForPrint() {
        const run = () => flushSync(measureNow);
        const fonts = typeof document !== "undefined" ? document.fonts : undefined;
        // The ITEM pictures still on their way (`data-bn-picture` — the company logo is not one, so a paper with no item picture
        // prints as it always did): a row's height is its picture's once it has loaded, so measuring before that is measuring wrong.
        // The SIGNATURE pictures (`data-bn-signature` — the quotation's foot, and OUR block on the accounting papers) are waited for too —
        // they change no row, but a picture still on its way would print as a gap over the line. They are not in the measuring copy, so they
        // never feed the measuring.
        const loading = [...(rootRef.current?.querySelectorAll<HTMLImageElement>("img[data-bn-picture], img[data-bn-signature]") ?? [])].filter(
          (img) => !img.complete,
        );
        if (loading.length === 0) {
          if (!fonts || fonts.status === "loaded") {
            run();
            return;
          }
          return fonts.ready.then(run);
        }
        // Wait for the fonts and for every such picture to load or fail — but only so long (a dead picture must not block printing).
        const waits = loading.map(pictureSettled);
        const everything: Promise<unknown>[] = waits.map((w) => w.settled);
        if (fonts && fonts.status !== "loaded") everything.push(fonts.ready);
        return new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, PICTURE_WAIT_MS);
          void Promise.all(everything).then(() => {
            clearTimeout(timer);
            resolve();
          });
        }).then(() => {
          // Whoever won, the listeners of those that never came come off.
          for (const w of waits) w.cancel();
          run();
        });
      },
    }),
    [measureNow],
  );

  // The room a closing sheet has above its pinned signatures: a note taller than that is clipped there.
  const closingRoom = usable ? billingBodyLimits(usable.bodyTop, closingTop).closingLimit : undefined;
  // The job sheet's handwriting area on a REAL closing sheet: its base lines plus the whole lines the room above the signatures still holds, up to `fillTo`.
  // From the measure the paginator dealt the sheets by (the base — the measuring copy always draws the base, so measuring and filling never chase each other);
  // undefined (the base lines as they are) when the paper has no `fillTo`, is not measured yet, or the sheet is not a closing one.
  const ruledLinesOn = (page: PaperPage): number | undefined => {
    if (!ruledNote || ruledNote.fillTo === undefined || !usable || closingRoom === undefined) return undefined;
    const base = ruledLineCount(ruledNote.lines);
    return closingRuledLines({
      base,
      fillTo: Math.max(base, ruledLineCount(ruledNote.fillTo)),
      closingLimit: closingRoom,
      page,
      tableHead: usable.tableHead,
      units: usable.units,
      totals: usable.totals,
      note: usable.note,
    });
  };
  const sheet = (kind: "original" | "duplicate", page: PaperPage, i: number) => (
    <Sheet
      key={i}
      ctx={ctx}
      kind={kind}
      page={page}
      index={i}
      count={pages.length}
      flow={!usable}
      closingRoom={closingRoom}
      tall={table ? undefined : usable?.tall}
      ruledLines={ruledLinesOn(page)}
    />
  );

  return (
    <div
      ref={rootRef}
      data-print-root={printable ? "" : undefined}
      data-testid={`${idPrefix}-paper`}
      className={`billing-paper relative mx-auto w-full${single ? " bn-single" : ""}`}
    >
      {printable && <style>{PAPER_PRINT_CSS}</style>}
      <style>{BILLING_PAPER_CSS}</style>
      {/* The job sheet's rules (ruled lines, a line to write on, the machine table's 17 mm rows) — only for a paper that uses one of them. */}
      {usesHandwriting(ruledNote, details, after, table) && <style>{SHEET_HANDWRITING_CSS}</style>}
      <section data-testid={`${idPrefix}-copy-original`} className="bn-copy">
        {pages.map((page, i) => (
          <FitToWidth key={i} className="bn-fit" maxScale={BILLING_SCREEN_MAX_SCALE}>
            {sheet("original", page, i)}
          </FitToWidth>
        ))}
      </section>
      {/* One paper (`single`) has no copy at all — the print root stays, so the page's print button still prints just the paper. */}
      {printable && !single && (
        <section data-testid={`${idPrefix}-copy-duplicate`} className="bn-copy bn-copy-2">
          {pages.map((page, i) => sheet("duplicate", page, i))}
        </section>
      )}
      {/* The hidden copy the parts are measured on: every row once, the totals, the note. Never printed. */}
      <div ref={measureRef} data-testid={`${idPrefix}-measurer`} aria-hidden="true" className="bn-measure">
        <Sheet ctx={ctx} kind="original" page={{ from: 0, to: unitCount, tableHead: true, totals: true, closing: true }} index={0} count={1} measuring />
      </div>
    </div>
  );
}

/** One A4 sheet: the heading, what the paginator put under it, and the signatures + page number pinned at the foot. */
function Sheet({
  ctx,
  kind,
  page,
  index,
  count,
  flow = false,
  closingRoom,
  tall,
  ruledLines,
  measuring = false,
}: {
  ctx: PaperContext;
  kind: "original" | "duplicate";
  page: PaperPage;
  index: number;
  count: number;
  /** Not measured yet: the one sheet grows to hold everything. */
  flow?: boolean;
  /** How tall the body of a closing sheet may be (the room above the signatures); undefined = not limited. */
  closingRoom?: number;
  /** The lines of the rows that are split over sheets (from the measure); the measuring copy has none and draws every row whole. */
  tall?: Record<number, TallRow>;
  /** How many ruled lines the handwriting area draws on this real closing sheet (grown into the room above the signatures); undefined = the note's own `lines`. The measuring copy never has it. */
  ruledLines?: number;
  /** The measuring copy: no test ids, no stamp, no signatures. */
  measuring?: boolean;
}) {
  const { idPrefix, accent, accentStyle, figures, units, table, closingBlock, totals, note, ruledNote, noteHint, signatures, voided, draft, single, taxColumns, discountColumn, jump } = ctx;
  const ids = !measuring;
  // The click-to-jump regions are drawn on the real sheets only; the measuring copy never carries one.
  const jumpTo = ids ? jump : undefined;
  const mark = (name: string) => (measuring ? { [name]: "" } : {});
  // A single paper's LAST sheet: printing, every sheet ends its page (to start the copy on a new one) — here there is no copy,
  // so the last one must not, or a blank page would follow it.
  const last = single && !measuring && index === count - 1;
  return (
    <section
      data-testid={ids ? `${idPrefix}-sheet` : undefined}
      data-page={ids ? index + 1 : undefined}
      className={`bn-sheet${flow ? " bn-sheet-flow" : ""}${last ? " bn-sheet-last" : ""}`}
      {...mark("data-bn-sheet")}
    >
      {draft && !measuring && (
        <div aria-hidden="true" data-testid={`${idPrefix}-draft-mark`} className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
          <span className="text-[90px] font-black text-gray-200/70 -rotate-12 select-none">ร่าง</span>
        </div>
      )}
      {voided && !measuring && (
        <div aria-hidden="true" data-testid={`${idPrefix}-void-mark`} className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
          <span className="text-[90px] font-black text-red-200/80 -rotate-12 select-none">ยกเลิก</span>
        </div>
      )}

      {kind === "duplicate" && !measuring && (
        // The สำเนา's mark: a small triangle in the accent colour in the bottom-right corner (BILLING_SHEET.copyCorner),
        // its right angle in the corner.
        <svg data-testid={`${idPrefix}-copy-corner`} aria-hidden="true" className="bn-copy-corner" viewBox="0 0 100 100" preserveAspectRatio="none">
          <polygon points="100,0 100,100 0,100" fill={accent} />
        </svg>
      )}

      <Heading ctx={ctx} original={kind === "original"} ids={ids} jump={jumpTo} />

      <div
        className="bn-body"
        style={page.closing && closingRoom !== undefined ? { maxHeight: closingRoom, overflow: "hidden" } : undefined}
        {...mark("data-bn-body")}
      >
        {page.tableHead &&
          (table ? (
            <DocsTable table={table} rows={table.rows.slice(page.from, page.to)} idPrefix={idPrefix} ids={ids} measuring={measuring} jump={jumpTo} />
          ) : (
            <ItemsTable
              units={units.slice(page.from, page.to)}
              pieces={piecesOf(page, tall)}
              idPrefix={idPrefix}
              ids={ids}
              measuring={measuring}
              taxColumns={taxColumns}
              discountColumn={discountColumn}
              jump={jumpTo}
            />
          ))}
        {page.totals &&
          (totals ? (
            <Totals figures={figures} accentStyle={accentStyle} idPrefix={idPrefix} measuring={measuring} ids={ids} withTable={!!table} jump={jumpTo?.totals} />
          ) : (
            // No totals box (the job sheet's): nothing on a real sheet. The measuring copy keeps an EMPTY marker — `measureBillingPaper` gives no measure at all
            // without `[data-bn-totals]` — which has no height, so the totals take no room.
            measuring && <div data-bn-totals="" />
          ))}
        {page.closing &&
          (ruledNote || note || noteHint) &&
          (ruledNote ? (
            // The job sheet's handwriting area (the technician writes on it BY HAND): the label, then ruled lines — real boxes with a border, since a gradient
            // would vanish with "Background graphics" off. The `note` text is not drawn. The measuring copy has it too (`data-bn-note`: the room it takes).
            <div className="bn-note bn-note-ruled" data-jump={jumpTo?.note} {...mark("data-bn-note")}>
              <p style={accentStyle}>{ruledNote.label}</p>
              <div className="bn-rule-lines">
                {Array.from({ length: ruledLineCount(ruledLines ?? ruledNote.lines) }, (_, i) => (
                  <div key={i} className="bn-rule-line" />
                ))}
              </div>
            </div>
          ) : note ? (
            <div className="bn-note" data-jump={jumpTo?.note} {...mark("data-bn-note")}>
              <p style={accentStyle}>หมายเหตุ</p>
              <p className="whitespace-pre-line">{note}</p>
            </div>
          ) : (
            // The quotation editor's hint for an EMPTY note (`noteHint`): the label and one muted line, click-to-jump to the note's box. Never printed
            // (`print:hidden`), and on the measuring copy like the note (`data-bn-note`: its room is measured, so the sheets are cut with it).
            <div
              className="bn-note print:hidden"
              data-testid={ids ? `${idPrefix}-note-hint` : undefined}
              data-jump={jumpTo?.note}
              {...mark("data-bn-note")}
            >
              <p style={accentStyle}>หมายเหตุ</p>
              <p className="text-gray-400">{noteHint}</p>
            </div>
          ))}
      </div>

      {page.closing && closingBlock && !measuring && (
        // Pinned from the sheet's top, above the signatures (the receipt's payment row).
        <div data-testid={`${idPrefix}-closing-block`} className="bn-closing" style={{ top: closingBlock.topPx }}>
          {closingBlock.content}
        </div>
      )}
      {page.closing && !measuring && (
        signatures.length === 3 ? (
          // The quotation's foot: three blocks in ONE row, each a sign box and (unless `dateBox` is false) a date box (step 5.2).
          <div data-testid={`${idPrefix}-signatures`} className="bn-sign bn-sign-3">
            {signatures.map((signature, i) => (
              <SignatureBlock key={i} signature={signature} jump={jumpTo?.signatures?.[i]} />
            ))}
          </div>
        ) : signatures.length === 1 ? (
          // ONE block: the sole signer's (the job sheet's — the customer who received the service, who signs by hand), drawn flush right in the place our block has on the two-block foot.
          <div data-testid={`${idPrefix}-signatures`} className="bn-sign">
            <Signature party={signatures[0].party} role={signatures[0].role} imageUrl={signatures[0].imageUrl} dateText={signatures[0].dateText} ours jump={jumpTo?.signatures?.[0]} dateJump={jumpTo?.signatureDates?.[0]} />
          </div>
        ) : (
          <div data-testid={`${idPrefix}-signatures`} className="bn-sign">
            <Signature party={signatures[0].party} role={signatures[0].role} imageUrl={signatures[0].imageUrl} dateText={signatures[0].dateText} jump={jumpTo?.signatures?.[0]} dateJump={jumpTo?.signatureDates?.[0]} />
            <Signature party={signatures[1].party} role={signatures[1].role} imageUrl={signatures[1].imageUrl} dateText={signatures[1].dateText} ours jump={jumpTo?.signatures?.[1]} dateJump={jumpTo?.signatureDates?.[1]} />
          </div>
        )
      )}
      {count > 1 && !measuring && (
        <p data-testid={`${idPrefix}-page-number`} className="bn-pageno">
          หน้าที่ {index + 1}/{count}
        </p>
      )}
    </section>
  );
}

/**
 * The customer block's optional lines (`buyer.linesAfterName` / `linesAtEnd`): each non-blank one a plain `<p>`. A paper that
 * gives none (every accounting paper) renders nothing here, so its markup stays byte for byte what it was.
 */
function extraLines(lines: string[] | undefined): ReactNode {
  if (!lines) return null;
  return lines.map((line, i) => (line.trim() === "" ? null : <p key={i}>{line}</p>));
}

/** The heading every sheet repeats: our company and the customer on the left, the title and the details on the right. */
function Heading({ ctx, original, ids, jump }: { ctx: PaperContext; original: boolean; ids: boolean; jump: SheetPaperJump | undefined }) {
  const { idPrefix, accentStyle, title, titleSize, copyWords, details, detailsAfter, seller, buyerLabel, buyer, logoAbove } = ctx;
  const sellerBranch = branchLabel(seller.branchCode);
  const buyerBranch = branchLabel(buyer.branch);
  const contact = [seller.phone && `โทร. ${seller.phone}`, seller.email].filter(Boolean).join(" · ");
  const id = (name: string) => (ids ? `${idPrefix}-${name}` : undefined);
  // Our company's lines — the same whether the logo sits beside them or above them.
  const sellerLines = (
    <div className="min-w-0">
      <p data-testid={id("seller-name")}>
        {seller.name || "— ยังไม่ได้ตั้งชื่อบริษัท —"}
        {sellerBranch && <> <span>({sellerBranch})</span></>}
      </p>
      <p data-testid={id("seller-address")} className="whitespace-pre-line">{breakAtDistrict(spaceAddressLabels(seller.address))}</p>
      <p className="tabular-nums">เลขประจำตัวผู้เสียภาษี {formatTaxIdPlain(seller.taxId) || "—"}</p>
      {contact && <p>{contact}</p>}
    </div>
  );
  return (
    <div className="bn-head">
      <div className="bn-head-left min-w-0">
        {logoAbove ? (
          <>
            {/* The logo ABOVE our name — the quotation's (the owner, 2026-12-16), then the purchase order's, the job sheet's and the five accounting papers' (2026-12-18). It leads to the logo picker when the paper has a jump.logo (E.3); never an item picture (no data-bn-picture). */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logoAbove} alt="โลโก้บริษัท" className="bn-logo-above" data-jump={jump?.logo} />
            {sellerLines}
          </>
        ) : (
          <div className="flex items-start gap-3">
            <SellerLogo />
            {sellerLines}
          </div>
        )}
        <div className="bn-customer min-w-0" data-jump={jump?.buyer}>
          <p style={accentStyle}>{buyerLabel}</p>
          <p data-testid={id("buyer-name")}>
            {buyer.name || "—"}
            {buyerBranch && <> <span>({buyerBranch})</span></>}
          </p>
          {extraLines(buyer.linesAfterName)}
          {buyer.address && (
            <p data-testid={id("buyer-address")} className="whitespace-pre-line">
              {breakAtDistrict(spaceAddressLabels(buyer.address))}
            </p>
          )}
          {buyer.taxId && <p className="tabular-nums">เลขประจำตัวผู้เสียภาษี {formatTaxIdPlain(buyer.taxId)}</p>}
          {extraLines(buyer.linesAtEnd)}
        </div>
      </div>

      <div className="shrink-0">
        <p className={`bn-title${titleSize === "small" ? " bn-title-small" : ""} text-center`} style={accentStyle}>{title}</p>
        {copyWords && (
          <p data-testid={id("copy-label")} className="bn-copy-word text-center" style={accentStyle}>{original ? copyWords.original : copyWords.duplicate}</p>
        )}
        <dl className="bn-details tabular-nums">
          <DetailRows rows={details} accentStyle={accentStyle} jump={jump?.details} />
        </dl>
        {detailsAfter.length > 0 && (
          <dl className="bn-details-after tabular-nums">
            <DetailRows rows={detailsAfter} accentStyle={accentStyle} jump={jump?.detailsAfter} />
          </dl>
        )}
      </div>
    </div>
  );
}

/**
 * The label / value pairs of a details list: the label in the accent colour, the value in black. `jump` (by the row's place):
 * where a click on the row's label AND on its value leads — none for a row the list does not name.
 */
function DetailRows({ rows, accentStyle, jump }: { rows: SheetPaperRow[]; accentStyle: { color: string }; jump?: readonly (string | undefined)[] }) {
  return (
    <>
      {rows.map((row, i) => (
        <Fragment key={i}>
          <dt style={accentStyle} data-jump={jump?.[i]}>{row.label}</dt>
          {/* A blank value of a `blank` row is a line to write on (the job sheet's technician, written by hand); any other value prints as it is. */}
          <dd data-jump={jump?.[i]}>{row.blank && row.value.trim() === "" ? <span className="bn-blank" aria-hidden="true" /> : row.value}</dd>
        </Fragment>
      ))}
    </>
  );
}

/**
 * The table: its head, and the units given — each unit's first row is marked for the measuring copy. `pieces` (by the
 * unit's place in `units`) are the rows that are split over sheets: only the lines of that piece are drawn.
 */
function ItemsTable({
  units,
  pieces,
  idPrefix,
  ids,
  measuring,
  taxColumns,
  discountColumn,
  jump,
}: {
  units: TableUnit[];
  pieces?: Record<number, Piece>;
  idPrefix: string;
  ids: boolean;
  measuring: boolean;
  /** With ภาษี and หัก ณ ที่จ่าย or without them — see `SheetPaperProps.taxColumns`. */
  taxColumns: boolean;
  /** With ส่วนลด or without it — see `SheetPaperProps.discountColumn`. */
  discountColumn: boolean;
  /** The click-to-jump regions of the real sheets (undefined on the measuring copy and on every accounting paper). */
  jump?: SheetPaperJump;
}) {
  const unitMark: Record<string, string> = measuring ? { "data-bn-unit": "" } : {};
  const columns = itemColumns(taxColumns, discountColumn);
  const span = columns.labels.length;
  return (
    <table className="bn-items tabular-nums" data-testid={ids ? `${idPrefix}-paper-items` : undefined} {...(measuring ? { "data-bn-table": "" } : {})}>
      <colgroup>
        {columns.widths.map((w, i) => (
          <col key={i} style={{ width: `${w}%` }} />
        ))}
      </colgroup>
      <thead data-jump={jump?.items}>
        <tr>
          {columns.labels.map((c, i) => (
            <th key={i} className={columns.headAlign[i]}>
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {units.map((u, k) => (
          <Fragment key={u.key}>
            {/* A row that goes on from the sheet before has its invoice's sub-heading there, not again here. */}
            {u.subhead && !pieces?.[k]?.continued && (
              <tr className="bn-subhead" {...unitMark}>
                <td colSpan={span}>
                  ใบแจ้งหนี้ {u.subhead.docNo} · {formatSlashDate(u.subhead.issueDate)}
                  {u.subhead.inclusive && " · ราคารวมภาษี"}
                </td>
              </tr>
            )}
            {/* The row's picture follows it on THIS sheet: the row gives up its rule and the picture's row carries it. When the picture
                is on the next sheet (a row split over sheets) the row keeps its rule. */}
            {u.row && (
              <ItemRow
                row={u.row}
                unitMark={u.subhead ? {} : unitMark}
                piece={pieces?.[k]}
                withPicture={units[k + 1]?.picture?.number === u.row.number}
                columns={columns}
                jump={jump?.rows?.[u.row.number]}
              />
            )}
            {u.picture && (
              // An item's picture, in a row of its own: an empty first cell, then ONE cell over the other columns (eight; fewer by every column left out).
              <tr className="bn-pic" data-jump={jump?.rows?.[u.picture.number]} {...unitMark}>
                <td />
                <td colSpan={span - 1}>
                  {itemPicture(u.picture)}
                </td>
              </tr>
            )}
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}

/**
 * The documents' table (the receipt's): its head, and the rows given — each row is one unit of the measuring copy.
 * A document's row has a cell per column; a detail line has an empty first cell and ONE cell from the second column to the end.
 * `jump` (the real sheets only — undefined on the measuring copy and on every paper with no jump): the head carries `jump.tableHead` and each row
 * the entry of `jump.tableRows` under its key, document rows and detail rows alike.
 */
function DocsTable({
  table,
  rows,
  idPrefix,
  ids,
  measuring,
  jump,
}: {
  table: SheetPaperTable;
  rows: SheetPaperTableRow[];
  idPrefix: string;
  ids: boolean;
  measuring: boolean;
  jump?: SheetPaperJump;
}) {
  const unitMark: Record<string, string> = measuring ? { "data-bn-unit": "" } : {};
  const { columns } = table;
  // Looked up by OWN key: a row keyed "constructor" must not read Object's.
  const rowJump = (key: string): string | undefined =>
    jump?.tableRows && Object.prototype.hasOwnProperty.call(jump.tableRows, key) ? jump.tableRows[key] : undefined;
  return (
    <table className={table.className} data-testid={ids ? `${idPrefix}-paper-docs` : undefined} {...(measuring ? { "data-bn-table": "" } : {})}>
      <colgroup>
        {columns.map((c, i) => (
          <col key={i} style={{ width: `${c.width}%` }} />
        ))}
      </colgroup>
      <thead data-jump={jump?.tableHead}>
        <tr>
          {columns.map((c, i) => (
            <th key={i} className={`text-${c.headAlign}`}>
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) =>
          r.cells ? (
            <tr key={r.key} className={`bn-docrow${r.ruleAfter ? " bn-ruled" : ""}`} data-jump={rowJump(r.key)} {...unitMark}>
              {columns.map((c, i) => (
                <td key={i} className={`text-${c.cellAlign}`}>
                  {r.cells?.[i] ?? ""}
                </td>
              ))}
            </tr>
          ) : (
            <tr key={r.key} className={`bn-detailrow${r.ruleAfter ? " bn-ruled" : ""}`} data-jump={rowJump(r.key)} {...unitMark}>
              <td />
              <td colSpan={Math.max(1, columns.length - 1)} className="text-left">
                {r.detail ?? ""}
              </td>
            </tr>
          ),
        )}
      </tbody>
    </table>
  );
}

/** A line of a split row: a block of its own that cannot wrap again; an empty one keeps its height (a non-breaking space). */
const pieceLine = (line: string, i: number) => (
  <span key={i} className="block whitespace-nowrap">
    {/^\s*$/.test(line) ? "\u00a0" : line}
  </span>
);

/** The size class of an item's picture; none for the full size. */
const pictureSizeClass = (r: PaperRow) => (r.imageSize ? ` bn-pic-${r.imageSize === "small" ? "s" : "m"}` : "");

/** An item's picture; `place` is where it stands inside the item's row (none = the picture's own row). */
const itemPicture = (r: PaperRow, place?: "right" | "name") => (
  // eslint-disable-next-line @next/next/no-img-element
  <img key="pic" data-bn-picture="" alt="" src={r.imageUrl} className={`bn-pic-img${place ? ` bn-pic-${place}` : ""}${pictureSizeClass(r)}`} />
);

function ItemRow({
  row: r,
  unitMark,
  piece,
  withPicture = false,
  columns,
  jump,
}: {
  row: PaperRow;
  unitMark: Record<string, string>;
  piece?: Piece;
  withPicture?: boolean;
  /** The table's columns: a row has one cell for each, in the same order. */
  columns: ItemColumns;
  /** Where a click on the row leads (the quotation's editor): the same on every piece of a row split over sheets. */
  jump?: string;
}) {
  // A picture standing inside the row, right of the text or under the name.
  const place = r.imageUrl && r.imageUrl.trim() !== "" ? r.imagePosition : undefined;
  const details = r.detailLines?.map((line, i) => (
    <span key={i} className="block whitespace-pre-line">{line}</span>
  ));
  const cells: ReactNode[] = [
    r.number,
    // The name, then each detail line (a machine's serial numbers…) on a line of its own; with none, the name alone.
    place === "right" ? (
      <>
        {itemPicture(r, place)}
        {r.name}
        {details}
      </>
    ) : place === "name" ? (
      <>
        <span className="block" data-bn-name="">{r.name}</span>
        {itemPicture(r, place)}
        {details}
      </>
    ) : details && details.length > 0 ? (
      <>
        {r.name}
        {details}
      </>
    ) : (
      r.name
    ),
    r.qty.toLocaleString("en-US", { maximumFractionDigits: 2 }),
    r.unit,
    formatSatang(r.unitPriceSatang),
    r.discountSatang > 0 ? formatSatang(r.discountSatang) : "",
    r.vatText,
    r.whtText,
    formatSatang(r.valueSatang),
  ];
  if (piece) {
    // A row split over sheets: this sheet's lines of its text; the figures are on the first piece only.
    if (piece.continued) cells.fill("");
    const drawn: ReactNode[] = piece.lines.map(pieceLine);
    // The picture goes with the name, on the first piece only.
    if (place && !piece.continued) drawn.splice(place === "name" ? (piece.nameLines ?? 1) : 0, 0, itemPicture(r, place));
    cells[1] = drawn;
  }
  // The cell a split row's right-hand picture is placed in (its lines cannot wrap round a float).
  const pictureCell = piece && !piece.continued && place === "right";
  // A table without some columns (`taxColumns` / `discountColumn` false): the cells of the columns that are gone are not drawn.
  return (
    <tr className={withPicture ? "bn-row bn-row-pic" : "bn-row"} data-jump={jump} {...unitMark}>
      {columns.keep.map((at, i) => (
        <td key={i} className={pictureCell && at === 1 ? `${columns.cellAlign[i]} bn-pic-cell` : columns.cellAlign[i]} style={i === SIXTH_CELL_AT && at > SIXTH_CELL_AT ? LATER_CELL_PADDING : undefined}>
          {cells[at]}
        </td>
      ))}
    </tr>
  );
}

/**
 * The totals in the sample's three groups, the amount in words on the left, and the "prices include VAT" line.
 * A credit note's paper puts three values of its own above them (original, correct, difference) and an empty row (`gap`: a
 * non-breaking space, so it keeps a line's height — no label, no amount, no บาท); those rows, and the รวมเป็นเงิน after the
 * gap, are spaced a `.bn-trow-b` apart, as the sample's 17.1 pt pitch is.
 */
function Totals({
  figures,
  accentStyle,
  idPrefix,
  measuring,
  ids,
  withTable = false,
  jump,
}: {
  figures: BillingPaperFigures;
  accentStyle: { color: string };
  idPrefix: string;
  measuring: boolean;
  ids: boolean;
  /** The paper has the documents' table (its first line sits a little lower). */
  withTable?: boolean;
  /** Where a click on the totals box leads (the quotation's editor). */
  jump?: string;
}) {
  // The tax group begins with the first of its rows that is there: "exempt" on every accounting paper (so nothing moves for them),
  // "vat" on the quotation's, which prints neither exempt nor taxable (the owner, 2026-12-15) — it gets the same gap above it.
  const firstTaxKey = figures.rows.find((r) => TAX_GROUP.has(r.key))?.key;
  return (
    <div {...(measuring ? { "data-bn-totals": "" } : {})}>
      <div data-testid={ids ? `${idPrefix}-paper-totals` : undefined} data-jump={jump} className={`bn-totals tabular-nums${withTable ? " bn-docs-totals" : ""}`}>
        {figures.rows.map((r, i) => (
          <Fragment key={r.key}>
            {figures.rows[i - 1]?.key === "grand" && <div data-testid={ids ? `${idPrefix}-totals-rule` : undefined} aria-hidden="true" className="bn-trule" />}
            {/* The sample's lighter rule, right before the row that asks for it — its margins are the whole gap, so that row has none of its own. */}
            {r.ruleBefore && <div data-testid={ids ? `${idPrefix}-totals-rule-light` : undefined} aria-hidden="true" className="bn-trule-light" />}
            <div
              data-row={r.key}
              className={`bn-trow${
                r.text !== undefined
                  ? " bn-trow-text"
                  : r.ruleBefore
                    ? ""
                    : r.key === firstTaxKey
                      ? " bn-trow-b1"
                      : TAX_GROUP.has(r.key) || ADJUSTMENT_GAPPED.has(r.key) || (r.key === "subtotal" && figures.rows[i - 1]?.key === "gap")
                        ? " bn-trow-b"
                        : ""
              }`}
            >
              {r.key === "gap" ? (
                // The credit note's empty row: a line's height and nothing else — no label, no amount, no บาท.
                <span aria-hidden="true">{"\u00a0"}</span>
              ) : (
                <>
                  {r.key === "grand" ? (
                    <span data-testid={ids ? `${idPrefix}-baht-text` : undefined} className="bn-baht">({bahtText(satangToBaht(figures.grandTotalSatang))})</span>
                  ) : (
                    <span />
                  )}
                  <span className="bn-tl text-right" style={accentStyle}>{r.label}</span>
                  {r.text !== undefined ? (
                    // A text in the amount's place, over the amount and บาท columns (right edge where บาท ends): no บาท of its own.
                    <span data-amount="" className="bn-ta bn-ttext text-right">{r.text}</span>
                  ) : (
                    <>
                      <span data-amount="" className="bn-ta text-right">{formatSatang(r.amountSatang)}</span>
                      <span className="bn-tb">บาท</span>
                    </>
                  )}
                </>
              )}
            </div>
          </Fragment>
        ))}
      </div>
      {figures.allInclusive && <p className="mt-2">{ALL_INCLUSIVE_NOTE}</p>}
    </div>
  );
}

/**
 * The name row of a block with no name to print: a row of plain dots to write the name over by hand — no brackets (the owner,
 * 2026-12-15). More dots than the widest sign box (180 px) holds: CS ChatThai's "." is 0.192 em = 2.88 px at the paper's 15 px, so
 * 180 px is 62 of them; this is 64. The name row never wraps and clips what does not fit (`white-space: nowrap; overflow: hidden`
 * in the stylesheet), so each box — the customer's 128 px, a solo one's 180 px — is filled right across, whatever its width.
 */
const BLANK_NAME = ".".repeat(64);

/**
 * One of the three blocks of the quotation's foot: "ในนาม …" (empty, but holding its line's height, for the salesperson's block) over
 * a pair of boxes, [sign | date] — or the sign box alone when `dateBox` is false. Each box has a ROOM above its line (the sign box's
 * holds the signature picture; the date box's is empty — the date is written by hand). Under the sign line: the name as it is, no brackets
 * (or a row of dots to write it in), then the role.
 */
function SignatureBlock({ signature, jump }: { signature: SheetPaperSignature; jump: string | undefined }) {
  const { party, role, imageUrl, name, nameRow, dateBox = true } = signature;
  return (
    <div className={dateBox ? "bn-sig-3" : "bn-sig-3 bn-sig-solo"} data-jump={jump}>
      <p className="bn-sig-party">{party || "\u00a0"}</p>
      <div className="bn-sig-pair">
        <div className="bn-sig-box">
          <div className="bn-sig-room">
            {imageUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={cloudinaryResized(imageUrl, 480) ?? imageUrl} alt={name ? `ลายเซ็น ${name}` : "ลายเซ็น"} data-bn-signature="" className="bn-sig-img" />
            )}
          </div>
          <div className="bn-sig-line" />
          {(name || nameRow) && <p className="bn-sig-name">{name || BLANK_NAME}</p>}
          <p>{role}</p>
        </div>
        {dateBox && (
          // The date box: a line to write the date on, blank — nothing is printed over it.
          <div className="bn-sig-box">
            <div className="bn-sig-room" />
            <div className="bn-sig-line" />
            <p>วันที่</p>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * "ในนาม …" over a pair of lines — one to sign on for the role, one for the
 * date — as the sample has it. The customer's side is flush left, ours flush
 * right (`ours` is that placement: the ONE-block foot's sole signer — the job sheet's customer — takes it too).
 *
 * The accounting papers may stand a signature PICTURE on the sign line and write a DATE on the วันที่ line (the owner, 2026-12-16): each
 * is a holder that is the box's first child, taken out of the flow (`position: absolute; bottom: 100%` — its bottom edge is the line) in
 * the room the pair already has above its lines (75.3 px), and the box that holds one wears `bn-sig-signed` (`position: relative`, the
 * holder's anchor). Nothing else on the sheet moves. With neither given the markup is exactly what it always was — no class, no element.
 * The picture is `data-bn-signature`, so `prepareForPrint` waits for it; no name is ever drawn.
 *
 * The purchase order's editor (step P.1) may give the block a `jump` (on its outer `div`) and its date box a `dateJump` (on the second box of
 * the pair, which lies inside the block: a click on it finds the date's own value first through `closest()`). Neither given, nothing is written.
 */
function Signature({
  party,
  role,
  ours = false,
  imageUrl,
  dateText,
  jump,
  dateJump,
}: {
  party: string;
  role: string;
  ours?: boolean;
  imageUrl?: string;
  dateText?: string;
  /** Where a click on the block leads (the purchase order's editor, step P.1) — on the block's outer `div`. */
  jump?: string;
  /** Where a click on the DATE box leads: on the second box of the pair, so it is found before the block's own `jump`. */
  dateJump?: string;
}) {
  return (
    <div className={ours ? "bn-sig-right ml-auto" : undefined} data-jump={jump}>
      <p>{party}</p>
      <div className="bn-sig-pair">
        <div className={imageUrl ? "bn-sig-box bn-sig-signed" : "bn-sig-box"}>
          {imageUrl && (
            <div className="bn-sig-over">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={cloudinaryResized(imageUrl, 480) ?? imageUrl} alt="ลายเซ็น" data-bn-signature="" />
            </div>
          )}
          <div className="bn-sig-line" />
          <p>{role}</p>
        </div>
        <div className={dateText ? "bn-sig-box bn-sig-signed" : "bn-sig-box"} data-jump={dateJump}>
          {dateText && <div className="bn-sig-when">{dateText}</div>}
          <div className="bn-sig-line" />
          <p>วันที่</p>
        </div>
      </div>
    </div>
  );
}
