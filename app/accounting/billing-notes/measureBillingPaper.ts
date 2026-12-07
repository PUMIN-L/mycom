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
 * first row of each unit: an invoice's sub-heading, or a plain item), `data-bn-totals`,
 * `data-bn-note`.
 */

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

  const tops: number[] = [];
  for (const el of root.querySelectorAll<HTMLElement>("tr[data-bn-unit]")) tops.push(el.getBoundingClientRect().top);

  return {
    bodyTop: body.getBoundingClientRect().top - sheetRect.top,
    tableHead: tops.length ? tops[0] - tableRect.top : tableRect.height,
    units: tops.map((top, i) => (i + 1 < tops.length ? tops[i + 1] : tableRect.bottom) - top),
    totals: totalsBottom - tableRect.bottom,
    note: noteEl ? noteEl.getBoundingClientRect().bottom - totalsBottom : 0,
  };
}
