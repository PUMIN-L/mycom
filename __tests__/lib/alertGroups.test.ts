// @vitest-environment node
/**
 * /crm/alerts groups its rows by how soon they are due: เลยกำหนด / วันนี้ /
 * ภายใน 7 วัน / ภายหลัง. This is the pure part — which group one alert is in,
 * and how a (already urgency-sorted) list is split into groups.
 */
import { describe, it, expect } from "vitest";
import {
  ALERT_GROUP_LABEL,
  ALERT_GROUP_ORDER,
  alertGroupOf,
  groupAlerts,
  type AlertGroup,
} from "@/app/lib/alertGroups";

describe("alertGroupOf — late and today follow the tone, whatever the date says", () => {
  it("a late tone is always เลยกำหนด", () => {
    expect(alertGroupOf("late", null)).toBe("late");
    expect(alertGroupOf("late", -4)).toBe("late");
    expect(alertGroupOf("late", 0)).toBe("late");
    expect(alertGroupOf("late", 3)).toBe("late");
    expect(alertGroupOf("late", 400)).toBe("late");
  });

  it("a today tone is always วันนี้", () => {
    expect(alertGroupOf("today", null)).toBe("today");
    expect(alertGroupOf("today", 0)).toBe("today");
    expect(alertGroupOf("today", 5)).toBe("today");
  });
});

describe("alertGroupOf — a normal tone is ภายใน 7 วัน for 1..7 days ahead, else ภายหลัง", () => {
  it("1 and 7 days ahead are the week (both ends are in)", () => {
    expect(alertGroupOf("normal", 1)).toBe("week");
    expect(alertGroupOf("normal", 4)).toBe("week");
    expect(alertGroupOf("normal", 7)).toBe("week");
  });

  it("8 days ahead and beyond are later", () => {
    expect(alertGroupOf("normal", 8)).toBe("later");
    expect(alertGroupOf("normal", 30)).toBe("later");
    expect(alertGroupOf("normal", 3650)).toBe("later");
  });

  it("no date (null) is later — an incomplete machine has none", () => {
    expect(alertGroupOf("normal", null)).toBe("later");
  });

  it("0, a negative number and a number that is not a day count are later", () => {
    expect(alertGroupOf("normal", 0)).toBe("later");
    expect(alertGroupOf("normal", -1)).toBe("later");
    expect(alertGroupOf("normal", Number.NaN)).toBe("later");
    expect(alertGroupOf("normal", Number.POSITIVE_INFINITY)).toBe("later");
  });
});

describe("the order and the words of the groups", () => {
  it("is เลยกำหนด → วันนี้ → ภายใน 7 วัน → ภายหลัง", () => {
    expect(ALERT_GROUP_ORDER).toEqual(["late", "today", "week", "later"]);
    expect(ALERT_GROUP_LABEL).toEqual({
      late: "เลยกำหนด",
      today: "วันนี้",
      week: "ภายใน 7 วัน",
      later: "ภายหลัง",
    });
  });

  it("every group in the order has a label", () => {
    for (const group of ALERT_GROUP_ORDER) expect(ALERT_GROUP_LABEL[group]).toBeTruthy();
  });
});

describe("groupAlerts", () => {
  interface Row {
    name: string;
    group: AlertGroup;
  }
  const row = (name: string, group: AlertGroup): Row => ({ name, group });
  const groupOf = (r: Row) => r.group;

  it("returns the groups in the fixed order, whatever order they first appear in", () => {
    const rows = [row("a", "later"), row("b", "week"), row("c", "today"), row("d", "late")];
    expect(groupAlerts(rows, groupOf).map((g) => g.group)).toEqual(["late", "today", "week", "later"]);
  });

  it("leaves an empty group out altogether", () => {
    const rows = [row("a", "later"), row("b", "late")];
    const groups = groupAlerts(rows, groupOf);
    expect(groups.map((g) => g.group)).toEqual(["late", "later"]);
    expect(groups.some((g) => g.group === "today")).toBe(false);
    expect(groups.some((g) => g.group === "week")).toBe(false);
  });

  it("an empty list gives no groups", () => {
    expect(groupAlerts([], groupOf)).toEqual([]);
  });

  it("keeps the input order inside a group (the list is already urgency-sorted — no re-sort)", () => {
    const rows = [
      row("z-late-1", "late"),
      row("a-week-1", "week"),
      row("m-late-2", "late"),
      row("b-week-2", "week"),
      row("a-late-3", "late"),
    ];
    const groups = groupAlerts(rows, groupOf);
    expect(groups.find((g) => g.group === "late")?.items.map((r) => r.name)).toEqual([
      "z-late-1",
      "m-late-2",
      "a-late-3",
    ]);
    expect(groups.find((g) => g.group === "week")?.items.map((r) => r.name)).toEqual(["a-week-1", "b-week-2"]);
  });

  it("puts every item in exactly one group and does not touch the input", () => {
    const rows = [row("a", "late"), row("b", "today"), row("c", "week"), row("d", "later"), row("e", "late")];
    const copy = [...rows];
    const groups = groupAlerts(rows, groupOf);
    expect(groups.reduce((n, g) => n + g.items.length, 0)).toBe(rows.length);
    expect(rows).toEqual(copy);
  });

  it("hands back the very same item objects", () => {
    const only = row("only", "today");
    expect(groupAlerts([only], groupOf)[0].items[0]).toBe(only);
  });
});
