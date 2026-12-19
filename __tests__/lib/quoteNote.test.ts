/**
 * `quoteNoteText` (app/quotation/quoteNote.ts) — the text of the paper's หมายเหตุ block: the conditions that have text, one bullet each,
 * then — after an EMPTY line — the note. It is the ONE place that decides what the block holds, so "is the block empty" (the paper draws
 * a hint instead, the summary bar warns) can never mean two things: `quotePaperParts` and `quoteProblems` both read it. Pure.
 */
import { describe, it, expect } from "vitest";
import { quoteNoteText } from "@/app/quotation/quoteNote";

const conds = [
  { id: "1", label: "เงื่อนไขชำระเงิน", value: "ชำระเงิน 100% ก่อนส่งมอบสินค้า" },
  { id: "2", label: "การรับประกัน", value: "รับประกันสินค้า 1 ปี" },
];

describe("quoteNoteText — filled", () => {
  it("the conditions only: one bullet each, joined by line breaks", () => {
    expect(quoteNoteText({ conditions: conds, note: "" })).toBe("• เงื่อนไขชำระเงิน: ชำระเงิน 100% ก่อนส่งมอบสินค้า\n• การรับประกัน: รับประกันสินค้า 1 ปี");
  });

  it("a condition with only a label, or only a value, has no ': '; one with neither is left out", () => {
    expect(
      quoteNoteText({
        conditions: [
          { id: "1", label: "เฉพาะหัวข้อ", value: "" },
          { id: "2", label: "", value: "เฉพาะข้อความ" },
          { id: "3", label: "  ", value: "  " },
          { id: "4", label: "ครบ", value: "ทั้งคู่" },
        ],
        note: "",
      }),
    ).toBe("• เฉพาะหัวข้อ\n• เฉพาะข้อความ\n• ครบ: ทั้งคู่");
  });

  it("a label and a value are trimmed inside their bullet", () => {
    expect(quoteNoteText({ conditions: [{ id: "1", label: "  ชำระ  ", value: "\tทันที\n" }], note: "" })).toBe("• ชำระ: ทันที");
  });

  it("the note only — handed back as it was typed (not trimmed), its own line breaks kept", () => {
    expect(quoteNoteText({ conditions: [], note: "ราคานี้ไม่รวมค่าขนส่ง\nขอบคุณครับ" })).toBe("ราคานี้ไม่รวมค่าขนส่ง\nขอบคุณครับ");
    expect(quoteNoteText({ note: "  x  " })).toBe("  x  ");
  });

  it("both: the conditions, an EMPTY line, then the note", () => {
    expect(quoteNoteText({ conditions: conds, note: "ขอบคุณครับ" })).toBe(
      "• เงื่อนไขชำระเงิน: ชำระเงิน 100% ก่อนส่งมอบสินค้า\n• การรับประกัน: รับประกันสินค้า 1 ปี\n\nขอบคุณครับ",
    );
  });

  it("ONE condition with text is enough for the block to be filled — a note is not needed", () => {
    expect(quoteNoteText({ conditions: [{ id: "1", label: "ชำระ", value: "ทันที" }], note: "" })).not.toBe("");
    expect(quoteNoteText({ conditions: [{ id: "1", label: "", value: "ส่งภายใน 7 วัน" }], note: "   " })).toBe("• ส่งภายใน 7 วัน");
  });
});

describe("quoteNoteText — empty (the text is exactly an empty string)", () => {
  it("no condition and no note", () => {
    expect(quoteNoteText({ conditions: [], note: "" })).toBe("");
  });

  it("a note of spaces only — blanks, tabs and line breaks — is blank", () => {
    expect(quoteNoteText({ conditions: [], note: "   " })).toBe("");
    expect(quoteNoteText({ conditions: [], note: " \t\r\n " })).toBe("");
  });

  it("blank condition cards (nothing in either box, or only spaces) do not fill the block", () => {
    expect(quoteNoteText({ conditions: [{ id: "1", label: "", value: "" }], note: "" })).toBe("");
    expect(quoteNoteText({ conditions: [{ id: "1", label: "  ", value: "\n" }, { id: "2", label: "\t", value: " " }], note: "  " })).toBe("");
  });
});

describe("quoteNoteText — an old or odd saved quotation does not break it", () => {
  it("no conditions list at all, or one that is not a list", () => {
    expect(quoteNoteText({ note: "x" })).toBe("x");
    expect(quoteNoteText({})).toBe("");
    for (const conditions of [undefined, null, "ชำระทันที", 7, { 0: { label: "ก", value: "ข" }, length: 1 }, true]) {
      expect(quoteNoteText({ conditions, note: "" }), String(conditions)).toBe("");
      expect(quoteNoteText({ conditions, note: "ก" }), String(conditions)).toBe("ก");
    }
  });

  it("an entry that is null, a string, a number or an array is skipped; the good ones stay", () => {
    expect(quoteNoteText({ conditions: [null, undefined, "ชำระทันที", 3, ["ก"], { id: "1", label: "ดี", value: "ใช่" }], note: "" })).toBe("• ดี: ใช่");
  });

  it("a label or value that is not a string reads as empty", () => {
    expect(quoteNoteText({ conditions: [{ id: "1", label: 5, value: "ข้อความ" }, { id: "2", label: null, value: undefined }, { id: "3" }], note: "" })).toBe("• ข้อความ");
  });

  it("a note that is not a string is ignored", () => {
    for (const note of [undefined, null, 0, 12, true, ["ก"], { a: 1 }]) {
      expect(quoteNoteText({ conditions: [], note }), String(note)).toBe("");
      expect(quoteNoteText({ conditions: conds, note }), String(note)).toBe("• เงื่อนไขชำระเงิน: ชำระเงิน 100% ก่อนส่งมอบสินค้า\n• การรับประกัน: รับประกันสินค้า 1 ปี");
    }
  });

  it("leaves what it was given exactly as it was", () => {
    const q = { conditions: conds.map((c) => ({ ...c })), note: "  โน้ต  " };
    const before = JSON.stringify(q);
    quoteNoteText(q);
    expect(JSON.stringify(q)).toBe(before);
  });
});
