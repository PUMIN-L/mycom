// @vitest-environment node
/**
 * The dashboard's period — read, named in the Christian year, stepped and compared one way
 * for the server and the page.
 */
import { describe, it, expect } from "vitest";
import {
  comparePeriods,
  currentPeriodName,
  currentPeriodValue,
  earliestPeriodValue,
  parsePeriod,
  periodDateRange,
  periodLabel,
  PERIOD_YEARS_BACK,
  previousPeriodPhrase,
  sameLastYearDateRange,
  sameLastYearPhrase,
  shiftPeriod,
  TREND_MONTHS,
  trendMonthsRange,
} from "@/app/lib/dashboardPeriod";

/** 19 Oct 2026 (Bangkok): month index 9, Q4. */
const NOW = { year: 2026, month: 9 };

describe("periodLabel — names in the Christian year, like every other date in the system", () => {
  it("names a year, a quarter and a month", () => {
    expect(periodLabel("year", "2026", NOW)).toBe("ปี 2026");
    expect(periodLabel("quarter", "2026-Q4", NOW)).toBe("ไตรมาส 4 ปี 2026");
    expect(periodLabel("month", "2026-10", NOW)).toBe("เดือน ต.ค. 2026");
    expect(periodLabel("month", "2025-01", NOW)).toBe("เดือน ม.ค. 2025");
  });

  it("names the current period when no value is given", () => {
    expect(periodLabel("year", undefined, NOW)).toBe("ปี 2026");
    expect(periodLabel("quarter", undefined, NOW)).toBe("ไตรมาส 4 ปี 2026");
    expect(periodLabel("month", undefined, NOW)).toBe("เดือน ต.ค. 2026");
  });

  it("never adds 543: the year is the one the period holds, in every name", () => {
    for (const [type, value] of [["year", "2026"], ["quarter", "2026-Q4"], ["month", "2026-10"], ["month", "2027-01"]] as const) {
      const label = periodLabel(type, value, NOW);
      expect(label).toContain(value.slice(0, 4));
      expect(label).not.toMatch(/25[6-9]\d/);
    }
    expect(periodLabel("month", "2027-01", NOW)).toBe("เดือน ม.ค. 2027");
  });

  it("no longer exports a Buddhist-year helper", async () => {
    const mod = (await import("@/app/lib/dashboardPeriod")) as Record<string, unknown>;
    expect(mod.buddhistYear).toBeUndefined();
  });
});

describe("parsePeriod — a malformed part falls back to now's, never to a NaN date", () => {
  it("reads well-formed values", () => {
    expect(parsePeriod("quarter", "2025-Q2", NOW)).toEqual({ year: 2025, quarter: 2, month: 3 });
    expect(parsePeriod("month", "2025-12", NOW)).toEqual({ year: 2025, quarter: 4, month: 11 });
  });

  it("falls back part by part", () => {
    expect(parsePeriod("quarter", "2025-Q9", NOW)).toEqual({ year: 2025, quarter: 4, month: 9 });
    expect(parsePeriod("month", "2025-13", NOW)).toMatchObject({ year: 2025, month: 9 });
    expect(parsePeriod("month", "abc", NOW)).toMatchObject({ year: 2026, month: 9 });
    expect(parsePeriod("year", "20x6", NOW)).toMatchObject({ year: 2026 });
    expect(parsePeriod("month", "2025-1x", NOW)).toMatchObject({ year: 2025, month: 9 });
  });
});

describe("shiftPeriod — one step at a time, across year boundaries", () => {
  it("steps months", () => {
    expect(shiftPeriod("month", "2026-10", -1, NOW)).toBe("2026-09");
    expect(shiftPeriod("month", "2026-01", -1, NOW)).toBe("2025-12");
    expect(shiftPeriod("month", "2025-12", 1, NOW)).toBe("2026-01");
  });

  it("steps quarters", () => {
    expect(shiftPeriod("quarter", "2026-Q1", -1, NOW)).toBe("2025-Q4");
    expect(shiftPeriod("quarter", "2025-Q4", 1, NOW)).toBe("2026-Q1");
    expect(shiftPeriod("quarter", "2026-Q2", 2, NOW)).toBe("2026-Q4");
  });

  it("steps years", () => {
    expect(shiftPeriod("year", "2026", -1, NOW)).toBe("2025");
    expect(shiftPeriod("year", "2025", 1, NOW)).toBe("2026");
  });
});

