/** The line "+ เพิ่มบันทึกวันนี้" prepares at the end of a customer's call log. */
import { describe, it, expect } from "vitest";
import { draftTodayCallLine } from "@/app/lib/callLogLine";

// 12:00 in Bangkok on 5 Sep 2026.
const NOON = new Date("2026-09-05T05:00:00Z");

describe("draftTodayCallLine", () => {
  it("is just the line on an empty note, with no newline before it", () => {
    expect(draftTodayCallLine("", NOON)).toBe("• โทร (5/9/26) ");
  });

  it("starts a new line after the note", () => {
    expect(draftTodayCallLine("เดิม", NOON)).toBe("เดิม\n• โทร (5/9/26) ");
  });

  it.each(["เดิม\n", "เดิม\n\n", "เดิม\r\n"])("adds no second newline after %j", (note) => {
    expect(draftTodayCallLine(note, NOON)).toBe(`${note}• โทร (5/9/26) `);
  });

  it("does not trim or alter the note", () => {
    const note = "  .• โทร (1/9/26) โทรติดคุณเอ   ";
    expect(draftTodayCallLine(note, NOON)).toBe(`${note}\n• โทร (5/9/26) `);
  });

  it.each([
    ["2026-12-31T16:59:59Z", "31/12/26"],
    ["2026-12-31T17:00:00Z", "1/1/27"],
    ["2026-09-04T18:00:00Z", "5/9/26"],
    ["2004-03-02T05:00:00Z", "2/3/04"],
  ])("writes Bangkok's day for %s: %s", (instant, day) => {
    expect(draftTodayCallLine("", new Date(instant))).toBe(`• โทร (${day}) `);
  });
});
