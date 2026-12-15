/**
 * How the billing note's items are laid out on A4 sheets — the pure part
 * (app/lib/accounting/billingPages.ts), as FlowAccount's multi-page samples do it
 * (the owner, 2026-12-07):
 *  • every page repeats the heading, and the table head starts every page that has
 *    rows; a row is never split (unless it is taller than an empty sheet and the measure gave its lines — the last
 *    describe); an invoice's sub-heading moves with its first row;
 *  • the totals are never split — when they do not fit they go to the next page under
 *    a repeated head (sample16);
 *  • หมายเหตุ + the note + the signatures are ONE closing unit on the last page, the
 *    signatures pinned at the foot — when the note has no room above them the closing
 *    unit gets a page of its own, with no table head (sample12).
 * Heights are px as the browser measured them; the rows here are 41.67 px (31.25 pt, a
 * two-line row of the sample), the head 24 px, the totals 207 px (155 pt).
 */
import { describe, it, expect } from "vitest";
import {
  BILLING_SHEET,
  billingBodyLimits,
  glueUnits,
  MIN_SPLIT_LINES,
  paginateBillingPaper,
  type PaperPage,
} from "@/app/lib/accounting/billingPages";
import { RECEIPT_PAY } from "@/app/accounting/billing-notes/billingPaperStyle";

const ROW = 41.67;
/** The sample's geometry: the table starts 319.4 px under the sheet's top. */
const LIMITS = billingBodyLimits(319.4);
const base = { ...LIMITS, tableHead: 24, totals: 207, note: 52 };
const rows = (n: number, h = ROW) => Array.from({ length: n }, () => h);

const closingOnly = (from: number): PaperPage => ({ from, to: from, tableHead: false, totals: false, closing: true });

describe("billingBodyLimits — the room under the heading", () => {
  it("the table, the totals and the note may reach 788 pt (0.75 in above the sheet's foot); the closing unit must end above the signatures, a gap clear of them", () => {
    expect(BILLING_SHEET.bodyBottomPx).toBeCloseTo((788.05 * 4) / 3, 1);
    expect(LIMITS.bodyLimit).toBeCloseTo(BILLING_SHEET.bodyBottomPx - 319.4, 5);
    expect(LIMITS.closingLimit).toBeCloseTo(BILLING_SHEET.signTopPx - BILLING_SHEET.signGapPx - 319.4, 5);
    // The signatures start above the foot limit, and the closing room is the smaller one.
    expect(LIMITS.closingLimit).toBeLessThan(LIMITS.bodyLimit);
    expect(BILLING_SHEET.signTopPx).toBeLessThan(BILLING_SHEET.bodyBottomPx);
  });

  // The receipt's paper (the owner's FlowAccount receipt sample, 2026-12-10) pins a payment row ABOVE the signatures on its closing sheet.
  it("another closing top (the receipt's payment row): the closing room ends the same gap above THAT, not above the signatures; the body's room is untouched", () => {
    const payTop = RECEIPT_PAY.topPx; // 866.93 since the owner's 2026-12-15 request (8 pt more between the block's two lines; it was 877.6)
    const limits = billingBodyLimits(319.4, payTop);
    expect(limits.closingLimit).toBeCloseTo(payTop - BILLING_SHEET.signGapPx - 319.4, 5);
    expect(limits.closingLimit).toBeLessThan(LIMITS.closingLimit);
    expect(limits.bodyLimit).toBe(LIMITS.bodyLimit);
    // Given nothing, or the signatures' own top, it is exactly what it always was.
    expect(billingBodyLimits(319.4, BILLING_SHEET.signTopPx)).toEqual(LIMITS);
    expect(billingBodyLimits(319.4, undefined)).toEqual(LIMITS);
  });

  it("a closing room that is not wide enough for the note: the closing unit goes to a sheet of its own, with the payment row's gap respected", () => {
    const tight = billingBodyLimits(319.4, RECEIPT_PAY.topPx);
    // Under the signatures' closing room this paper fits; under the payment row's it does not: 24 + 6 × 41.67 + 207 = 481 and a 52 px note → 533 > 499.5.
    const input = { tableHead: 24, units: rows(6), totals: 207, note: 52 };
    expect(paginateBillingPaper({ ...base, ...input })).toEqual([{ from: 0, to: 6, tableHead: true, totals: true, closing: true }]);
    expect(paginateBillingPaper({ ...tight, ...input })).toEqual([
      { from: 0, to: 6, tableHead: true, totals: true, closing: false },
      closingOnly(6),
    ]);
  });

  it("the sheet is a hair shorter than A4 (so rounding can never spill a blank page) and keeps the sample's 12.7 mm margin", () => {
    expect(BILLING_SHEET.heightMm).toBeLessThan(297);
    expect(BILLING_SHEET.heightMm).toBeGreaterThan(295);
    expect(BILLING_SHEET.sideMarginMm).toBe(12.7);
  });
});