describe("currentPeriodValue / comparePeriods", () => {
  it("gives the period now falls in", () => {
    expect(currentPeriodValue("year", NOW)).toBe("2026");
    expect(currentPeriodValue("quarter", NOW)).toBe("2026-Q4");
    expect(currentPeriodValue("month", NOW)).toBe("2026-10");
    expect(currentPeriodValue("month", { year: 2026, month: 0 })).toBe("2026-01");
  });

  it("orders periods of a type", () => {
    expect(comparePeriods("month", "2026-09", "2026-10", NOW)).toBeLessThan(0);
    expect(comparePeriods("month", "2026-10", "2026-10", NOW)).toBe(0);
    expect(comparePeriods("quarter", "2027-Q1", "2026-Q4", NOW)).toBeGreaterThan(0);
    expect(comparePeriods("year", "2022", "2026", NOW)).toBeLessThan(0);
  });
});

describe("phrases", () => {
  it("says what a change is measured against", () => {
    expect(previousPeriodPhrase("month")).toBe("จากเดือนก่อน");
    expect(previousPeriodPhrase("quarter")).toBe("จากไตรมาสก่อน");
    expect(previousPeriodPhrase("year")).toBe("จากปีก่อน");
  });

  it("names the current period for the jump-back button", () => {
    expect(currentPeriodName("month")).toBe("เดือนนี้");
    expect(currentPeriodName("quarter")).toBe("ไตรมาสนี้");
    expect(currentPeriodName("year")).toBe("ปีนี้");
  });
});

describe("periodDateRange", () => {
  it("covers a year, a quarter and a month — the end is the day after the last one", () => {
    expect(periodDateRange("year", "2026", NOW)).toEqual({ start: "2026-01-01", end: "2027-01-01" });
    expect(periodDateRange("quarter", "2026-Q4", NOW)).toEqual({ start: "2026-10-01", end: "2027-01-01" });
    expect(periodDateRange("quarter", "2026-Q1", NOW)).toEqual({ start: "2026-01-01", end: "2026-04-01" });
    expect(periodDateRange("month", "2026-12", NOW)).toEqual({ start: "2026-12-01", end: "2027-01-01" });
    expect(periodDateRange("month", "2026-02", NOW)).toEqual({ start: "2026-02-01", end: "2026-03-01" });
  });

  it("reads a malformed part as now's, like the rest of the period helpers", () => {
    expect(periodDateRange("quarter", "2026-Q9", NOW)).toEqual({ start: "2026-10-01", end: "2027-01-01" });
    expect(periodDateRange("month", "2026-13", NOW)).toEqual({ start: "2026-10-01", end: "2026-11-01" });
    expect(periodDateRange("year", undefined, NOW)).toEqual({ start: "2026-01-01", end: "2027-01-01" });
  });
});

