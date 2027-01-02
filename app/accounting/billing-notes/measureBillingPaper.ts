/**
 * Reads the billing note's parts off its hidden measuring copy — in the real
 * layout, with the real font — for the paginator (billingPages.ts). jsdom has no
 * layout, so the numbers here only mean something in a browser; the paper's tests
 * stand in for this function, and the measured result is checked in headless
 * Chrome against FlowAccount's PDFs.
 *
 * The measuring copy is ONE sheet of auto height holding the heading, the table
 * with ALL its rows, the totals and the note (the same markup, the same styles and
 * the same width as the printed sheets, so a row is as tall here as it will be
 * there). Every height comes from the positions of the elements — each unit runs
 * to the top of the next, the last to the table's foot — so the pieces add up to
 * the table exactly, whatever the browser does with collapsed borders.
 *
 * Markers: `data-bn-sheet`, `data-bn-body`, `data-bn-table`, `data-bn-unit` (the
 * first row of each unit: an invoice's sub-heading, or a plain item; an item's picture, in the row under it, is a unit of its
 * own), `data-bn-totals`, `data-bn-note`.
 *
 * A unit taller than an EMPTY sheet (a long description in a narrow column) is also
 * read line by line (`tall`, see readLines.ts): the paginator splits it at a line and
 * the sheets draw the lines of each piece. Only such a unit pays for that reading, so a
 * normal paper's measure is as it always was and carries no `tall`.
 */
import { billingBodyLimits, isTallUnit } from "../../lib/accounting/billingPages";
import { readLines } from "./readLines";

/** The text of a unit's item row, line by line as the browser wrapped it, and what the paginator needs to deal it out. */
export interface TallRow {
  /** The text of the row's รายละเอียด cell as the browser wrapped it, one entry per line ("" = an empty line). */
  lines: string[];
  /** One line's height, px. */
  pitch: number;
  /** What a row takes besides its lines (the cell's padding, the rule), px — a picture under the name is not in it. */
  pad: number;
  /** A row with a picture inside it: the lines its first piece must hold. */
  firstLines?: number;
  /** A picture under the name: how many of `lines` are the name's (the picture is drawn after them). */
  nameLines?: number;
}

export interface BillingPaperMeasure {
  /** How far down the sheet the table starts (the heading and its gap). */
  bodyTop: number;
  /** The table's head, its rules included. */
  tableHead: number;
  /** Each unit — a row, or a sub-heading with its first row. */
  units: number[];
  /** The totals block, the gap above it included. */
  totals: number;
  /** หมายเหตุ + the note, the gap above it included; 0 when there is no note. */
  note: number;
  /** Only the units taller than an empty sheet's room (index → its text, line by line). Absent when there is none. */
  tall?: Record<number, TallRow>;
}

export function measureBillingPaper(root: HTMLElement): BillingPaperMeasure | null {
  const sheet = root.querySelector<HTMLElement>("[data-bn-sheet]");
  const body = root.querySelector<HTMLElement>("[data-bn-body]");
  const table = root.querySelector<HTMLElement>("[data-bn-table]");
  const totals = root.querySelector<HTMLElement>("[data-bn-totals]");
  if (!sheet || !body || !table || !totals) return null;

  const sheetRect = sheet.getBoundingClientRect();
  // Not laid out (display: none, a detached tree, no layout engine): there is nothing to read.
  if (!(sheetRect.width > 0)) return null;

  const tableRect = table.getBoundingClientRect();
  const totalsBottom = totals.getBoundingClientRect().bottom;
  const noteEl = root.querySelector<HTMLElement>("[data-bn-note]");

  const unitEls = [...root.querySelectorAll<HTMLElement>("tr[data-bn-unit]")];
  const tops = unitEls.map((el) => el.getBoundingClientRect().top);

  const bodyTop = body.getBoundingClientRect().top - sheetRect.top;
  const tableHead = tops.length ? tops[0] - tableRect.top : tableRect.height;
  const units = tops.map((top, i) => (i + 1 < tops.length ? tops[i + 1] : tableRect.bottom) - top);
  const measure: BillingPaperMeasure = {
    bodyTop,
    tableHead,
    units,
    totals: totalsBottom - tableRect.bottom,
    note: noteEl ? noteEl.getBoundingClientRect().bottom - totalsBottom : 0,
  };

  // The units that do not fit an empty sheet: their lines are read (slow-ish — a normal paper never gets here).
  const { bodyLimit } = billingBodyLimits(bodyTop);
  units.forEach((height, i) => {
    if (!isTallUnit(tableHead, height, bodyLimit)) return;
    const row = readTallRow(unitEls[i], i + 1 < tops.length ? tops[i + 1] : tableRect.bottom);
    if (row) (measure.tall ??= {})[i] = row;
  });
  return measure;
}

/**
 * The item row of a unit and its lines. The unit's first tr is the row itself, or an invoice's sub-heading — then the item
 * row is the tr after it. A sub-heading with no row of its own (an invoice with no items: the next tr starts another unit)
 * has none, and a cell whose line height is no number cannot be told into lines: both give null, and the paginator then
 * leaves the row whole, as it always did.
 */
function readTallRow(unitEl: HTMLElement, unitBottom: number): TallRow | null {
  let rowEl: Element | null = unitEl;
  if (unitEl.classList.contains("bn-subhead")) {
    rowEl = unitEl.nextElementSibling;
    if (!rowEl || rowEl.tagName !== "TR" || rowEl.hasAttribute("data-bn-unit")) return null;
  }
  const cell = rowEl.children[1];
  if (!(cell instanceof HTMLElement) || cell.tagName !== "TD") return null;
  const pitch = parseFloat(getComputedStyle(cell).lineHeight);
  if (!Number.isFinite(pitch) || pitch <= 0) return null;
  const lines = readLines(cell, pitch);
  if (lines.length === 0) return null;
  const rest = unitBottom - rowEl.getBoundingClientRect().top - lines.length * pitch;

  // A picture inside the row. One not loaded yet has no height; the load listener measures again.
  const picture = cell.querySelector<HTMLElement>("img[data-bn-picture]");
  if (picture?.classList.contains("bn-pic-name")) {
    const name = cell.querySelector<HTMLElement>("[data-bn-name]");
    const nameLines = name ? readLines(name, pitch).length : 1;
    const style = getComputedStyle(picture);
    // A continued piece has no picture: only the first piece spends its height (the paginator's `lead` holds it).
    const taken = picture.getBoundingClientRect().height + (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0);
    return { lines, pitch, pad: Math.max(0, rest - taken), nameLines, firstLines: nameLines + 1 };
  }
  const pad = Math.max(0, rest);
  if (!picture) return { lines, pitch, pad };
  const textTop = cell.getBoundingClientRect().top + (parseFloat(getComputedStyle(cell).paddingTop) || 0);
  // The 0.01: float error must not ask for a line more.
  const firstLines = Math.max(1, Math.ceil((picture.getBoundingClientRect().bottom - textTop - 0.01) / pitch));
  return { lines, pitch, pad, firstLines };
}
