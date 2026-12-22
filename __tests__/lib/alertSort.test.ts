// @vitest-environment node
/**
 * The order of the cards on /crm/alerts.
 *
 * The page used to put only OVERDUE schedules and calls first, so a call booked
 * for TODAY sat below the missing documents and the expired warranties. The
 * tiers (lower comes first):
 *   0  schedule / customer_call that is overdue
 *   1  schedule / customer_call whose date is today
 *   2  missing_doc; billing_due whose billing day has come
 *   3  warranty / calibration with days left <= 0
 *   4  everything else
 * Inside a tier the order the server sent is kept, except that dated items
 * (tiers 0 and 1) go oldest first.
 */
import { describe, it, expect } from "vitest";
import {
  alertUrgencyRank,
  compareAlertsByUrgency,
  sortAlertsByUrgency,
} from "@/app/lib/alertSort";

const TODAY = "2026-10-07";

interface Item {
  type: string;
  data: {
    name: string;
    overdue?: boolean;
    scheduledDate?: string;
    billingDate?: string;
    daysLeft?: number | null;
  };
}

const item = (type: string, name: string, data: Omit<Item["data"], "name"> = {}): Item => ({
  type,
  data: { name, ...data },
});
const daysLeftOf = (a: Item) => a.data.daysLeft ?? null;
const rank = (a: Item) => alertUrgencyRank(a, TODAY, daysLeftOf(a));
const sorted = (list: Item[]) => sortAlertsByUrgency(list, TODAY, daysLeftOf).map((a) => a.data.name);

describe("alertUrgencyRank — which tier a card is in", () => {
  it("0: an overdue service visit or follow-up call", () => {
    expect(rank(item("schedule", "s", { overdue: true, scheduledDate: "2026-10-03" }))).toBe(0);
    expect(rank(item("customer_call", "c", { overdue: true, scheduledDate: "2026-10-03" }))).toBe(0);
  });

  it("0 wins over 1: overdue even when its date reads as today", () => {
    expect(rank(item("customer_call", "c", { overdue: true, scheduledDate: TODAY }))).toBe(0);
  });

  it("1: a visit or call booked for today, a time part on the date or not", () => {
    expect(rank(item("schedule", "s", { overdue: false, scheduledDate: TODAY }))).toBe(1);
    expect(rank(item("customer_call", "c", { overdue: false, scheduledDate: TODAY }))).toBe(1);
    expect(rank(item("customer_call", "c", { overdue: false, scheduledDate: "2026-10-07T00:00:00" }))).toBe(1);
  });

  it("4: a visit or call on a later day", () => {
    expect(rank(item("schedule", "s", { overdue: false, scheduledDate: "2026-10-08" }))).toBe(4);
    expect(rank(item("customer_call", "c", { overdue: false, scheduledDate: "2026-12-01" }))).toBe(4);
  });

  it("2: a missing document, and a bill whose day has come", () => {
    expect(rank(item("missing_doc", "m"))).toBe(2);
    expect(rank(item("billing_due", "b", { billingDate: TODAY }))).toBe(2);
    expect(rank(item("billing_due", "b", { billingDate: "2026-10-01" }))).toBe(2);
  });

  it("4: a bill whose day has not come yet", () => {
    expect(rank(item("billing_due", "b", { billingDate: "2026-10-08" }))).toBe(4);
    expect(rank(item("billing_due", "b", { billingDate: "2026-10-14" }))).toBe(4);
  });

  it("3: a warranty or a calibration with 0 or fewer days left", () => {
    expect(rank(item("warranty", "w", { daysLeft: 0 }))).toBe(3);
    expect(rank(item("warranty", "w", { daysLeft: -3 }))).toBe(3);
    expect(rank(item("calibration", "k", { daysLeft: 0 }))).toBe(3);
    expect(rank(item("calibration", "k", { daysLeft: -40 }))).toBe(3);
  });

  it("4: a warranty or a calibration with days left, or with no date", () => {
    expect(rank(item("warranty", "w", { daysLeft: 1 }))).toBe(4);
    expect(rank(item("warranty", "w", { daysLeft: 20 }))).toBe(4);
    expect(rank(item("calibration", "k", { daysLeft: 20 }))).toBe(4);
    expect(rank(item("warranty", "w", { daysLeft: null }))).toBe(4);
    expect(rank(item("calibration", "k"))).toBe(4);
  });

  it("4: incomplete data, and any type it does not know", () => {
    expect(rank(item("incomplete", "i"))).toBe(4);
    expect(rank(item("something_new", "x"))).toBe(4);
  });

  it("reads an alert whose data is not an object of the expected shape without throwing", () => {
    expect(alertUrgencyRank({ type: "schedule", data: {} }, TODAY, null)).toBe(4);
    expect(alertUrgencyRank({ type: "billing_due", data: {} }, TODAY, null)).toBe(4);
  });
});