describe("paginateBillingPaper — the sample's cases", () => {
  it("1 item: one page with everything — the head, the item, the totals and the closing unit", () => {
    expect(paginateBillingPaper({ ...base, units: rows(1) })).toEqual([{ from: 0, to: 1, tableHead: true, totals: true, closing: true }]);
  });

  it("sample12 (12 items): the totals still fit on page 1, the note + signatures do not → page 2 holds the closing unit alone, with NO table head", () => {
    // 24 + 12 × 41.67 + 207 = 731.04 ≤ 731.4 (the totals fit); + 52 for the note is far over the closing room.
    expect(paginateBillingPaper({ ...base, units: rows(12) })).toEqual([
      { from: 0, to: 12, tableHead: true, totals: true, closing: false },
      closingOnly(12),
    ]);
  });

  it("sample16 (16 items): the rows fill page 1, the totals go to page 2 under a repeated head (no rows), and the closing unit follows them there", () => {
    // 24 + 16 × 41.67 = 690.7 on page 1; the totals (207) would end at 897.7 > 731.4.
    expect(paginateBillingPaper({ ...base, units: rows(16) })).toEqual([
      { from: 0, to: 16, tableHead: true, totals: false, closing: false },
      { from: 16, to: 16, tableHead: true, totals: true, closing: true },
    ]);
  });

  it("a 17th row that would end past the limit starts page 2 — and brings the totals and the closing unit with it", () => {
    // 24 + 17 × 41.67 = 732.4 > 731.4.
    expect(paginateBillingPaper({ ...base, units: rows(17) })).toEqual([
      { from: 0, to: 16, tableHead: true, totals: false, closing: false },
      { from: 16, to: 17, tableHead: true, totals: true, closing: true },
    ]);
  });
});

describe("paginateBillingPaper — the closing unit", () => {
  it("no note: only the signatures need the room — they fit under 1 item, and still want a page when the totals reach below them", () => {
    expect(paginateBillingPaper({ ...base, note: 0, units: rows(1) })).toEqual([{ from: 0, to: 1, tableHead: true, totals: true, closing: true }]);
    // 24 + 12 × 41.67 + 207 = 731 — the totals fit on page 1 but they run past where the signatures start.
    expect(paginateBillingPaper({ ...base, note: 0, units: rows(12) })).toEqual([
      { from: 0, to: 12, tableHead: true, totals: true, closing: false },
      closingOnly(12),
    ]);
  });

  it("a long note that does not fit above the signatures gets a page of its own (heading, the note, the signatures)", () => {
    // 24 + 41.67 + 207 = 272.7; + 400 = 672.7 > the closing room (577.1).
    expect(paginateBillingPaper({ ...base, note: 400, units: rows(1) })).toEqual([
      { from: 0, to: 1, tableHead: true, totals: true, closing: false },
      closingOnly(1),
    ]);
  });

  it("the closing unit fits when it ends EXACTLY at the closing room (≤, not <)", () => {
    const exact = LIMITS.closingLimit - (24 + ROW + 207);
    expect(paginateBillingPaper({ ...base, note: exact, units: rows(1) })).toHaveLength(1);
    expect(paginateBillingPaper({ ...base, note: exact + 0.01, units: rows(1) })).toHaveLength(2);
  });

  it("a note taller than a whole page still ends: one closing page (the page clips what cannot be shown), never a loop", () => {
    const pages = paginateBillingPaper({ ...base, note: 5000, units: rows(1) });
    expect(pages).toEqual([{ from: 0, to: 1, tableHead: true, totals: true, closing: false }, closingOnly(1)]);
  });
});

describe("paginateBillingPaper — rows", () => {
  it("an invoice without items (no rows at all): the head and the totals, and the closing unit", () => {
    expect(paginateBillingPaper({ ...base, units: [] })).toEqual([{ from: 0, to: 0, tableHead: true, totals: true, closing: true }]);
  });

  it("many pages: 100 rows go in order, each exactly once; every page that has rows starts with the head; no page runs past the limit", () => {
    const units = rows(100);
    const pages = paginateBillingPaper({ ...base, units });
    // 16 rows to a page after the head; 100 = 6 × 16 + 4.
    expect(pages).toHaveLength(7);
    let next = 0;
    for (const p of pages) {
      expect(p.from).toBe(next);
      next = p.to;
      if (p.to > p.from) {
        expect(p.tableHead).toBe(true);
        const used = base.tableHead + units.slice(p.from, p.to).reduce((a, b) => a + b, 0) + (p.totals ? base.totals : 0);
        expect(used).toBeLessThanOrEqual(LIMITS.bodyLimit);
      }
    }
    expect(next).toBe(100);
    // Totals and closing only on the last page.
    expect(pages.slice(0, -1).some((p) => p.totals || p.closing)).toBe(false);
    expect(pages.at(-1)).toMatchObject({ totals: true, closing: true });
  });

  it("an invoice's sub-heading never ends a page alone: it is glued to its first row, so the pair moves together", () => {
    // 24 + 16 × 41.67 = 690.7; room 740 → one more plain row (732.4) would fit …
    const limits = { ...base, bodyLimit: 740 };
    const plain = [...rows(16), ROW];
    expect(paginateBillingPaper({ ...limits, units: plain })[0]).toMatchObject({ from: 0, to: 17 });
    // … but a sub-heading (24 px) + its row (65.67) ends at 756.4: the pair starts page 2.
    const glued = [...rows(16), ...glueUnits([{ subhead: 24, row: ROW }])];
    expect(glued).toHaveLength(17);
    expect(glued[16]).toBeCloseTo(65.67, 2);
    const pages = paginateBillingPaper({ ...limits, units: glued });
    expect(pages[0]).toMatchObject({ from: 0, to: 16, totals: false });
    expect(pages[1]).toMatchObject({ from: 16, to: 17, tableHead: true });
  });

  it("a single row taller than a page gets a page of its own (a row is never split) — and the rows after it go on", () => {
    const pages = paginateBillingPaper({ ...base, units: [100, 900, 100] });
    expect(pages.map((p) => [p.from, p.to])).toEqual([[0, 1], [1, 2], [2, 3]]);
    expect(pages.every((p) => p.tableHead)).toBe(true);
    expect(pages.at(-1)).toMatchObject({ totals: true, closing: true });
  });

  it("no rows and a totals block taller than the room: still one page — a head alone is no reason for another", () => {
    expect(paginateBillingPaper({ ...base, bodyLimit: 100, units: [] })[0]).toMatchObject({ from: 0, to: 0, tableHead: true, totals: true });
    expect(paginateBillingPaper({ ...base, bodyLimit: 100, units: [] }).filter((p) => p.tableHead)).toHaveLength(1);
  });

  it("the very first row always goes on a page, even when the heading leaves no room at all (progress is guaranteed)", () => {
    const pages = paginateBillingPaper({ ...base, bodyLimit: -50, closingLimit: -50, units: rows(3) });
    expect(pages.map((p) => [p.from, p.to])).toEqual([[0, 1], [1, 2], [2, 3], [3, 3], [3, 3]]);
  });
});

