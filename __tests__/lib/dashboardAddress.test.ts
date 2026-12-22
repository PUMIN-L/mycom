// @vitest-environment node
/**
 * /dashboard keeps its period and its tab in the address (round 2, step 3):
 * `?period=<month|quarter|year>&value=<value>` and, when the tab is not ภาพรวม,
 * `&tab=<ranking|records>`. This pins the two pure halves — reading an address
 * (strictly: anything wrong is ignored) and building the next one (every other
 * parameter, like `?edit=`, kept).
 */
import { describe, it, expect } from "vitest";
import { readDashboardAddress, dashboardSearch } from "@/app/dashboard/dashboardAddress";

/** December 2026 (Bangkok): month index 11, Q4. The oldest period the pickers offer starts in 2022. */
const NOW = { year: 2026, month: 11 };

describe("readDashboardAddress — a good address", () => {
  it("reads a month, a quarter and a year", () => {
    expect(readDashboardAddress("?period=month&value=2026-11", NOW)).toEqual({ periodType: "month", periodValue: "2026-11" });
    expect(readDashboardAddress("?period=quarter&value=2026-Q3", NOW)).toEqual({ periodType: "quarter", periodValue: "2026-Q3" });
    expect(readDashboardAddress("?period=year&value=2025", NOW)).toEqual({ periodType: "year", periodValue: "2025" });
  });

  it("accepts the current period and the oldest one the pickers offer", () => {
    expect(readDashboardAddress("?period=month&value=2026-12", NOW)).toEqual({ periodType: "month", periodValue: "2026-12" });
    expect(readDashboardAddress("?period=quarter&value=2026-Q4", NOW)).toEqual({ periodType: "quarter", periodValue: "2026-Q4" });
    expect(readDashboardAddress("?period=year&value=2026", NOW)).toEqual({ periodType: "year", periodValue: "2026" });
    expect(readDashboardAddress("?period=month&value=2022-01", NOW)).toEqual({ periodType: "month", periodValue: "2022-01" });
    expect(readDashboardAddress("?period=quarter&value=2022-Q1", NOW)).toEqual({ periodType: "quarter", periodValue: "2022-Q1" });
    expect(readDashboardAddress("?period=year&value=2022", NOW)).toEqual({ periodType: "year", periodValue: "2022" });
  });

  it("works with or without the leading ?", () => {
    expect(readDashboardAddress("period=month&value=2026-11", NOW)).toEqual({ periodType: "month", periodValue: "2026-11" });
  });

  it("reads the tab: ranking and records; ภาพรวม (overview or nothing) is the default and says nothing", () => {
    expect(readDashboardAddress("?tab=records", NOW)).toEqual({ tab: "records" });
    expect(readDashboardAddress("?tab=ranking", NOW)).toEqual({ tab: "ranking" });
    expect(readDashboardAddress("?tab=overview", NOW)).toEqual({});
    expect(readDashboardAddress("", NOW)).toEqual({});
    expect(readDashboardAddress("?", NOW)).toEqual({});
  });

  it("reads the period and the tab together, and leaves every other parameter alone", () => {
    expect(readDashboardAddress("?edit=sale-1&period=quarter&value=2026-Q2&tab=records", NOW)).toEqual({
      periodType: "quarter",
      periodValue: "2026-Q2",
      tab: "records",
    });
  });
});

