// @vitest-environment node
/**
 * The days-left line on the warranty and calibration alert cards.
 *
 * The warranty card used to print "เหลือ -3 วัน" for a warranty that had
 * already ended (the server keeps sending expired ones), "เหลือ 0 วัน" on the
 * last day and "เหลือ  วัน" with no date; the calibration card said
 * "เลยมาแล้ว 0 วัน" on the due day and "เหลือ null วัน" with no date.
 */
import { describe, it, expect } from "vitest";
import { warrantyDaysText, calibrationDaysText } from "@/app/lib/alertCardText";

describe("warrantyDaysText", () => {
  it("no end date: says it is not set, never an empty or NaN count", () => {
    expect(warrantyDaysText(null)).toBe("ไม่ระบุวันหมด");
  });

  it("days left: เหลือ N วัน", () => {
    expect(warrantyDaysText(1)).toBe("เหลือ 1 วัน");
    expect(warrantyDaysText(2)).toBe("เหลือ 2 วัน");
    expect(warrantyDaysText(90)).toBe("เหลือ 90 วัน");
  });

  it("the last day: หมดวันนี้, not 'เหลือ 0 วัน'", () => {
    expect(warrantyDaysText(0)).toBe("หมดวันนี้");
  });

  it("already ended: หมดมาแล้ว N วัน with a positive N, never 'เหลือ -3 วัน'", () => {
    expect(warrantyDaysText(-1)).toBe("หมดมาแล้ว 1 วัน");
    expect(warrantyDaysText(-3)).toBe("หมดมาแล้ว 3 วัน");
    expect(warrantyDaysText(-120)).toBe("หมดมาแล้ว 120 วัน");
    expect(warrantyDaysText(-3)).not.toContain("-");
  });
});

describe("calibrationDaysText", () => {
  it("no due date: says it is not set, never 'เหลือ null วัน'", () => {
    expect(calibrationDaysText(null)).toBe("ไม่ระบุวันครบกำหนด");
  });

  it("days left: เหลือ N วัน", () => {
    expect(calibrationDaysText(1)).toBe("เหลือ 1 วัน");
    expect(calibrationDaysText(20)).toBe("เหลือ 20 วัน");
    expect(calibrationDaysText(60)).toBe("เหลือ 60 วัน");
  });

  it("the due day: ครบกำหนดวันนี้, not 'เลยมาแล้ว 0 วัน'", () => {
    expect(calibrationDaysText(0)).toBe("ครบกำหนดวันนี้");
  });

  it("past due: เลยมาแล้ว N วัน with a positive N", () => {
    expect(calibrationDaysText(-1)).toBe("เลยมาแล้ว 1 วัน");
    expect(calibrationDaysText(-5)).toBe("เลยมาแล้ว 5 วัน");
    expect(calibrationDaysText(-400)).toBe("เลยมาแล้ว 400 วัน");
    expect(calibrationDaysText(-5)).not.toContain("-");
  });
});
