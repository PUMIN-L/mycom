// @vitest-environment node
/**
 * The sales table sorts by its headers (round 2, step 3): วันที่, ยอดรวม, กำไร
 * and อัตรากำไร. The profit and the margin are the SAME numbers the row shows
 * (the table's cells call these helpers), so a row can never sit in an order its
 * own figures disagree with. The sort is stable and works on a copy.
 */
import { describe, it, expect } from "vitest";
import type { SalesRecord } from "@/app/lib/types";
import {
  DEFAULT_SALES_SORT,
  nextSalesSort,
  saleMarginPercent,
  saleProfit,
  sortSalesRecords,
} from "@/app/dashboard/salesSort";

function sale(id: string, saleDate: string, totalAmount: number | string, costAmount: number | string): SalesRecord {
  return { id, saleDate, totalAmount, costAmount } as unknown as SalesRecord;
}

const ids = (list: readonly SalesRecord[]) => list.map((r) => r.id);

describe("the figures a row shows", () => {
  it("profit is the total less the cost — also for money that arrives as DECIMAL strings", () => {
    expect(saleProfit(sale("a", "2026-10-05", 3000, 400))).toBe(2600);
    expect(saleProfit(sale("a", "2026-10-05", "3000.00", "400.00"))).toBe(2600);
    expect(saleProfit(sale("a", "2026-10-05", 1500, 0))).toBe(1500);
    expect(saleProfit(sale("a", "2026-10-05", 2000, 2500))).toBe(-500);
    expect(saleProfit(sale("a", "2026-10-05", -300, 0))).toBe(-300);
  });

  it("margin is the whole percent the row shows", () => {
    expect(saleMarginPercent(sale("a", "2026-10-05", 3000, 400))).toBe(87);
    expect(saleMarginPercent(sale("a", "2026-10-05", "800.00", "100.00"))).toBe(88);
    expect(saleMarginPercent(sale("a", "2026-10-05", 5000, 5500))).toBe(-10);
    expect(saleMarginPercent(sale("a", "2026-10-05", 100, 100))).toBe(0);
  });

  it("a sale with a total but no cost typed shows the 'ยังไม่กรอกต้นทุน' badge, not a margin: no number", () => {
    expect(saleMarginPercent(sale("a", "2026-10-05", 1500, 0))).toBeNull();
    expect(saleMarginPercent(sale("a", "2026-10-05", "1500.00", "0.00"))).toBeNull();
  });

  it("a sale with no total shows 0% (as the row does today)", () => {
    expect(saleMarginPercent(sale("a", "2026-10-05", 0, 0))).toBe(0);
    expect(saleMarginPercent(sale("a", "2026-10-05", -300, 0))).toBe(0);
  });
});

describe("nextSalesSort — what a click on a header does", () => {
  it("starts on วันที่, newest first — what the list does today", () => {
    expect(DEFAULT_SALES_SORT).toEqual({ key: "date", dir: "desc" });
  });

  it("a column that is not sorted yet starts DESCENDING (biggest / newest first)", () => {
    expect(nextSalesSort(DEFAULT_SALES_SORT, "total")).toEqual({ key: "total", dir: "desc" });
    expect(nextSalesSort(DEFAULT_SALES_SORT, "profit")).toEqual({ key: "profit", dir: "desc" });
    expect(nextSalesSort(DEFAULT_SALES_SORT, "margin")).toEqual({ key: "margin", dir: "desc" });
    expect(nextSalesSort({ key: "total", dir: "asc" }, "date")).toEqual({ key: "date", dir: "desc" });
  });

  it("the same column flips", () => {
    expect(nextSalesSort({ key: "total", dir: "desc" }, "total")).toEqual({ key: "total", dir: "asc" });
    expect(nextSalesSort({ key: "total", dir: "asc" }, "total")).toEqual({ key: "total", dir: "desc" });
    expect(nextSalesSort(DEFAULT_SALES_SORT, "date")).toEqual({ key: "date", dir: "asc" });
  });
});