describe("paginateBillingPaper — sanity", () => {
  it("heights that are not numbers (a failed measure) count as 0 and never throw: one page", () => {
    const bad = { bodyLimit: Number.NaN, closingLimit: Number.NaN, tableHead: Number.NaN, totals: -4, note: Number.POSITIVE_INFINITY, units: [Number.NaN, -3] };
    const pages = paginateBillingPaper(bad);
    expect(pages.length).toBeGreaterThanOrEqual(1);
    expect(pages.at(-1)).toMatchObject({ totals: true });
    expect(pages.at(-1)!.to).toBe(2);
  });

  it("is pure: the same input gives the same pages and the input is left alone", () => {
    const units = rows(20);
    const input = { ...base, units };
    const copy = JSON.stringify(input);
    expect(paginateBillingPaper(input)).toEqual(paginateBillingPaper(input));
    expect(JSON.stringify(input)).toBe(copy);
  });

  it("100 invoices × 100 lines (10 000 rows) paginate at once, without a per-row pass over the pages", () => {
    const t = performance.now();
    const pages = paginateBillingPaper({ ...base, units: rows(10_000) });
    expect(performance.now() - t).toBeLessThan(200);
    // 625 pages of 16 rows (the last one is full, so the totals take one more).
    expect(pages).toHaveLength(626);
  });
});

describe("glueUnits", () => {
  it("a unit is its sub-heading and its first row together; a row with no sub-heading is itself", () => {
    expect(glueUnits([{ subhead: 0, row: 40 }, { subhead: 24, row: 41.67 }, { subhead: 0, row: 40 }])).toEqual([40, 65.67, 40]);
    expect(glueUnits([])).toEqual([]);
  });
});

// ── A row taller than a whole sheet goes on over the next sheet(s) — step 3b ─────────────────────────────────
// Since a line can carry a description of up to 1,000 characters in a 3.4 cm column, a row can be taller than an
// empty sheet. The paginator then splits it at a LINE of its text (it is told the line count, the line height and
// the row's padding — never the words); a row that fits an empty sheet behaves exactly as above.

const PITCH = 17.475;
const PAD = 6.7;
const tallOf = (lines: number, pad = PAD) => ({ lines, pitch: PITCH, pad });
/** How high a row of `lines` lines is, an invoice sub-heading of `extra` px above it included. */
const rowH = (lines: number, extra = 0) => lines * PITCH + PAD + extra;

interface Piece {
  page: number;
  start: number;
  end: number;
}

/** The pieces of unit `unit` (a text of `lines` lines) on each sheet that holds it, read off from / to / fromLine / toLine. */
function piecesOf(pages: PaperPage[], unit: number, lines: number): Piece[] {
  const out: Piece[] = [];
  pages.forEach((p, page) => {
    if (unit < p.from || unit >= p.to) return;
    const start = unit === p.from && p.fromLine !== undefined ? p.fromLine : 0;
    const end = unit === p.to - 1 && p.toLine !== undefined ? p.toLine : lines;
    out.push({ page, start, end });
  });
  return out;
}

/** The lines of `unit` on the sheets, in order, no gap and no overlap, from 0 up to `lines`. */
function expectCoveredOnce(pages: PaperPage[], unit: number, lines: number) {
  let next = 0;
  for (const piece of piecesOf(pages, unit, lines)) {
    expect(piece.start).toBe(next);
    expect(piece.end).toBeGreaterThan(piece.start);
    next = piece.end;
  }
  expect(next).toBe(lines);
}

type Tall = Record<number, { lines: number; pitch: number; pad: number }>;

/** What a sheet holds, px: the head, its rows (a piece at its own price) and the totals. */
function used(page: PaperPage, input: { tableHead: number; totals: number; units: readonly number[]; tall?: Tall }): number {
  let sum = page.tableHead ? input.tableHead : 0;
  for (let u = page.from; u < page.to; u++) {
    const t = input.tall?.[u];
    const start = u === page.from && page.fromLine !== undefined ? page.fromLine : 0;
    const end = u === page.to - 1 && page.toLine !== undefined ? page.toLine : (t?.lines ?? 0);
    if (!t || (start === 0 && end === t.lines)) {
      sum += input.units[u];
    } else {
      const lead = Math.max(0, input.units[u] - t.lines * t.pitch);
      sum += (start === 0 ? lead : t.pad) + (end - start) * t.pitch;
    }
  }
  return sum + (page.totals ? input.totals : 0);
}

