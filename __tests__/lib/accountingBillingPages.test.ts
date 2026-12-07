/**
 * How the billing note's items are laid out on A4 sheets — the pure part
 * (app/lib/accounting/billingPages.ts), as FlowAccount's multi-page samples do it
 * (the owner, 2026-12-07):
 *  • every page repeats the heading, and the table head starts every page that has
 *    rows; a row is never split; an invoice's sub-heading moves with its first row;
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
  paginateBillingPaper,
  type PaperPage,
} from "@/app/lib/accounting/billingPages";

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
