/**
 * /crm/alerts — the look of a card comes from ONE word, its tone: "late" (red),
 * "today" (amber) or "normal" (calm gray) — the same for every card type, so
 * red only ever means "this is late". These are the rules for that word
 * (app/crm/alerts/alertStyles.ts), pure: the page passes the Bangkok day and
 * the days-left number in.
 */
import { describe, it, expect } from "vitest";
import {
  alertTone,
  PRIMARY_BUTTON,
  SECONDARY_BUTTON,
  TONE_BAR,
  TONE_CARD,
  TONE_CHIP,
  TONE_PILL,
} from "@/app/crm/alerts/alertStyles";

const TODAY = "2026-10-07";

type Row = {
  name: string;
  type: string;
  data: object;
  daysLeft: number | null;
  tone: "late" | "today" | "normal";
};

const ROWS: Row[] = [
  // visits and calls: the server's `overdue` flag, then the date
  { name: "visit, overdue", type: "schedule", data: { overdue: true, scheduledDate: "2026-10-03" }, daysLeft: null, tone: "late" },
  { name: "visit, today", type: "schedule", data: { overdue: false, scheduledDate: "2026-10-07" }, daysLeft: null, tone: "today" },
  { name: "visit, today as a datetime", type: "schedule", data: { overdue: false, scheduledDate: "2026-10-07T00:00:00" }, daysLeft: null, tone: "today" },
  { name: "visit, later", type: "schedule", data: { overdue: false, scheduledDate: "2026-10-09" }, daysLeft: null, tone: "normal" },
  { name: "visit, no date", type: "schedule", data: { overdue: false }, daysLeft: null, tone: "normal" },
  { name: "visit, overdue wins over a date of today", type: "schedule", data: { overdue: true, scheduledDate: "2026-10-07" }, daysLeft: null, tone: "late" },
  { name: "call, overdue", type: "customer_call", data: { overdue: true, scheduledDate: "2026-10-05" }, daysLeft: null, tone: "late" },
  { name: "call, today", type: "customer_call", data: { overdue: false, scheduledDate: "2026-10-07" }, daysLeft: null, tone: "today" },
  { name: "call, later", type: "customer_call", data: { overdue: false, scheduledDate: "2026-10-20" }, daysLeft: null, tone: "normal" },
  // warranty and calibration: the days left
  { name: "warranty, 3 days past", type: "warranty", data: {}, daysLeft: -3, tone: "late" },
  { name: "warranty, 1 day past", type: "warranty", data: {}, daysLeft: -1, tone: "late" },
  { name: "warranty, 0 days left", type: "warranty", data: {}, daysLeft: 0, tone: "today" },
  { name: "warranty, 13 days left", type: "warranty", data: {}, daysLeft: 13, tone: "normal" },
  { name: "warranty, no date", type: "warranty", data: {}, daysLeft: null, tone: "normal" },
  { name: "calibration, 5 days past", type: "calibration", data: {}, daysLeft: -5, tone: "late" },
  { name: "calibration, 0 days left", type: "calibration", data: {}, daysLeft: 0, tone: "today" },
  { name: "calibration, 20 days left", type: "calibration", data: {}, daysLeft: 20, tone: "normal" },
  { name: "calibration, no date", type: "calibration", data: {}, daysLeft: null, tone: "normal" },
  // วางบิล: the billing day against today
  { name: "bill, day passed", type: "billing_due", data: { billingDate: "2026-10-03" }, daysLeft: null, tone: "late" },
  { name: "bill, day is today", type: "billing_due", data: { billingDate: "2026-10-07" }, daysLeft: null, tone: "today" },
  { name: "bill, day is ahead", type: "billing_due", data: { billingDate: "2026-10-10" }, daysLeft: null, tone: "normal" },
  { name: "bill, no date", type: "billing_due", data: {}, daysLeft: null, tone: "normal" },
  // the rest
  { name: "missing document is late by definition", type: "missing_doc", data: { saleDate: "2026-09-01" }, daysLeft: null, tone: "late" },
  { name: "incomplete data is normal", type: "incomplete", data: { createdAt: "2026-10-01T00:00:00" }, daysLeft: null, tone: "normal" },
  { name: "an unknown type is normal", type: "something_new", data: {}, daysLeft: null, tone: "normal" },
];

describe("alertTone — which look a card gets", () => {
  it.each(ROWS)("$name -> $tone", ({ type, data, daysLeft, tone }) => {
    expect(alertTone({ type, data }, TODAY, daysLeft)).toBe(tone);
  });

  it("reads the day it is given, not the clock", () => {
    const visit = { type: "schedule", data: { overdue: false, scheduledDate: "2026-10-07" } };
    expect(alertTone(visit, "2026-10-07", null)).toBe("today");
    expect(alertTone(visit, "2026-10-06", null)).toBe("normal");
    const bill = { type: "billing_due", data: { billingDate: "2026-10-07" } };
    expect(alertTone(bill, "2026-10-08", null)).toBe("late");
  });
});

describe("the class strings every card takes from its tone", () => {
  it("the bar on the left: red late, amber today, gray otherwise", () => {
    expect(TONE_BAR).toEqual({ late: "bg-red-500", today: "bg-amber-400", normal: "bg-gray-200" });
  });

  it("the card", () => {
    expect(TONE_CARD.late).toContain("bg-white");
    expect(TONE_CARD.late).toContain("border-red-200");
    expect(TONE_CARD.today).toContain("bg-amber-50/60");
    expect(TONE_CARD.today).toContain("border-amber-200");
    expect(TONE_CARD.normal).toContain("bg-white");
    expect(TONE_CARD.normal).toContain("border-gray-100");
    for (const tone of ["late", "today", "normal"] as const) {
      // one hover for every type — no per-type hover border
      expect(TONE_CARD[tone]).toContain("hover:shadow-md");
      expect(TONE_CARD[tone]).not.toMatch(/hover:border-/);
    }
  });

  it("the type chip is red only when late", () => {
    expect(TONE_CHIP.late).toBe("bg-red-50 text-red-700");
    expect(TONE_CHIP.today).toBe("bg-gray-100 text-gray-700");
    expect(TONE_CHIP.normal).toBe("bg-gray-100 text-gray-700");
  });

  it("the date / days pill", () => {
    expect(TONE_PILL.late).toBe("text-red-700 bg-red-50");
    expect(TONE_PILL.today).toBe("text-amber-800 bg-amber-100");
    expect(TONE_PILL.normal).toBe("text-gray-500");
  });

  it("no card colour is a per-type colour", () => {
    const all = [TONE_BAR, TONE_CARD, TONE_CHIP, TONE_PILL, { PRIMARY_BUTTON, SECONDARY_BUTTON }]
      .flatMap((group) => Object.values(group))
      .join(" ");
    expect(all).not.toMatch(/\b(indigo|violet|cyan|sky|rose|blue|emerald)-/);
  });
});

describe("the two buttons", () => {
  it("PRIMARY is the brand orange with navy words", () => {
    expect(PRIMARY_BUTTON).toBe(
      "bg-[var(--brand-orange)] hover:bg-[var(--brand-orange-hover)] text-[var(--brand-navy)] font-semibold rounded-xl"
    );
  });

  it("SECONDARY is white with a gray border", () => {
    expect(SECONDARY_BUTTON).toBe(
      "bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 font-semibold rounded-xl"
    );
  });
});