describe("readDashboardAddress — anything wrong is ignored", () => {
  it("ignores a period that is not month, quarter or year — and then the value with it", () => {
    expect(readDashboardAddress("?period=week&value=2026-11", NOW)).toEqual({});
    expect(readDashboardAddress("?period=Month&value=2026-11", NOW)).toEqual({});
    expect(readDashboardAddress("?period=&value=2026-11", NOW)).toEqual({});
  });

  it("ignores a value that has no period", () => {
    expect(readDashboardAddress("?value=2026-11", NOW)).toEqual({});
    expect(readDashboardAddress("?value=2026", NOW)).toEqual({});
  });

  it("a period with no value, or a bad one, opens that type's current period", () => {
    expect(readDashboardAddress("?period=month", NOW)).toEqual({ periodType: "month", periodValue: "2026-12" });
    expect(readDashboardAddress("?period=quarter", NOW)).toEqual({ periodType: "quarter", periodValue: "2026-Q4" });
    expect(readDashboardAddress("?period=year", NOW)).toEqual({ periodType: "year", periodValue: "2026" });
    expect(readDashboardAddress("?period=month&value=", NOW)).toEqual({ periodType: "month", periodValue: "2026-12" });
  });

  it("a value that does not read back as itself is not a value", () => {
    const bad = ["2026-13", "2026-00", "2026-5", "2026-11-05", "02026-11", "abc", "2026-Q3", " 2026-11", "2026-11 ", "--"];
    for (const value of bad) {
      expect(readDashboardAddress(`?period=month&value=${encodeURIComponent(value)}`, NOW), `month ${value}`).toEqual({
        periodType: "month",
        periodValue: "2026-12",
      });
    }
    for (const value of ["2026-Q5", "2026-Q0", "2026-q3", "2026-3", "2026-11", "2026Q3", "x-Q1"]) {
      expect(readDashboardAddress(`?period=quarter&value=${encodeURIComponent(value)}`, NOW), `quarter ${value}`).toEqual({
        periodType: "quarter",
        periodValue: "2026-Q4",
      });
    }
    for (const value of ["02026", "26", "2026.5", "twenty", "2026-11", "1e3", "-2026"]) {
      expect(readDashboardAddress(`?period=year&value=${encodeURIComponent(value)}`, NOW), `year ${value}`).toEqual({
        periodType: "year",
        periodValue: "2026",
      });
    }
  });

  it("a period in the future is not offered, so it opens the current one", () => {
    expect(readDashboardAddress("?period=month&value=2027-01", NOW)).toEqual({ periodType: "month", periodValue: "2026-12" });
    expect(readDashboardAddress("?period=quarter&value=2027-Q1", NOW)).toEqual({ periodType: "quarter", periodValue: "2026-Q4" });
    expect(readDashboardAddress("?period=year&value=2027", NOW)).toEqual({ periodType: "year", periodValue: "2026" });
    // A month that is later THIS year is the future too (the page is at the start of the year here).
    expect(readDashboardAddress("?period=month&value=2026-06", { year: 2026, month: 2 })).toEqual({ periodType: "month", periodValue: "2026-03" });
    expect(readDashboardAddress("?period=quarter&value=2026-Q3", { year: 2026, month: 2 })).toEqual({ periodType: "quarter", periodValue: "2026-Q1" });
  });

  it("a period older than the pickers reach is not offered either", () => {
    expect(readDashboardAddress("?period=month&value=2021-12", NOW)).toEqual({ periodType: "month", periodValue: "2026-12" });
    expect(readDashboardAddress("?period=quarter&value=2021-Q4", NOW)).toEqual({ periodType: "quarter", periodValue: "2026-Q4" });
    expect(readDashboardAddress("?period=year&value=2021", NOW)).toEqual({ periodType: "year", periodValue: "2026" });
    expect(readDashboardAddress("?period=year&value=1999", NOW)).toEqual({ periodType: "year", periodValue: "2026" });
  });

  it("reads the oldest year from NOW, not from a fixed year", () => {
    expect(readDashboardAddress("?period=year&value=2023", { year: 2027, month: 0 })).toEqual({ periodType: "year", periodValue: "2023" });
    expect(readDashboardAddress("?period=year&value=2022", { year: 2027, month: 0 })).toEqual({ periodType: "year", periodValue: "2027" });
  });

  it("ignores a tab it does not know", () => {
    expect(readDashboardAddress("?tab=settings", NOW)).toEqual({});
    expect(readDashboardAddress("?tab=Records", NOW)).toEqual({});
    expect(readDashboardAddress("?tab=", NOW)).toEqual({});
    expect(readDashboardAddress("?tab=records%00", NOW)).toEqual({});
  });

  it("keeps nothing from bad input", () => {
    const hostile = readDashboardAddress("?period=month&value=<script>alert(1)</script>&tab=<img src=x>&edit=x", NOW);
    expect(hostile).toEqual({ periodType: "month", periodValue: "2026-12" });
    expect(Object.keys(hostile).sort()).toEqual(["periodType", "periodValue"]);
  });
});