describe("sortAlertsByUrgency — the order on the all tab", () => {
  it("overdue call, today's call, missing document, expired warranty, future call", () => {
    const list = [
      item("customer_call", "future call", { overdue: false, scheduledDate: "2026-10-20" }),
      item("warranty", "expired warranty", { daysLeft: -3 }),
      item("missing_doc", "missing document"),
      item("customer_call", "today's call", { overdue: false, scheduledDate: TODAY }),
      item("customer_call", "overdue call", { overdue: true, scheduledDate: "2026-10-05" }),
    ];
    expect(sorted(list)).toEqual([
      "overdue call",
      "today's call",
      "missing document",
      "expired warranty",
      "future call",
    ]);
  });

  it("a call booked for today is above a missing document and above an expired warranty", () => {
    const out = sorted([
      item("missing_doc", "missing document"),
      item("warranty", "expired warranty", { daysLeft: -1 }),
      item("customer_call", "today's call", { overdue: false, scheduledDate: TODAY }),
    ]);
    expect(out[0]).toBe("today's call");
  });

  it("a service visit booked for today is in tier 1 like a call", () => {
    const out = sorted([
      item("missing_doc", "missing document"),
      item("schedule", "today's visit", { overdue: false, scheduledDate: TODAY }),
    ]);
    expect(out).toEqual(["today's visit", "missing document"]);
  });

  it("overdue comes above today", () => {
    const out = sorted([
      item("customer_call", "today's call", { overdue: false, scheduledDate: TODAY }),
      item("schedule", "overdue visit", { overdue: true, scheduledDate: "2026-10-06" }),
    ]);
    expect(out).toEqual(["overdue visit", "today's call"]);
  });

  it("two overdue items go oldest first, a visit and a call mixed", () => {
    const out = sorted([
      item("schedule", "overdue 5 Oct", { overdue: true, scheduledDate: "2026-10-05" }),
      item("customer_call", "overdue 1 Oct", { overdue: true, scheduledDate: "2026-10-01" }),
      item("customer_call", "overdue 3 Oct", { overdue: true, scheduledDate: "2026-10-03" }),
    ]);
    expect(out).toEqual(["overdue 1 Oct", "overdue 3 Oct", "overdue 5 Oct"]);
  });

  it("an overdue calibration is above a warranty with 20 days left", () => {
    const out = sorted([
      item("warranty", "warranty 20 days", { daysLeft: 20 }),
      item("calibration", "calibration overdue", { daysLeft: -10 }),
    ]);
    expect(out).toEqual(["calibration overdue", "warranty 20 days"]);
  });

  it("an overdue calibration sits with the expired warranties, in the order they came", () => {
    const out = sorted([
      item("warranty", "expired warranty", { daysLeft: -2 }),
      item("calibration", "calibration overdue", { daysLeft: -10 }),
      item("incomplete", "incomplete"),
    ]);
    expect(out).toEqual(["expired warranty", "calibration overdue", "incomplete"]);
  });

  it("a bill whose day has come is with the missing documents; a later bill is not", () => {
    const out = sorted([
      item("billing_due", "bill later", { billingDate: "2026-10-14" }),
      item("billing_due", "bill due", { billingDate: "2026-10-07" }),
      item("warranty", "expired warranty", { daysLeft: -1 }),
    ]);
    expect(out).toEqual(["bill due", "expired warranty", "bill later"]);
  });

  it("equal items keep the order they came in (tiers 2, 3 and 4)", () => {
    const list = [
      item("incomplete", "i1"),
      item("missing_doc", "m1"),
      item("warranty", "w1", { daysLeft: 30 }),
      item("missing_doc", "m2"),
      item("incomplete", "i2"),
      item("calibration", "k1", { daysLeft: -4 }),
      item("warranty", "w2", { daysLeft: -4 }),
      item("missing_doc", "m3"),
    ];
    expect(sorted(list)).toEqual(["m1", "m2", "m3", "k1", "w2", "i1", "w1", "i2"]);
  });

  it("two items on the same day keep the order they came in", () => {
    const out = sorted([
      item("customer_call", "today B", { overdue: false, scheduledDate: TODAY }),
      item("schedule", "today A", { overdue: false, scheduledDate: TODAY }),
    ]);
    expect(out).toEqual(["today B", "today A"]);
  });

  it("a scheduledDate with a time part still counts as today, and sorts by its day", () => {
    const out = sorted([
      item("missing_doc", "missing document"),
      item("customer_call", "call with time", { overdue: false, scheduledDate: "2026-10-07T00:00:00" }),
      item("customer_call", "overdue with time", { overdue: true, scheduledDate: "2026-10-06T09:30:00" }),
    ]);
    expect(out).toEqual(["overdue with time", "call with time", "missing document"]);
  });

  it("does not change the list it was given", () => {
    const list = [
      item("missing_doc", "m"),
      item("customer_call", "c", { overdue: true, scheduledDate: "2026-10-01" }),
    ];
    const before = list.map((a) => a.data.name);
    sortAlertsByUrgency(list, TODAY, daysLeftOf);
    expect(list.map((a) => a.data.name)).toEqual(before);
  });

  it("an empty list stays empty", () => {
    expect(sortAlertsByUrgency([], TODAY, daysLeftOf)).toEqual([]);
  });
});

describe("compareAlertsByUrgency", () => {
  const overdue = item("customer_call", "overdue", { overdue: true, scheduledDate: "2026-10-05" });
  const todayCall = item("customer_call", "today", { overdue: false, scheduledDate: TODAY });
  const missing = item("missing_doc", "missing");

  it("is negative when the first is more urgent, positive when the second is, 0 when equal", () => {
    expect(compareAlertsByUrgency(overdue, todayCall, TODAY, daysLeftOf)).toBeLessThan(0);
    expect(compareAlertsByUrgency(missing, todayCall, TODAY, daysLeftOf)).toBeGreaterThan(0);
    expect(compareAlertsByUrgency(missing, item("missing_doc", "m2"), TODAY, daysLeftOf)).toBe(0);
  });

  it("puts the older of two overdue items first", () => {
    const older = item("schedule", "older", { overdue: true, scheduledDate: "2026-10-01" });
    expect(compareAlertsByUrgency(older, overdue, TODAY, daysLeftOf)).toBeLessThan(0);
    expect(compareAlertsByUrgency(overdue, older, TODAY, daysLeftOf)).toBeGreaterThan(0);
  });
});
