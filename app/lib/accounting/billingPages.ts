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
 *  2. Items fill a sheet in order. A row is not split — unless it is taller than
 *     an EMPTY sheet (a long description in a narrow column can be): then, and
 *     only then, it is split at a LINE of its text and goes on, line by line, over
 *     the next sheet(s) under the repeated head, so nothing is lost and nothing is
 *     printed twice (`tall`, `fromLine` / `toLine`). An invoice's sub-heading is
 *     glued to its first row (`glueUnits`), so it never ends a sheet alone. Rows
 *     that belong to the row before them (a receipt's detail lines under their
 *     document, `keepWithPrevious`) are one BLOCK with it: a block that does not
 *     fit in the room left on a sheet starts the next sheet whole — unless it is
 *     taller than an empty sheet, when it is broken between its rows.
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
  /**
   * The quotation's mark (the owner's orange FlowAccount sample, 2026-12-12): a right-angled triangle in the accent colour in
   * the TOP-RIGHT corner of every sheet of a `single` paper, its right angle at the top right. Read off the sample's PDF
   * (A4 = 595.28 pt wide): the vertices are (517.28, 10.8), (577.28, 10.8) and (577.28, 78.3) pt from the page's top left —
   * so it is 60 pt wide and 67.5 pt tall, its top edge 10.8 pt under the paper's top and its right edge 18 pt in from the
   * paper's right. In pt, as the sample is; the stylesheet writes them as they are.
   */
  topCorner: { topPt: 10.8, rightPt: 18, widthPt: 60, heightPt: 67.5 },
} as const;

/**
 * The room under a sheet's heading: for the table + totals, and for all that sits above the signatures.
 * `closingTopPx` is where the closing part's own top is — the signatures' (the default), or, when something is pinned
 * above them (the receipt's payment row), that thing's top: the closing room ends `signGapPx` above it.
 */
export function billingBodyLimits(bodyTopPx: number, closingTopPx: number = BILLING_SHEET.signTopPx): { bodyLimit: number; closingLimit: number } {
  return {
    bodyLimit: BILLING_SHEET.bodyBottomPx - bodyTopPx,
    closingLimit: closingTopPx - BILLING_SHEET.signGapPx - bodyTopPx,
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
  /**
   * Only for the units taller than an empty sheet, by unit index: how many lines the row's text has, one line's height
   * and what the row takes besides its lines (the padding, the rule). Counts only — the module stays pure and knows no
   * words. A unit with no entry (or an entry that is no usable measure) is never split.
   */
  tall?: Readonly<Record<number, TallUnit>>;
  /**
   * By unit index: `true` = this unit belongs to the unit before it (a detail line under a receipt's document), so the
   * two are one block for the page break. The units are still measured, and sheets still cut, per unit (`from` / `to`
   * stay unit indexes). A unit whose entry is `false` or missing starts a block.
   * A block that does not fit in the room left on a sheet that already has units, but fits an EMPTY sheet (under the
   * table head), starts a new sheet. A block that does not fit even an empty sheet is not moved: its rows are dealt out one
   * by one, as always. Absent, or all `false`: the pages are exactly what they are without it.
   */
  keepWithPrevious?: readonly boolean[];
}

export interface TallUnit {
  lines: number;
  pitch: number;
  pad: number;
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
  /** The sheet's FIRST unit is the rest of a row begun on the sheet before: it starts at this line of its text. */
  fromLine?: number;
  /** The sheet's LAST unit goes on over the next sheet: it stops before this line of its text. */
  toLine?: number;
}

/** A measured height that is not a usable number counts as nothing. */
const px = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);
/** Float error must not decide whether a part that fits exactly fits. */
const EPS = 1e-6;

/**
 * The least number of lines a piece of a split row may have on a sheet. A row is split only if an empty sheet holds at
 * least this many lines of it, and it begins on a sheet that already has rows only if this many fit there — else it goes
 * to a new sheet. (Guards an absurd heading, so a row never makes thousands of sheets of one line.)
 */
export const MIN_SPLIT_LINES = 3;

/** Is a unit taller than what an EMPTY sheet holds under the table head — the only kind of row that is split? (The measurer asks it too.) */
export function isTallUnit(tableHead: number, unit: number, bodyLimit: number): boolean {
  return px(tableHead) + px(unit) > bodyLimit + EPS;
}

/** How many whole lines of `pitch` fit in `room` px. */
const linesIn = (room: number, pitch: number) => Math.floor((room + EPS) / pitch);

/** A tall entry is believed only when it is a real measure: whole lines, a line with a height. */
function usableTall(t: TallUnit | undefined): TallUnit | null {
  if (!t || !Number.isInteger(t.lines) || t.lines < 1 || !Number.isFinite(t.pitch) || t.pitch <= 0) return null;
  return { lines: t.lines, pitch: t.pitch, pad: px(t.pad) };
}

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
  const keep = input.keepWithPrevious?.some(Boolean) ? input.keepWithPrevious : undefined;

  const pages: PaperPage[] = [];
  let page: PaperPage = { from: 0, to: 0, tableHead: true, totals: false, closing: false };
  let used = tableHead;

  // 1 + 2: the rows, in order. The first row of a sheet always goes on it, however tall, and
  // this keeps the loop moving. A row is whole — unless it is taller than an EMPTY sheet and
  // the measure gave its lines: then it is dealt out line by line (below).
  for (let i = 0; i < units.length; i++) {
    const h = px(units[i]);
    // A block — this unit and the ones glued to it — that does not fit what is left of this sheet but fits an empty one
    // starts the next sheet whole. (The first block of a sheet cannot be moved: it is already at the top of it.)
    if (keep && !keep[i] && page.to > page.from) {
      let end = i + 1;
      while (end < units.length && keep[end]) end++;
      if (end > i + 1) {
        let blockH = 0;
        for (let k = i; k < end; k++) blockH += px(units[k]);
        if (used + blockH > bodyLimit + EPS && tableHead + blockH <= bodyLimit + EPS) {
          pages.push(page);
          page = { from: i, to: i, tableHead: true, totals: false, closing: false };
          used = tableHead;
        }
      }
    }
    const t = isTallUnit(tableHead, h, bodyLimit) ? usableTall(input.tall?.[i]) : null;
    if (t) {
      // `lead` — the sub-heading, if any, and the padding — is spent before the FIRST piece's lines; `t.pad` before every later one's.
      const lead = Math.max(0, h - t.lines * t.pitch);
      // An empty sheet must hold MIN_SPLIT_LINES lines under the head and the larger of the two, or the row is left whole.
      if (linesIn(bodyLimit - tableHead - Math.max(lead, t.pad), t.pitch) >= MIN_SPLIT_LINES) {
        if (page.to > page.from && linesIn(bodyLimit - used - lead, t.pitch) < MIN_SPLIT_LINES) {
          pages.push(page);
          page = { from: i, to: i, tableHead: true, totals: false, closing: false };
          used = tableHead;
        }
        let line = 0;
        for (;;) {
          const spent = line === 0 ? lead : t.pad;
          // As many whole lines as fit — at least one, so the loop always moves.
          const fit = Math.min(t.lines - line, Math.max(1, linesIn(bodyLimit - used - spent, t.pitch)));
          used += spent + fit * t.pitch;
          page.to = i + 1;
          line += fit;
          if (line >= t.lines) break;
          page.toLine = line;
          pages.push(page);
          page = { from: i, to: i + 1, tableHead: true, totals: false, closing: false, fromLine: line };
          used = tableHead;
        }
        continue;
      }
    }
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