describe("dashboardSearch — the address for what is on screen", () => {
  const search = (current: string, view: Parameters<typeof dashboardSearch>[1]) => new URLSearchParams(dashboardSearch(current, view));

  it("writes the period and the value", () => {
    expect(dashboardSearch("", { periodType: "month", periodValue: "2026-11", tab: "overview" })).toBe("?period=month&value=2026-11");
    expect(dashboardSearch("", { periodType: "quarter", periodValue: "2026-Q3", tab: "overview" })).toBe("?period=quarter&value=2026-Q3");
    expect(dashboardSearch("", { periodType: "year", periodValue: "2026", tab: "overview" })).toBe("?period=year&value=2026");
  });

  it("writes the tab when it is not ภาพรวม, and no tab for ภาพรวม", () => {
    expect(dashboardSearch("", { periodType: "year", periodValue: "2026", tab: "records" })).toBe("?period=year&value=2026&tab=records");
    expect(dashboardSearch("", { periodType: "year", periodValue: "2026", tab: "ranking" })).toBe("?period=year&value=2026&tab=ranking");
    expect(search("", { periodType: "year", periodValue: "2026", tab: "overview" }).has("tab")).toBe(false);
  });

  it("drops the tab of the address that came before when the page is back on ภาพรวม", () => {
    const next = search("?period=year&value=2026&tab=records", { periodType: "year", periodValue: "2026", tab: "overview" });
    expect(next.has("tab")).toBe(false);
    expect(next.get("period")).toBe("year");
  });

  it("keeps every other parameter — ?edit= still opens a sale — and changes only period, value and tab", () => {
    const next = search("?edit=sale-77&foo=bar&period=year&value=2025&tab=ranking", {
      periodType: "month",
      periodValue: "2026-11",
      tab: "records",
    });
    expect(next.get("edit")).toBe("sale-77");
    expect(next.get("foo")).toBe("bar");
    expect(next.get("period")).toBe("month");
    expect(next.get("value")).toBe("2026-11");
    expect(next.get("tab")).toBe("records");
    expect([...next.keys()].sort()).toEqual(["edit", "foo", "period", "tab", "value"]);
  });

  it("keeps ?edit= when there was no period yet", () => {
    expect(dashboardSearch("?edit=abc", { periodType: "month", periodValue: "2026-11", tab: "records" })).toBe(
      "?edit=abc&period=month&value=2026-11&tab=records"
    );
  });

  it("does not put a second copy of a parameter in", () => {
    const text = dashboardSearch("?period=year&period=month&value=1&value=2&tab=records&tab=ranking", {
      periodType: "quarter",
      periodValue: "2026-Q2",
      tab: "overview",
    });
    expect(text).toBe("?period=quarter&value=2026-Q2");
  });

  it("takes the current search with or without its ?", () => {
    expect(dashboardSearch("edit=abc", { periodType: "year", periodValue: "2026", tab: "overview" })).toBe("?edit=abc&period=year&value=2026");
  });

  it("what it writes reads back as the same view", () => {
    for (const [periodType, periodValue] of [["month", "2026-11"], ["quarter", "2026-Q3"], ["year", "2025"]] as const) {
      for (const tab of ["overview", "ranking", "records"] as const) {
        const read = readDashboardAddress(dashboardSearch("?edit=x", { periodType, periodValue, tab }), NOW);
        expect(read).toEqual({ periodType, periodValue, ...(tab === "overview" ? {} : { tab }) });
      }
    }
  });
});