describe("paginateBillingPaper — a row taller than an empty sheet is split at a line of its text", () => {
  it("MIN_SPLIT_LINES is 3", () => {
    expect(MIN_SPLIT_LINES).toBe(3);
  });

  it("a 60-line row (pitch 17.475, pad 6.7) alone: the sheet holds 40 of its lines, the next the other 20 — exactly the pages below", () => {
    // room under the head: 731.33 − 24 − 6.7 = 700.6 px = 40 lines; the 20 left + the totals fit page 2, the note does not.
    const pages = paginateBillingPaper({ ...base, units: [rowH(60)], tall: { 0: tallOf(60) } });
    expect(pages).toEqual([
      { from: 0, to: 1, tableHead: true, totals: false, closing: false, toLine: 40 },
      { from: 0, to: 1, tableHead: true, totals: true, closing: false, fromLine: 40 },
      closingOnly(1),
    ]);
  });

  it("every line of the row is on exactly one sheet, in order; every sheet is within the limit and has the head; the totals and the closing unit come only at the end", () => {
    const input = { ...base, units: [rowH(60)], tall: { 0: tallOf(60) } };
    const pages = paginateBillingPaper(input);
    expectCoveredOnce(pages, 0, 60);
    for (const p of pages.filter((q) => q.to > q.from)) {
      expect(p.tableHead).toBe(true);
      expect(used(p, input)).toBeLessThanOrEqual(LIMITS.bodyLimit + 1e-6);
    }
    const last = piecesOf(pages, 0, 60).at(-1)!.page;
    expect(pages.slice(0, last).some((p) => p.totals || p.closing)).toBe(false);
    expect(pages.filter((p) => p.totals)).toHaveLength(1);
    expect(pages.filter((p) => p.closing)).toHaveLength(1);
    expect(pages.at(-1)!.closing).toBe(true);
  });

  it("the first piece has no fromLine and the last has no toLine — the keys are not there at all", () => {
    const pages = paginateBillingPaper({ ...base, units: [rowH(60)], tall: { 0: tallOf(60) } });
    expect("fromLine" in pages[0]).toBe(false);
    expect("toLine" in pages[1]).toBe(false);
    expect("toLine" in pages[0]).toBe(true);
    expect("fromLine" in pages[1]).toBe(true);
    // The pages that hold no row never carry them.
    expect("fromLine" in pages[2] || "toLine" in pages[2]).toBe(false);
  });

  it("a row long enough for three sheets: the middle sheet has both fromLine and toLine", () => {
    const input = { ...base, units: [rowH(100)], tall: { 0: tallOf(100) } };
    const pages = paginateBillingPaper(input);
    expect(pages.slice(0, 3).map((p) => [p.from, p.to, p.fromLine, p.toLine])).toEqual([
      [0, 1, undefined, 40],
      [0, 1, 40, 80],
      [0, 1, 80, undefined],
    ]);
    expectCoveredOnce(pages, 0, 100);
    for (const p of pages.filter((q) => q.to > q.from)) expect(used(p, input)).toBeLessThanOrEqual(LIMITS.bodyLimit + 1e-6);
  });

  it("short rows before it: it starts under them when at least 3 lines fit there", () => {
    // 10 rows: 24 + 416.7 = 440.7 used; 731.33 − 440.7 − 6.7 = 283.9 px = 16 lines.
    const units = [...rows(10), rowH(60)];
    const pages = paginateBillingPaper({ ...base, units, tall: { 10: tallOf(60) } });
    expect(pages[0]).toEqual({ from: 0, to: 11, tableHead: true, totals: false, closing: false, toLine: 16 });
    expect(pages[1]).toMatchObject({ from: 10, to: 11, fromLine: 16 });
    expectCoveredOnce(pages, 10, 60);
    // …and every short row is on the first sheet, once.
    for (let u = 0; u < 10; u++) expect(piecesOf(pages, u, 0)).toHaveLength(1);
  });

  it("…and on a new sheet when fewer than 3 lines fit under them (the boundary is exact)", () => {
    // 3 lines left (after the lead) exactly → starts there; a hair less → a new sheet.
    const room = (lines: number) => LIMITS.bodyLimit - 24 - PAD - lines * PITCH;
    const fits = paginateBillingPaper({ ...base, units: [room(3), rowH(60)], tall: { 1: tallOf(60) } });
    expect(fits[0]).toMatchObject({ from: 0, to: 2, toLine: 3 });
    const not = paginateBillingPaper({ ...base, units: [room(3) + 0.01, rowH(60)], tall: { 1: tallOf(60) } });
    expect(not[0]).toEqual({ from: 0, to: 1, tableHead: true, totals: false, closing: false });
    expect(not[1]).toMatchObject({ from: 1, to: 2, tableHead: true });
    expect("fromLine" in not[1]).toBe(false);
    expectCoveredOnce(not, 1, 60);
    // 2 lines left is far from 3: a new sheet, and the row begins at its line 0 there.
    const two = paginateBillingPaper({ ...base, units: [room(2), rowH(60)], tall: { 1: tallOf(60) } });
    expect(two[0]).toEqual({ from: 0, to: 1, tableHead: true, totals: false, closing: false });
    expect(piecesOf(two, 1, 60)[0]).toEqual({ page: 1, start: 0, end: 40 });
  });

  it("short rows after it follow the last piece on the same sheet when they fit — each row exactly once", () => {
    // The last piece: 24 + 6.7 + 20 × 17.475 = 380.2; two more rows (83.3) → 463.5.
    const units = [rowH(60), ROW, ROW];
    const pages = paginateBillingPaper({ ...base, units, tall: { 0: tallOf(60) } });
    expect(pages[1]).toMatchObject({ from: 0, to: 3, fromLine: 40, tableHead: true });
    expect("toLine" in pages[1]).toBe(false);
    expectCoveredOnce(pages, 0, 60);
    expect(piecesOf(pages, 1, 0)).toHaveLength(1);
    expect(piecesOf(pages, 2, 0)).toHaveLength(1);
    expect(piecesOf(pages, 1, 0)[0].page).toBe(1);
  });

  it("…and the ones that do not fit start the next sheet", () => {
    const units = [rowH(60), 200, 200, 200];
    const input = { ...base, units, tall: { 0: tallOf(60) } };
    const pages = paginateBillingPaper(input);
    expectCoveredOnce(pages, 0, 60);
    // 380.2 + 200 + 200 = 780.2 > 731.3: only one of the three rows is under the last piece.
    expect(pages[1]).toMatchObject({ from: 0, to: 2, fromLine: 40 });
    expect(pages[2]).toMatchObject({ from: 2, to: 4, tableHead: true });
    for (let u = 1; u < 4; u++) expect(piecesOf(pages, u, 0)).toHaveLength(1);
    for (const p of pages.filter((q) => q.to > q.from)) expect(used(p, input)).toBeLessThanOrEqual(LIMITS.bodyLimit + 1e-6);
  });

  it("two tall rows one after the other: the second begins under the first one's last piece when 3 lines fit, and every line is on a sheet once", () => {
    const input = { ...base, units: [rowH(60), rowH(60)], tall: { 0: tallOf(60), 1: tallOf(60) } };
    const pages = paginateBillingPaper(input);
    expectCoveredOnce(pages, 0, 60);
    expectCoveredOnce(pages, 1, 60);
    // Page 2 holds the end of row 0 and the start of row 1 (380.2 used; 731.33 − 380.2 − 6.7 = 344.4 px = 19 more lines).
    expect(pages[1]).toMatchObject({ from: 0, to: 2, fromLine: 40, toLine: 19 });
    for (const p of pages.filter((q) => q.to > q.from)) expect(used(p, input)).toBeLessThanOrEqual(LIMITS.bodyLimit + 1e-6);
  });

  it("a sub-heading's lead (h = lines × pitch + pad + 24): the first piece holds fewer lines by it, the later pieces do not pay for it", () => {
    const input = { ...base, units: [rowH(60, 24)], tall: { 0: tallOf(60) } };
    const pages = paginateBillingPaper(input);
    // lead = 30.7 → 731.33 − 24 − 30.7 = 676.6 px = 38 lines; the next sheet pays the padding only (40 lines' room).
    expect(pages[0]).toMatchObject({ from: 0, to: 1, toLine: 38 });
    expect(pages[1]).toMatchObject({ from: 0, to: 1, fromLine: 38 });
    expect("toLine" in pages[1]).toBe(false);
    expectCoveredOnce(pages, 0, 60);
    for (const p of pages.filter((q) => q.to > q.from)) expect(used(p, input)).toBeLessThanOrEqual(LIMITS.bodyLimit + 1e-6);
  });

  it("a row that ends exactly at the limit is not split — the result is the one without tall", () => {
    const h = LIMITS.bodyLimit - 24;
    const plain = paginateBillingPaper({ ...base, units: [h] });
    expect(paginateBillingPaper({ ...base, units: [h], tall: { 0: tallOf(40) } })).toEqual(plain);
    // a rounding hair over the limit is still "fits" (the paginator's own tolerance)…
    expect(paginateBillingPaper({ ...base, units: [h + 1e-7], tall: { 0: tallOf(40) } })).toEqual(paginateBillingPaper({ ...base, units: [h + 1e-7] }));
    // …a hundredth of a pixel over is not.
    const over = paginateBillingPaper({ ...base, units: [h + 0.01], tall: { 0: tallOf(40) } });
    expect(piecesOf(over, 0, 40)).toHaveLength(2);
    expect("toLine" in over[0]).toBe(true);
  });

  it("tall given for a row that fits changes nothing — for any number of rows", () => {
    for (const n of [1, 5, 16, 40]) {
      const units = rows(n);
      const tall: Tall = Object.fromEntries(units.map((_, i) => [i, tallOf(2)]));
      expect(paginateBillingPaper({ ...base, units, tall })).toEqual(paginateBillingPaper({ ...base, units }));
    }
    // An empty tall map, or an entry for a row that is not there, is no entry.
    expect(paginateBillingPaper({ ...base, units: rows(3), tall: {} })).toEqual(paginateBillingPaper({ ...base, units: rows(3) }));
    expect(paginateBillingPaper({ ...base, units: rows(3), tall: { 7: tallOf(2) } })).toEqual(paginateBillingPaper({ ...base, units: rows(3) }));
  });

  it("a too-tall row WITHOUT a tall entry is today's: a sheet of its own, never split", () => {
    const units = [100, rowH(60), 100];
    const today = paginateBillingPaper({ ...base, units });
    expect(today.map((p) => [p.from, p.to])).toEqual([[0, 1], [1, 2], [2, 3]]);
    expect(paginateBillingPaper({ ...base, units, tall: {} })).toEqual(today);
    expect(paginateBillingPaper({ ...base, units, tall: { 0: tallOf(2) } })).toEqual(today);
    for (const p of today) expect("fromLine" in p || "toLine" in p).toBe(false);
  });

  it("an absurdly small bodyLimit (an empty sheet could not hold 3 lines): today's result, no loop", () => {
    // 60 − 24 − 6.7 = 29.3 px: one line.
    const small = { ...base, bodyLimit: 60, closingLimit: 60 };
    const units = [rowH(500)];
    expect(paginateBillingPaper({ ...small, units, tall: { 0: tallOf(500) } })).toEqual(paginateBillingPaper({ ...small, units }));
    // A heading that leaves nothing at all.
    const none = { ...base, bodyLimit: -50, closingLimit: -50 };
    expect(paginateBillingPaper({ ...none, units, tall: { 0: tallOf(500) } })).toEqual(paginateBillingPaper({ ...none, units }));
    // The lead alone is more than a sheet (a sub-heading of 800 px): no split either.
    expect(paginateBillingPaper({ ...base, units: [rowH(60, 800)], tall: { 0: tallOf(60) } })).toEqual(paginateBillingPaper({ ...base, units: [rowH(60, 800)] }));
  });

  it("a tall entry that is not a usable measure (no lines, a pitch that is not a positive number, NaN) is no entry", () => {
    const units = [rowH(60)];
    const today = paginateBillingPaper({ ...base, units });
    for (const bad of [
      { lines: 0, pitch: PITCH, pad: PAD },
      { lines: 60, pitch: 0, pad: PAD },
      { lines: 60, pitch: Number.NaN, pad: PAD },
      { lines: 60, pitch: -3, pad: PAD },
      { lines: Number.NaN, pitch: PITCH, pad: PAD },
      { lines: 60.5, pitch: PITCH, pad: PAD },
    ]) {
      expect(paginateBillingPaper({ ...base, units, tall: { 0: bad } })).toEqual(today);
    }
  });

  it("is pure: the input, tall included, is left alone, and the same input gives the same pages", () => {
    const input = { ...base, units: [...rows(3), rowH(90), ...rows(2)], tall: { 3: tallOf(90) } };
    const copy = JSON.stringify(input);
    expect(paginateBillingPaper(input)).toEqual(paginateBillingPaper(input));
    expect(JSON.stringify(input)).toBe(copy);
  });

  it("any row height from 3 to 400 lines, with 0 to 15 rows before it and 0 to 20 after, with and without a sub-heading: every line once, every sheet within the limit, the end in order", () => {
    for (const lines of [3, 5, 17, 40, 41, 80, 120, 333, 400]) {
      for (const extra of [0, 24]) {
        for (const before of [0, 1, 5, 12, 15]) {
          for (const after of [0, 1, 3, 20]) {
            const units = [...rows(before), rowH(lines, extra), ...rows(after)];
            const input = { ...base, units, tall: { [before]: tallOf(lines) } };
            const label = `lines ${lines} extra ${extra} before ${before} after ${after}`;
            const pages = paginateBillingPaper(input);
            expectCoveredOnce(pages, before, lines);
            for (let u = 0; u < units.length; u++) if (u !== before) expect(piecesOf(pages, u, 0), `${label}: unit ${u}`).toHaveLength(1);
            for (const p of pages.filter((q) => q.to > q.from)) {
              expect(p.tableHead, label).toBe(true);
              expect(used(p, input), label).toBeLessThanOrEqual(LIMITS.bodyLimit + 1e-6);
            }
            // In order, with nothing skipped: each sheet starts where the last one left off (or at the same row, mid-text).
            let next = 0;
            for (const p of pages) {
              if (p.to === p.from) continue;
              expect(p.from === next || (p.from === next - 1 && p.fromLine !== undefined), label).toBe(true);
              next = p.to;
            }
            expect(next, label).toBe(units.length);
            expect(pages.filter((p) => p.totals), label).toHaveLength(1);
            expect(pages.filter((p) => p.closing), label).toHaveLength(1);
            expect(pages.at(-1)!.closing, label).toBe(true);
            expect(pages.length, label).toBeLessThanOrEqual(Math.ceil(lines / MIN_SPLIT_LINES) + before + after + 3);
          }
        }
      }
    }
  });
});