describe("trendMonthsRange — the six months a card's trend line covers", () => {
  /** December 2026: every month of 2026 is behind us, so a period ends where it ends. */
  const DECEMBER = { year: 2026, month: 11 };

  it("is six months", () => {
    expect(TREND_MONTHS).toBe(6);
  });

  it("ends at the month itself: month 2026-11 → 2026-06 … 2026-11 (the end is the first day AFTER)", () => {
    expect(trendMonthsRange("month", "2026-11", DECEMBER)).toEqual({ start: "2026-06-01", end: "2026-12-01" });
  });

  it("ends at the quarter's last month: 2026-Q3 → 2026-04 … 2026-09", () => {
    expect(trendMonthsRange("quarter", "2026-Q3", DECEMBER)).toEqual({ start: "2026-04-01", end: "2026-10-01" });
  });

  it("ends at December for a past year: 2025 → 2025-07 … 2025-12", () => {
    expect(trendMonthsRange("year", "2025", DECEMBER)).toEqual({ start: "2025-07-01", end: "2026-01-01" });
  });

  it("ends at the current month for this year, never in the empty future months", () => {
    // now is December: the whole second half of the year
    expect(trendMonthsRange("year", "2026", { year: 2026, month: 11 })).toEqual({ start: "2026-07-01", end: "2027-01-01" });
    // now is August: 2026-03 … 2026-08
    expect(trendMonthsRange("year", "2026", { year: 2026, month: 7 })).toEqual({ start: "2026-03-01", end: "2026-09-01" });
  });

  it("ends at the current month for the current quarter too (2026-Q4 while it is October)", () => {
    expect(trendMonthsRange("quarter", "2026-Q4", NOW)).toEqual({ start: "2026-05-01", end: "2026-11-01" });
  });

  it("crosses the year when the six months do: January 2026 → 2025-08 … 2026-01", () => {
    expect(trendMonthsRange("month", "2026-01", DECEMBER)).toEqual({ start: "2025-08-01", end: "2026-02-01" });
    expect(trendMonthsRange("quarter", "2026-Q1", { year: 2026, month: 2 })).toEqual({ start: "2025-10-01", end: "2026-04-01" });
    expect(trendMonthsRange("year", "2026", { year: 2026, month: 0 })).toEqual({ start: "2025-08-01", end: "2026-02-01" });
  });

  it("always spans exactly six calendar months", () => {
    const months = (r: { start: string; end: string }) => {
      const [sy, sm] = r.start.split("-").map(Number);
      const [ey, em] = r.end.split("-").map(Number);
      return ey * 12 + em - (sy * 12 + sm);
    };
    for (const [type, value] of [["month", "2026-01"], ["month", "2026-12"], ["quarter", "2025-Q2"], ["year", "2024"], ["year", "2026"]] as const) {
      expect(months(trendMonthsRange(type, value, { year: 2026, month: 9 })), `${type} ${value}`).toBe(6);
    }
  });

  it("reads a malformed value as now's, like the other period helpers", () => {
    expect(trendMonthsRange("month", "2026-13", NOW)).toEqual({ start: "2026-05-01", end: "2026-11-01" });
    expect(trendMonthsRange("year", undefined, NOW)).toEqual({ start: "2026-05-01", end: "2026-11-01" });
  });
});

describe("sameLastYearPhrase / sameLastYearDateRange — the same period one year earlier", () => {
  it("says what the second change line is measured against; a year has none (its previous period already is last year)", () => {
    expect(sameLastYearPhrase("month")).toBe("จากเดือนเดียวกันปีก่อน");
    expect(sameLastYearPhrase("quarter")).toBe("จากไตรมาสเดียวกันปีก่อน");
    expect(sameLastYearPhrase("year")).toBe("");
  });

  it("is twelve months back for a month, four quarters back for a quarter, and nothing for a year", () => {
    expect(sameLastYearDateRange("month", "2026-11", NOW)).toEqual({ start: "2025-11-01", end: "2025-12-01" });
    expect(sameLastYearDateRange("month", "2026-01", NOW)).toEqual({ start: "2025-01-01", end: "2025-02-01" });
    expect(sameLastYearDateRange("quarter", "2026-Q3", NOW)).toEqual({ start: "2025-07-01", end: "2025-10-01" });
    expect(sameLastYearDateRange("quarter", "2026-Q1", NOW)).toEqual({ start: "2025-01-01", end: "2025-04-01" });
    expect(sameLastYearDateRange("year", "2026", NOW)).toBeNull();
  });

  it("is the same days, a year apart (shiftPeriod by -12 months / -4 quarters)", () => {
    expect(shiftPeriod("month", "2026-11", -12, NOW)).toBe("2025-11");
    expect(shiftPeriod("quarter", "2026-Q3", -4, NOW)).toBe("2025-Q3");
  });
});

describe("how far back the pickers reach", () => {
  it("is four years, and the oldest period of each type starts in January of that year", () => {
    expect(PERIOD_YEARS_BACK).toBe(4);
    expect(earliestPeriodValue("year", NOW)).toBe("2022");
    expect(earliestPeriodValue("quarter", NOW)).toBe("2022-Q1");
    expect(earliestPeriodValue("month", NOW)).toBe("2022-01");
  });
});
