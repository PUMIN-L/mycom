/**
 * `withKhun` (app/lib/personName.ts) — the owner's request, 2026-12-16: "ผู้ติดต่อ ชื่อบริษัทลูกค้า หรือ บริษัทซัพพลายเออร์
 * ให้ใส่คำว่า "คุณ" นำหน้าชื่อตลอด". A contact person's name printed on a paper always carries คุณ — written with no space
 * ("คุณพาคุเยน ชังกุ") — unless it already starts with a title, and a blank name stays blank. Display only: the helper
 * returns a new string and nothing stored changes.
 */
import { describe, it, expect } from "vitest";
import { withKhun, PERSON_TITLES, ENGLISH_PERSON_TITLES } from "@/app/lib/personName";

describe("withKhun — a name with no title gets คุณ, no space", () => {
  it("a plain Thai name", () => {
    expect(withKhun("พาคุเยน ชังกุ")).toBe("คุณพาคุเยน ชังกุ");
    expect(withKhun("สมชาย")).toBe("คุณสมชาย");
  });

  it("an English name", () => {
    expect(withKhun("John Smith")).toBe("คุณJohn Smith");
  });

  it("surrounding spaces (and a non-breaking space) are trimmed away", () => {
    expect(withKhun("  พาคุเยน ชังกุ  ")).toBe("คุณพาคุเยน ชังกุ");
    expect(withKhun("\u00a0สมชาย\u00a0")).toBe("คุณสมชาย");
    expect(withKhun("  คุณสมใจ  ")).toBe("คุณสมใจ");
  });

  it("the spaces inside the name are left as typed", () => {
    expect(withKhun("สมชาย   ใจดี")).toBe("คุณสมชาย   ใจดี");
  });
});

describe("withKhun — blank stays blank, never a bare คุณ", () => {
  it.each([
    ["an empty string", ""],
    ["spaces only", "   "],
    ["a tab and a line break", "\t\n"],
    ["a non-breaking space", "\u00a0"],
    ["null", null],
    ["undefined", undefined],
  ])("%s gives an empty string", (_label, value) => {
    expect(withKhun(value)).toBe("");
  });
});

describe("withKhun — a name that already starts with a title is printed as it is", () => {
  it.each([
    "คุณสมชาย",
    "นายสมชาย",
    "นางสมหญิง",
    "นางสาวสมศรี",
    "น.ส. สมศรี",
    "น.ส.สมศรี",
    "ดร.สมศักดิ์",
    "ดร. สมศักดิ์ ใจดี",
    "Mr. John",
    "Mr John",
    "MRS Smith",
    "Mrs. Smith",
    "Ms.Lee",
    "ms lee",
    "Miss Anne",
    "Dr. Who",
    "Dr Who",
  ])("%s", (name) => {
    expect(withKhun(name)).toBe(name);
  });

  it("นายสมชาย is never turned into คุณนายสมชาย (that means something else in Thai)", () => {
    expect(withKhun("นายสมชาย")).not.toContain("คุณ");
  });

  it("the title is looked for in the TRIMMED name, which is what comes back", () => {
    expect(withKhun("  นายสมชาย  ")).toBe("นายสมชาย");
    expect(withKhun("  Mr. John ")).toBe("Mr. John");
    expect(withKhun("\u00a0คุณสมใจ")).toBe("คุณสมใจ");
  });

  it("a title alone (nothing after it) is left as it is", () => {
    expect(withKhun("คุณ")).toBe("คุณ");
    expect(withKhun("Mr")).toBe("Mr");
    expect(withKhun("Dr.")).toBe("Dr.");
    expect(withKhun("นาย")).toBe("นาย");
  });

  it("the English titles are matched whatever the case", () => {
    for (const t of ["mr", "MR", "mRs", "MS", "miss", "MISS", "dr", "DR"]) {
      expect(withKhun(`${t} Someone`)).toBe(`${t} Someone`);
      expect(withKhun(`${t}. Someone`)).toBe(`${t}. Someone`);
    }
  });

  it("the exported lists hold every title the owner named, and each one is left as it is", () => {
    expect([...PERSON_TITLES].sort()).toEqual(["คุณ", "นางสาว", "น.ส.", "นาง", "นาย", "ดร."].sort());
    expect([...ENGLISH_PERSON_TITLES].map((t) => t.toLowerCase()).sort()).toEqual(["dr", "miss", "mr", "mrs", "ms"]);
    for (const t of PERSON_TITLES) expect(withKhun(`${t}ตัวอย่าง`)).toBe(`${t}ตัวอย่าง`);
    for (const t of ENGLISH_PERSON_TITLES) {
      expect(withKhun(`${t} Example`)).toBe(`${t} Example`);
      expect(withKhun(`${t}.Example`)).toBe(`${t}.Example`);
      expect(withKhun(t)).toBe(t);
    }
  });

  it("นางสาว is tried before นาง (the longer title first)", () => {
    expect(PERSON_TITLES.indexOf("นางสาว")).toBeLessThan(PERSON_TITLES.indexOf("นาง"));
  });
});

describe("withKhun — an English title needs a word boundary, so lookalikes still get คุณ", () => {
  it.each([
    ["Drew", "คุณDrew"],
    ["Mrsomething", "คุณMrsomething"],
    ["Missy", "คุณMissy"],
    ["Msgr Smith", "คุณMsgr Smith"],
    ["Mister Smith", "คุณMister Smith"],
    ["Doctor Who", "คุณDoctor Who"],
  ])("%s → %s", (name, expected) => {
    expect(withKhun(name)).toBe(expected);
  });
});