// ── Lines that belong to the unit before them stay with it — keepWithPrevious (the receipt's documents' table) ──
// A receipt lists documents, each with its detail lines under it, ONE unit per table row. A document's row and the rows
// under it are ONE block for the page break: a block that does not fit in the room left on a sheet starts the next sheet
// whole — if it fits an EMPTY sheet; a block taller than that is broken between its rows, as rows are broken always.

describe("paginateBillingPaper — keepWithPrevious: a block of rows is not cut between two sheets when it fits one", () => {
  /** Blocks of `sizes[k]` rows, `h` px each: the first row of a block starts it, the others are glued to the row before. */
  function blocksOf(sizes: readonly number[], h: number | readonly number[] = ROW) {
    const units: number[] = [];
    const keep: boolean[] = [];
    const starts: number[] = [];
    for (const n of sizes) {
      starts.push(units.length);
      for (let k = 0; k < n; k++) {
        units.push(typeof h === "number" ? h : h[units.length % h.length]);
        keep.push(k > 0);
      }
    }
    return { units, keep, starts };
  }
  const pageOf = (pages: PaperPage[], u: number) => pages.findIndex((p) => u >= p.from && u < p.to);

  it("(a) a block that would straddle the break moves whole to the next sheet: 14 rows, then a document with 2 lines under it", () => {
    // 24 + 14 × 41.67 = 607.38 used; the block is 3 × 41.67 = 125.01 → 732.39 > 731.33, yet it fits an empty sheet (149.01).
    const { units, keep } = blocksOf([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 3]);
    expect(units).toHaveLength(17);
    const pages = paginateBillingPaper({ ...base, units, keepWithPrevious: keep });
    expect(pages).toEqual([
      { from: 0, to: 14, tableHead: true, totals: false, closing: false },
      { from: 14, to: 17, tableHead: true, totals: true, closing: true },
    ]);
  });

  it("(b) the SAME units without keepWithPrevious page as today: the row break falls inside the block", () => {
    const { units } = blocksOf([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 3]);
    expect(paginateBillingPaper({ ...base, units })).toEqual([
      { from: 0, to: 16, tableHead: true, totals: false, closing: false },
      { from: 16, to: 17, tableHead: true, totals: true, closing: true },
    ]);
  });

  it("(c) an all-false array (or an empty one) pages exactly like none — for every number of rows and every mix of heights", () => {
    for (const n of [0, 1, 5, 16, 17, 33, 40, 80]) {
      for (const h of [ROW, 30, 55]) {
        const units = rows(n, h);
        const today = paginateBillingPaper({ ...base, units });
        expect(paginateBillingPaper({ ...base, units, keepWithPrevious: units.map(() => false) }), `${n} × ${h}`).toEqual(today);
        expect(paginateBillingPaper({ ...base, units, keepWithPrevious: [] }), `${n} × ${h} (empty)`).toEqual(today);
      }
    }
    // Mixed heights, with a tall row among them.
    const units = [...rows(3), rowH(60), ...rows(9, 30)];
    const tall = { 3: tallOf(60) };
    expect(paginateBillingPaper({ ...base, units, tall, keepWithPrevious: units.map(() => false) })).toEqual(paginateBillingPaper({ ...base, units, tall }));
  });

  it("(d) a block that fits EXACTLY (used + block = bodyLimit) stays on the sheet; a hundredth of a pixel more and it moves", () => {
    const first = LIMITS.bodyLimit - 24 - 250;
    const keep = [false, false, true];
    const stays = paginateBillingPaper({ ...base, units: [first, 100, 150], keepWithPrevious: keep });
    expect(stays[0]).toEqual({ from: 0, to: 3, tableHead: true, totals: false, closing: false });
    const moves = paginateBillingPaper({ ...base, units: [first + 0.01, 100, 150], keepWithPrevious: keep });
    expect(moves[0]).toEqual({ from: 0, to: 1, tableHead: true, totals: false, closing: false });
    expect(moves[1]).toMatchObject({ from: 1, to: 3, tableHead: true });
    // Without the flag the 150-px row alone would be cut off from the 100-px one.
    expect(paginateBillingPaper({ ...base, units: [first + 0.01, 100, 150] })[0]).toMatchObject({ from: 0, to: 2 });
  });

  it("(d) a block that fits an EMPTY sheet exactly (head + block = bodyLimit) is moved there, and fills it", () => {
    const block = LIMITS.bodyLimit - 24;
    const pages = paginateBillingPaper({ ...base, units: [100, block / 2, block / 2], keepWithPrevious: [false, false, true] });
    expect(pages[0]).toEqual({ from: 0, to: 1, tableHead: true, totals: false, closing: false });
    expect(pages[1]).toMatchObject({ from: 1, to: 3, tableHead: true });
  });

  it("(e) a block taller than an EMPTY sheet is broken between its rows, as today: every unit once, in order, no sheet without rows (but the closing one)", () => {
    // 3 single rows, then a document with 19 lines under it: 20 × 41.67 = 833.4 — more than an empty sheet holds (707.3).
    const { units, keep } = blocksOf([1, 1, 1, 20]);
    const withFlag = paginateBillingPaper({ ...base, units, keepWithPrevious: keep });
    expect(withFlag).toEqual(paginateBillingPaper({ ...base, units }));
    // It starts right under the rows before it (16 rows fit a sheet), and goes on over the next.
    expect(withFlag.map((p) => [p.from, p.to])).toEqual([[0, 16], [16, 23]]);
    let next = 0;
    for (const p of withFlag) {
      if (p.closing && p.to === p.from) continue;
      expect(p.from).toBe(next);
      expect(p.to).toBeGreaterThan(p.from);
      next = p.to;
    }
    expect(next).toBe(units.length);
  });

  it("(e) a block taller than a sheet that starts a sheet of its own is broken the same way — nothing is pushed away to leave a blank sheet", () => {
    const { units, keep } = blocksOf([12, 40]);
    const pages = paginateBillingPaper({ ...base, units, keepWithPrevious: keep });
    expect(pages).toEqual(paginateBillingPaper({ ...base, units }));
    for (const p of pages) if (!p.closing || p.to > p.from) expect(p.to - p.from).toBeGreaterThan(0);
  });

  it("(f) the first block of a sheet is never moved — no empty sheet is made", () => {
    // The very first block, a hair taller than an empty sheet: it goes on the first sheet, broken between its rows.
    const tallBlock = blocksOf([17]);
    const a = paginateBillingPaper({ ...base, units: tallBlock.units, keepWithPrevious: tallBlock.keep });
    expect(a[0]).toMatchObject({ from: 0, to: 16, tableHead: true });
    // …and one that fits: the first sheet.
    const fitting = blocksOf([16]);
    expect(paginateBillingPaper({ ...base, units: fitting.units, keepWithPrevious: fitting.keep })[0]).toMatchObject({ from: 0, to: 16 });
    // A block that has just been moved to a new sheet is the first there: it is not moved again.
    const two = blocksOf([12, 12, 12]);
    const pages = paginateBillingPaper({ ...base, units: two.units, keepWithPrevious: two.keep });
    expect(pages.slice(0, 3).map((p) => [p.from, p.to])).toEqual([[0, 12], [12, 24], [24, 36]]);
  });

  it("(f) any run of blocks, any heights: every row once and in order, no sheet without rows but the totals' / the closing one, a block that fits a sheet is never cut", () => {
    const runs = [[1, 2, 3], [5, 5, 5, 5], [9, 9, 9], [16, 1, 16], [17, 2, 3], [20, 3], [12, 12, 12, 12, 12], [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2], [1], [3]];
    const heights: (number | readonly number[])[] = [ROW, 30, [24, 36, 55], [60, 24, 24, 41.67]];
    for (const sizes of runs) {
      for (const h of heights) {
        const { units, keep, starts } = blocksOf(sizes, h);
        const label = `${sizes.join(",")} × ${typeof h === "number" ? h : h.join("/")}`;
        const input = { ...base, units, keepWithPrevious: keep };
        const pages = paginateBillingPaper(input);
        // In order, nothing skipped, nothing twice.
        let next = 0;
        for (const p of pages) {
          if (p.to === p.from) {
            // Only the sheet after the rows (the totals' or the closing one) is without rows.
            expect(p.from, label).toBe(units.length);
            continue;
          }
          expect(p.from, label).toBe(next);
          next = p.to;
          expect(used(p, input), label).toBeLessThanOrEqual(LIMITS.bodyLimit + 1e-6);
        }
        expect(next, label).toBe(units.length);
        expect(pages.filter((p) => p.totals), label).toHaveLength(1);
        expect(pages.filter((p) => p.closing), label).toHaveLength(1);
        expect(pages.at(-1)!.closing, label).toBe(true);
        // A block that fits an empty sheet is whole on one sheet.
        starts.forEach((s, k) => {
          const end = k + 1 < starts.length ? starts[k + 1] : units.length;
          const blockH = units.slice(s, end).reduce((a, b) => a + b, 0);
          if (24 + blockH <= LIMITS.bodyLimit + 1e-6) expect(pageOf(pages, end - 1), `${label}: block ${k}`).toBe(pageOf(pages, s));
        });
      }
    }
  });

  it("(g) totals and the closing unit are placed as before: the flag only moves the rows", () => {
    // Nothing straddles: the very same pages, totals and closing unit included.
    const calm = blocksOf([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 3, 2]);
    expect(paginateBillingPaper({ ...base, units: calm.units, keepWithPrevious: calm.keep })).toEqual(paginateBillingPaper({ ...base, units: calm.units }));
    // A block of 12 moved to sheet 2: the totals still fit under it (524.04 + 207 = 731.04), the note does not → the closing sheet.
    const moved = blocksOf([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 12]);
    expect(paginateBillingPaper({ ...base, units: moved.units, keepWithPrevious: moved.keep })).toEqual([
      { from: 0, to: 14, tableHead: true, totals: false, closing: false },
      { from: 14, to: 26, tableHead: true, totals: true, closing: false },
      closingOnly(26),
    ]);
    // A block of 16 moved to sheet 2 fills it: the totals go to sheet 3, under a repeated head, with the closing unit.
    const full = blocksOf([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 16]);
    expect(paginateBillingPaper({ ...base, units: full.units, keepWithPrevious: full.keep })).toEqual([
      { from: 0, to: 14, tableHead: true, totals: false, closing: false },
      { from: 14, to: 30, tableHead: true, totals: false, closing: false },
      { from: 30, to: 30, tableHead: true, totals: true, closing: true },
    ]);
  });

  it("a block that holds a TALL row is taller than an empty sheet: the row is split at its lines as today, the flag changes nothing", () => {
    const units = [100, rowH(60), 41.67, 41.67];
    const tall = { 1: tallOf(60) };
    expect(paginateBillingPaper({ ...base, units, tall, keepWithPrevious: [false, false, true, true] })).toEqual(paginateBillingPaper({ ...base, units, tall }));
    expect(paginateBillingPaper({ ...base, units, tall, keepWithPrevious: [false, true, true, true] })).toEqual(paginateBillingPaper({ ...base, units, tall }));
  });

  it("a leading `true`, an entry beyond the units, or an array shorter than the units: harmless (no entry = starts a block)", () => {
    const units = rows(20);
    const today = paginateBillingPaper({ ...base, units });
    expect(paginateBillingPaper({ ...base, units, keepWithPrevious: [true] })).toEqual(today);
    expect(paginateBillingPaper({ ...base, units, keepWithPrevious: [...units.map(() => false), true, true] })).toEqual(today);
    expect(paginateBillingPaper({ ...base, units, keepWithPrevious: [false, false] })).toEqual(today);
  });

  it("is pure: the input, keepWithPrevious included, is left alone, and the same input gives the same pages", () => {
    const { units, keep } = blocksOf([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 3]);
    const input = { ...base, units, keepWithPrevious: keep };
    const copy = JSON.stringify(input);
    expect(paginateBillingPaper(input)).toEqual(paginateBillingPaper(input));
    expect(JSON.stringify(input)).toBe(copy);
  });
});
