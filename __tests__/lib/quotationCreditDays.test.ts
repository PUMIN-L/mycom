/**
 * `withCreditDays` (app/quotation/creditDays.ts) — what the เครดิต (วัน) box does to the document.
 *
 * `creditDays` is OPTIONAL on the quotation, like `customerId` / `noCompany`: a quotation is one JSON blob, so one saved before
 * the field existed has no such key and must open (and compare, and save) exactly as it was. So the key is written only when a
 * number is typed, REMOVED when the box is emptied, and never left behind as `undefined` / `null` / `NaN`.
 */
import { describe, it, expect } from "vitest";
import { withCreditDays, DEFAULT_CREDIT_DAYS } from "@/app/quotation/creditDays";

type Doc = { docNo: string; creditDays?: number };
const OLD: Doc = { docNo: "QT1" };

describe("DEFAULT_CREDIT_DAYS", () => {
  // The owner (2026-12-15): "เครดิตในใบเสนอราคาให้ค่าเริ่มต้นเป็น 30 วัน" — a NEW quotation's เครดิต box starts at 30.
  it("is 30 — what a brand-new quotation starts with (the page puts it on `freshState` only, never on an old saved one)", () => {
    expect(DEFAULT_CREDIT_DAYS).toBe(30);
  });

  it("is a number the box accepts as it stands: typing it again changes nothing, emptying the box still removes the key", () => {
    const fresh: Doc = { ...OLD, creditDays: DEFAULT_CREDIT_DAYS };
    expect(withCreditDays(fresh, String(DEFAULT_CREDIT_DAYS))).toBe(fresh);
    expect("creditDays" in withCreditDays(fresh, "")).toBe(false);
  });
});

describe("withCreditDays", () => {
  it("a typed number is written", () => {
    expect(withCreditDays(OLD, "30")).toEqual({ docNo: "QT1", creditDays: 30 });
    expect(withCreditDays({ ...OLD, creditDays: 30 }, "45")).toEqual({ docNo: "QT1", creditDays: 45 });
  });

  it("0 is a number too: pay at once — it is kept, not mistaken for an empty box", () => {
    const next = withCreditDays(OLD, "0");
    expect(next).toEqual({ docNo: "QT1", creditDays: 0 });
    expect("creditDays" in next).toBe(true);
  });

  it("only digits count: anything else typed is ignored", () => {
    expect(withCreditDays({ ...OLD, creditDays: 3 }, "3a")).toEqual({ docNo: "QT1", creditDays: 3 });
    expect(withCreditDays(OLD, "3 0")).toEqual({ docNo: "QT1", creditDays: 30 });
    expect(withCreditDays(OLD, "30 วัน")).toEqual({ docNo: "QT1", creditDays: 30 });
    expect(withCreditDays(OLD, "-5")).toEqual({ docNo: "QT1", creditDays: 5 });
    expect(withCreditDays(OLD, "1.5")).toEqual({ docNo: "QT1", creditDays: 15 });
    expect(withCreditDays(OLD, "٣٠")).not.toHaveProperty("creditDays"); // Arabic-Indic digits are not digits here
  });

  it("at most three digits are kept", () => {
    expect(withCreditDays(OLD, "1234")).toEqual({ docNo: "QT1", creditDays: 123 });
    expect(withCreditDays(OLD, "999999")).toEqual({ docNo: "QT1", creditDays: 999 });
  });

  it("leading zeros are read as the number they spell", () => {
    expect(withCreditDays({ ...OLD, creditDays: 0 }, "05")).toEqual({ docNo: "QT1", creditDays: 5 });
    expect(withCreditDays(OLD, "007")).toEqual({ docNo: "QT1", creditDays: 7 });
  });

  it("an emptied box REMOVES the key — it is never undefined, null or NaN", () => {
    const next = withCreditDays({ ...OLD, creditDays: 30 }, "");
    expect(next).toEqual({ docNo: "QT1" });
    expect("creditDays" in next).toBe(false);
    expect(Object.keys(next)).toEqual(["docNo"]);
    expect(JSON.stringify(next)).toBe('{"docNo":"QT1"}');
  });

  it("text with no digit in it is an emptied box", () => {
    const next = withCreditDays({ ...OLD, creditDays: 30 }, "abc");
    expect("creditDays" in next).toBe(false);
  });

  it("nothing to change gives back the SAME object (no re-render, never 'unsaved')", () => {
    // A document that has no key and is told "empty": still the same object, and still no key.
    expect(withCreditDays(OLD, "")).toBe(OLD);
    expect(withCreditDays(OLD, "abc")).toBe(OLD);
    // The value it already has.
    const thirty: Doc = { ...OLD, creditDays: 30 };
    expect(withCreditDays(thirty, "30")).toBe(thirty);
    expect(withCreditDays(thirty, "30x")).toBe(thirty);
    const zero: Doc = { ...OLD, creditDays: 0 };
    expect(withCreditDays(zero, "0")).toBe(zero);
  });

  it("never changes the document it was given, and keeps every other key", () => {
    const doc: Doc & { note: string } = { docNo: "QT1", note: "x", creditDays: 30 };
    const copy = JSON.stringify(doc);
    const next = withCreditDays(doc, "45");
    expect(JSON.stringify(doc)).toBe(copy);
    expect(next).not.toBe(doc);
    expect(next).toEqual({ docNo: "QT1", note: "x", creditDays: 45 });
    const cleared = withCreditDays(doc, "");
    expect(JSON.stringify(doc)).toBe(copy);
    expect(cleared).toEqual({ docNo: "QT1", note: "x" });
  });
});