describe("sortSalesRecords", () => {
  const D = sale("D", "2026-11-20", 5000, 5500); // a loss: profit -500, margin -10
  const B = sale("B", "2026-10-15", 2000, 1990); // profit 10, margin 1
  const A = sale("A", "2026-10-05", 3000, 400); //  profit 2600, margin 87
  const C = sale("C", "2026-09-10", 1500, 0); //    no cost yet: profit 1500, no margin
  const E = sale("E", "2026-08-01", 800, 100); //   profit 700, margin 88
  const NEWEST_FIRST = [D, B, A, C, E];

  it("the default (วันที่, newest first) gives the SAME order as a list that already comes newest first", () => {
    expect(ids(sortSalesRecords(NEWEST_FIRST, DEFAULT_SALES_SORT))).toEqual(["D", "B", "A", "C", "E"]);
  });

  it("works on a copy: the list it was given is left as it was", () => {
    const given = [A, B, C, D, E];
    const out = sortSalesRecords(given, { key: "total", dir: "desc" });
    expect(out).not.toBe(given);
    expect(ids(given)).toEqual(["A", "B", "C", "D", "E"]);
    expect(ids(sortSalesRecords(given, DEFAULT_SALES_SORT))).toEqual(["D", "B", "A", "C", "E"]);
    expect(sortSalesRecords([], DEFAULT_SALES_SORT)).toEqual([]);
  });

  it("sorts by date both ways, ties kept in the order they came", () => {
    const sameDayX = sale("X", "2026-10-05", 1, 1);
    const sameDayY = sale("Y", "2026-10-05", 2, 1);
    const list = [B, sameDayX, A, sameDayY];
    expect(ids(sortSalesRecords(list, { key: "date", dir: "desc" }))).toEqual(["B", "X", "A", "Y"]);
    expect(ids(sortSalesRecords(list, { key: "date", dir: "asc" }))).toEqual(["X", "A", "Y", "B"]);
  });

  it("sorts by the date text itself (a longer stored value is cut to the day)", () => {
    const withTime = sale("T", "2026-10-06T08:00:00.000Z", 1, 1);
    expect(ids(sortSalesRecords([A, withTime, B], { key: "date", dir: "asc" }))).toEqual(["A", "T", "B"]);
  });

  it("sorts by total", () => {
    expect(ids(sortSalesRecords(NEWEST_FIRST, { key: "total", dir: "desc" }))).toEqual(["D", "A", "B", "C", "E"]);
    expect(ids(sortSalesRecords(NEWEST_FIRST, { key: "total", dir: "asc" }))).toEqual(["E", "C", "B", "A", "D"]);
  });

  it("sorts by profit, a loss last when biggest first", () => {
    expect(ids(sortSalesRecords(NEWEST_FIRST, { key: "profit", dir: "desc" }))).toEqual(["A", "C", "E", "B", "D"]);
    expect(ids(sortSalesRecords(NEWEST_FIRST, { key: "profit", dir: "asc" }))).toEqual(["D", "B", "E", "C", "A"]);
  });

  it("sorts by margin; a sale with no margin to show (no cost typed yet) counts as the lowest", () => {
    expect(ids(sortSalesRecords(NEWEST_FIRST, { key: "margin", dir: "desc" }))).toEqual(["E", "A", "B", "D", "C"]);
    expect(ids(sortSalesRecords(NEWEST_FIRST, { key: "margin", dir: "asc" }))).toEqual(["C", "D", "B", "A", "E"]);
  });

  it("keeps equal figures in the order they came, ascending as well as descending (not reversed)", () => {
    const p = sale("P", "2026-01-03", 1000, 500);
    const q = sale("Q", "2026-01-02", 2000, 1000);
    const r = sale("R", "2026-01-01", 4000, 2000); // all three: margin 50
    expect(ids(sortSalesRecords([p, q, r], { key: "margin", dir: "desc" }))).toEqual(["P", "Q", "R"]);
    expect(ids(sortSalesRecords([p, q, r], { key: "margin", dir: "asc" }))).toEqual(["P", "Q", "R"]);
    const n1 = sale("N1", "2026-01-02", 100, 0);
    const n2 = sale("N2", "2026-01-01", 200, 0); // two with no margin
    expect(ids(sortSalesRecords([n1, n2, p], { key: "margin", dir: "asc" }))).toEqual(["N1", "N2", "P"]);
    expect(ids(sortSalesRecords([n1, n2, p], { key: "margin", dir: "desc" }))).toEqual(["P", "N1", "N2"]);
  });

  it("sorts money that arrives as DECIMAL strings as numbers (9000 is more than 10000.00 only as text)", () => {
    const nine = sale("nine", "2026-01-01", "9000.00", "0.00");
    const ten = sale("ten", "2026-01-02", "10000.00", "0.00");
    expect(ids(sortSalesRecords([nine, ten], { key: "total", dir: "desc" }))).toEqual(["ten", "nine"]);
  });
});
