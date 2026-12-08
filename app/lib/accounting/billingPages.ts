/**
 * How the billing note (ใบวางบิล) is cut into A4 sheets — the pure part. The
 * browser can neither repeat the heading on every page nor count pages, so the
 * paper paginates itself: it MEASURES its parts (measureBillingPaper.ts, in the
 * real layout with the real font) and this function says which part goes on
 * which sheet. The rules are FlowAccount's, read off the owner's samples
 * (2026-12-07):
 *
 *  1. Every sheet carries the whole heading; the table head starts every sheet
 *     that has rows.
 *  2. Items fill a sheet in order. A row is never split. An invoice's
 *     sub-heading is glued to its first row (`glueUnits`), so it never ends a
 *     sheet alone.
 *  3. The totals are never split: if they do not fit under the last rows they go
 *     to the next sheet, under a repeated table head with no rows (sample16).
 *  4. หมายเหตุ, the note and the signatures are ONE closing unit on the LAST
 *     sheet; the signatures are pinned at the sheet's foot. When the totals (and
 *     note) leave no room above them the closing unit gets a sheet of its own —
 *     the heading, the note, the signatures, no table head (sample12).
 *
 * Everything is in px at 96 dpi (1 pt = 4/3 px; the sample is A4 = 595.28 x
 * 841.89 pt). The sheet's constants live here so the stylesheet and the
 * paginator cannot drift apart.
 */

const PT = 4 / 3;

export const BILLING_SHEET = {
  /** A4 is 297 mm; a hair less, so rounding can never spill a blank page after a sheet. */
  heightMm: 296,
  /** The sample's margin: text and table from x = 36 pt to 559.3 pt. */
  sideMarginMm: 12.7,
  /**
   * How far down a sheet the table, the totals and the note may reach. The
   * sample's rows stop 788 pt from the top: in its 12-item sample the totals end
   * at 787.7 and fit, a 17th row would end at 788.85 and did not. Our own sheet,
   * measured in Chrome with the same items, ends those two at 787.5 and 788.6 —
   * the limit sits between them (the middle), so the same two decisions are made.
   */
  bodyBottomPx: 788.05 * PT,
  /** Where "ในนาม …" (the signatures' first line) starts: its baseline is the sample's 716.5 pt. */
  signTopPx: 944.5,
  /** The least gap between the closing unit's note and the signatures. */
  signGapPx: 48,
  /** "หน้าที่ n/N": its line's top — the baseline sits at the sample's 825.5 pt. */
  pageNumberTopPx: 1089.8,
  /**
   * The สำเนา's mark (owner, 2026-12-08): a small purple right-angled triangle in
   * the BOTTOM-RIGHT corner of every sheet of the copy (it went live at the bottom
   * left first; the owner moved it). Its right angle sits `insetMm` in from the
   * paper's right and bottom edges — inside what a printer prints (FlowAccount's
   * own corner sits 4–6 mm in) — and the whole of it stays 2.7 mm outside the
   * 12.7 mm margin, where the totals' figures and our signatures end, and below
   * everything on the sheet. Nothing else is in that corner.
   */
  copyCorner: { insetMm: 4, sizeMm: 6 },
} as const;

/** The room under a sheet's heading: for the table + totals, and for all that sits above the signatures. */
export function billingBodyLimits(bodyTopPx: number): { bodyLimit: number; closingLimit: number } {
  return {
    bodyLimit: BILLING_SHEET.bodyBottomPx - bodyTopPx,
    closingLimit: BILLING_SHEET.signTopPx - BILLING_SHEET.signGapPx - bodyTopPx,
  };
}

export interface PaginatorInput {
  /** Room for the table head + rows + totals, under the heading. */
  bodyLimit: number;
  /** Room for everything above the signatures — the closing unit has to end inside it. */
  closingLimit: number;
  /** The table's head (its rules included). */
  tableHead: number;
  /** Each unit's height: a row, or a sub-heading glued to its first row. */
  units: readonly number[];
  /** The totals block, with the gap above it (and the "prices include VAT" line). */
  totals: number;
  /** หมายเหตุ + the note, with the gap above it; 0 when there is no note. */
  note: number;
}

export interface PaperPage {
  /** The units `[from, to)` on this sheet. */
  from: number;
  to: number;
  /** The table's head row (rows, or none under the totals of sample16). */
  tableHead: boolean;
  totals: boolean;
  /** หมายเหตุ + note + the signatures + this is the copy's last sheet. */
  closing: boolean;
}

/** A measured height that is not a usable number counts as nothing. */
const px = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);
/** Float error must not decide whether a part that fits exactly fits. */
const EPS = 1e-6;

/** A unit is its sub-heading and its first row together; a row with no sub-heading is itself. */
export function glueUnits(parts: readonly { subhead: number; row: number }[]): number[] {
  return parts.map((p) => px(p.subhead) + px(p.row));
}

export function paginateBillingPaper(input: PaginatorInput): PaperPage[] {
  const bodyLimit = Number.isFinite(input.bodyLimit) ? input.bodyLimit : 0;
  const closingLimit = Number.isFinite(input.closingLimit) ? input.closingLimit : 0;
  const tableHead = px(input.tableHead);
  const totals = px(input.totals);
  const note = px(input.note);
  const units = input.units;

  const pages: PaperPage[] = [];
  let page: PaperPage = { from: 0, to: 0, tableHead: true, totals: false, closing: false };
  let used = tableHead;

  // 1 + 2: the rows, in order. The first row of a sheet always goes on it, however tall:
  // a row is never split, and this keeps the loop moving.
  for (let i = 0; i < units.length; i++) {
    const h = px(units[i]);
    if (page.to > page.from && used + h > bodyLimit + EPS) {
      pages.push(page);
      page = { from: i, to: i, tableHead: true, totals: false, closing: false };
      used = tableHead;
    }
    used += h;
    page.to = i + 1;
  }

  // 3: the totals, whole — or on the next sheet under a repeated head.
  // (A sheet that has no row yet keeps them — a head alone is no reason for another sheet.)
  if (page.to > page.from && used + totals > bodyLimit + EPS) {
    pages.push(page);
    page = { from: units.length, to: units.length, tableHead: true, totals: false, closing: false };
    used = tableHead;
  }
  page.totals = true;
  used += totals;

  // 4: the closing unit — the note above the signatures — or a sheet of its own.
  if (used + note > closingLimit + EPS) {
    pages.push(page);
    page = { from: units.length, to: units.length, tableHead: false, totals: false, closing: true };
  } else {
    page.closing = true;
  }
  pages.push(page);
  return pages;
}
