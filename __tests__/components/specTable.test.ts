/**
 * specTable — the pure rules of the "ตารางสเปก" block (editor step 4.1): what a paste from Excel or a web
 * page becomes, where pasted rows go, the row operations of ▲ ▼ ✕ and Enter, and what a visitor sees.
 *
 * Every function returns a NEW array and never changes the one it was given (a state updater must not
 * mutate its `prev`).
 */
import { describe, it, expect } from "vitest";

import {
  SPEC_LABEL_LIMIT,
  SPEC_VALUE_LIMIT,
  SPEC_ROWS_LIMIT,
  emptySpecRow,
  emptySpecHeading,
  parseSpecPaste,
  pasteSpecRows,
  moveSpecRow,
  removeSpecRow,
  insertSpecRowAfter,
  updateSpecRow,
  shownSpecRows,
  specRowsWithContent,
} from "@/app/components/contentBlocks/specTable";
import type { SpecRow } from "@/app/lib/types";

const row = (label: string, value = ""): SpecRow => ({ label, value });
const heading = (label: string): SpecRow => ({ label, value: "", heading: true });

/** Deep-freeze, so a function that mutates what it was given throws. */
function frozen<T>(rows: T[]): T[] {
  for (const r of rows) Object.freeze(r);
  return Object.freeze(rows) as T[];
}

describe("the limits", () => {
  it("are the numbers the server cuts at", () => {
    expect(SPEC_LABEL_LIMIT).toBe(200);
    expect(SPEC_VALUE_LIMIT).toBe(500);
    expect(SPEC_ROWS_LIMIT).toBe(200);
  });
});

describe("emptySpecRow / emptySpecHeading", () => {
  it("a normal row is two empty texts and nothing else", () => {
    expect(emptySpecRow()).toEqual({ label: "", value: "" });
    expect(Object.keys(emptySpecRow())).toEqual(["label", "value"]);
  });

  it("a heading is a row with heading: true", () => {
    expect(emptySpecHeading()).toEqual({ label: "", value: "", heading: true });
  });

  it("every call is a new object (two rows never share one)", () => {
    expect(emptySpecRow()).not.toBe(emptySpecRow());
    expect(emptySpecHeading()).not.toBe(emptySpecHeading());
  });
});

describe("parseSpecPaste — what a paste becomes", () => {
  it("is null for an ordinary one-cell paste: no line break and no tab", () => {
    expect(parseSpecPaste("")).toBeNull();
    expect(parseSpecPaste("220 g")).toBeNull();
    expect(parseSpecPaste("พิกัดน้ำหนัก")).toBeNull();
    // even with a colon: it is one cell, the input takes it as typed
    expect(parseSpecPaste("พิกัดน้ำหนัก: 220 g")).toBeNull();
  });

  it("is null for ONE cell copied from Excel, which carries a line break at its end", () => {
    expect(parseSpecPaste("220 g\r\n")).toBeNull();
    expect(parseSpecPaste("220 g\n")).toBeNull();
    expect(parseSpecPaste("พิกัด: 220 g\n")).toBeNull();
  });

  it("is null when there is nothing but blank lines", () => {
    expect(parseSpecPaste("\n")).toBeNull();
    expect(parseSpecPaste("\r\n\r\n")).toBeNull();
    expect(parseSpecPaste("  \n \n")).toBeNull();
  });

  it("a tab-separated table (Excel): the first cell is the label, the second the value", () => {
    expect(parseSpecPaste("พิกัดน้ำหนัก\t220 g\nความละเอียด\t0.001 g")).toEqual([
      row("พิกัดน้ำหนัก", "220 g"),
      row("ความละเอียด", "0.001 g"),
    ]);
  });

  it("a single line WITH a tab is a row, not a one-cell paste", () => {
    expect(parseSpecPaste("พิกัด\t220 g")).toEqual([row("พิกัด", "220 g")]);
  });

  it("the cells are trimmed", () => {
    expect(parseSpecPaste("  พิกัด  \t   220 g  \n")).toEqual([row("พิกัด", "220 g")]);
  });

  it("more than two cells: the rest are joined with a space, empty ones left out", () => {
    expect(parseSpecPaste("ขนาด\t300\t\t400\t 500 \nx\ty")).toEqual([row("ขนาด", "300 400 500"), row("x", "y")]);
  });

  it("an empty value cell: a label with no value", () => {
    expect(parseSpecPaste("ข้อมูลทั่วไป\t\nรุ่น\tPR224")).toEqual([row("ข้อมูลทั่วไป", ""), row("รุ่น", "PR224")]);
  });

  it("an empty first cell: a value with no label", () => {
    expect(parseSpecPaste("\t220 g\nรุ่น\tPR224")).toEqual([row("", "220 g"), row("รุ่น", "PR224")]);
  });

  it("a colon line: before the FIRST colon is the label, after it the value, both trimmed", () => {
    expect(parseSpecPaste("พิกัดน้ำหนัก: 220 g\nเวลา: 10:30 น.\nหมายเหตุ :  ")).toEqual([
      row("พิกัดน้ำหนัก", "220 g"),
      row("เวลา", "10:30 น."),
      row("หมายเหตุ", ""),
    ]);
  });

  it("a tab wins over a colon on the same line", () => {
    expect(parseSpecPaste("เวลา: เปิด\t10:30\nรุ่น\tPR224")).toEqual([row("เวลา: เปิด", "10:30"), row("รุ่น", "PR224")]);
  });

  it("a plain line: the whole line is the label, with no value", () => {
    expect(parseSpecPaste("ข้อมูลทั่วไป\nรุ่น PR224")).toEqual([row("ข้อมูลทั่วไป", ""), row("รุ่น PR224", "")]);
  });

  it("a mixture of the three kinds of line", () => {
    expect(parseSpecPaste("หัวข้อ\nก\tข\nค: ง")).toEqual([row("หัวข้อ", ""), row("ก", "ข"), row("ค", "ง")]);
  });

  it("every kind of line break splits: \\r\\n, \\n and \\r", () => {
    expect(parseSpecPaste("a\tb\r\nc\td\ne\tf\rg\th")).toEqual([row("a", "b"), row("c", "d"), row("e", "f"), row("g", "h")]);
  });

  it("blank lines (and lines of spaces or tabs) are dropped", () => {
    expect(parseSpecPaste("\n\na\tb\n   \n\t\t\nc\td\n\n")).toEqual([row("a", "b"), row("c", "d")]);
  });

  it("never makes a heading: a pasted row is a normal row", () => {
    const rows = parseSpecPaste("หัวข้อ\nก\tข\nค: ง") ?? [];
    for (const r of rows) expect(r).not.toHaveProperty("heading");
  });

  it("cuts a label to 200 characters and a value to 500", () => {
    const rows = parseSpecPaste(`${"ก".repeat(300)}\t${"ข".repeat(700)}\nx: ${"ค".repeat(900)}`) ?? [];
    expect(rows[0].label).toBe("ก".repeat(200));
    expect(rows[0].value).toBe("ข".repeat(500));
    expect(rows[1].value).toBe("ค".repeat(500));
  });

  it("makes at most 200 rows", () => {
    const text = Array.from({ length: 250 }, (_, i) => `ข้อ ${i}\tค่า ${i}`).join("\n");
    const rows = parseSpecPaste(text) ?? [];
    expect(rows).toHaveLength(SPEC_ROWS_LIMIT);
    expect(rows[199]).toEqual(row("ข้อ 199", "ค่า 199"));
  });

  it("keeps characters that look like markup as characters", () => {
    expect(parseSpecPaste("A&D\t<5 g> & <b>x</b>\nb\tc")).toEqual([row("A&D", "<5 g> & <b>x</b>"), row("b", "c")]);
  });
});

describe("pasteSpecRows — where pasted rows go", () => {
  const pasted = [row("ก", "1"), row("ข", "2")];

  it("an EMPTY row is replaced by the pasted rows", () => {
    const rows = frozen([row("a", "1"), emptySpecRow(), row("c", "3")]);
    expect(pasteSpecRows(rows, 1, pasted)).toEqual([row("a", "1"), row("ก", "1"), row("ข", "2"), row("c", "3")]);
  });

  it("a row of spaces counts as empty", () => {
    const rows = frozen([row("  ", " ")]);
    expect(pasteSpecRows(rows, 0, pasted)).toEqual(pasted);
  });

  it("an empty heading counts as empty; a heading with text does not", () => {
    expect(pasteSpecRows(frozen([emptySpecHeading()]), 0, pasted)).toEqual(pasted);
    expect(pasteSpecRows(frozen([heading("ข้อมูลทั่วไป")]), 0, pasted)).toEqual([heading("ข้อมูลทั่วไป"), ...pasted]);
  });

  it("a row with something in it keeps it: the pasted rows go right AFTER it", () => {
    const rows = frozen([row("a", "1"), row("b", "2"), row("c", "3")]);
    expect(pasteSpecRows(rows, 1, pasted)).toEqual([row("a", "1"), row("b", "2"), row("ก", "1"), row("ข", "2"), row("c", "3")]);
  });

  it("a row with a label only, or a value only, is not empty", () => {
    expect(pasteSpecRows(frozen([row("a")]), 0, pasted)).toEqual([row("a"), ...pasted]);
    expect(pasteSpecRows(frozen([row("", "v")]), 0, pasted)).toEqual([row("", "v"), ...pasted]);
  });

  it("at the last row, after it is the end", () => {
    const rows = frozen([row("a", "1")]);
    expect(pasteSpecRows(rows, 0, pasted)).toEqual([row("a", "1"), ...pasted]);
  });

  it("an index that is not a row appends", () => {
    const rows = frozen([row("a", "1")]);
    expect(pasteSpecRows(rows, 5, pasted)).toEqual([row("a", "1"), ...pasted]);
    expect(pasteSpecRows(rows, -1, pasted)).toEqual([row("a", "1"), ...pasted]);
  });

  it("makes a NEW array of NEW rows, and does not change what it was given", () => {
    const rows = frozen([emptySpecRow()]);
    const source = frozen([row("ก", "1")]);
    const out = pasteSpecRows(rows, 0, source);
    expect(out).not.toBe(rows);
    expect(out[0]).not.toBe(source[0]);
    expect(rows).toEqual([emptySpecRow()]);
  });

  it("the total never passes 200: pasted rows that do not fit are left out, the rows already there are kept", () => {
    const rows = frozen(Array.from({ length: 198 }, (_, i) => row(`r${i}`, "v")));
    const many = Array.from({ length: 10 }, (_, i) => row(`p${i}`, "x"));
    const out = pasteSpecRows(rows, 0, many);
    expect(out).toHaveLength(SPEC_ROWS_LIMIT);
    expect(out.slice(0, 1)).toEqual([row("r0", "v")]);
    expect(out.slice(1, 3)).toEqual([row("p0", "x"), row("p1", "x")]);
    expect(out[199]).toEqual(row("r197", "v"));
  });

  it("replacing an empty row at the limit still has room for one", () => {
    const rows = frozen([...Array.from({ length: 199 }, (_, i) => row(`r${i}`, "v")), emptySpecRow()]);
    const out = pasteSpecRows(rows, 199, [row("p0"), row("p1")]);
    expect(out).toHaveLength(SPEC_ROWS_LIMIT);
    expect(out[199]).toEqual(row("p0"));
  });

  it("a full table takes nothing more", () => {
    const rows = frozen(Array.from({ length: SPEC_ROWS_LIMIT }, (_, i) => row(`r${i}`, "v")));
    expect(pasteSpecRows(rows, 3, pasted)).toEqual(rows);
  });
});

describe("moveSpecRow", () => {
  const rows = frozen([row("a"), row("b"), row("c")]);

  it("down by one swaps with the next", () => {
    expect(moveSpecRow(rows, 0, 1)).toEqual([row("b"), row("a"), row("c")]);
    expect(moveSpecRow(rows, 1, 1)).toEqual([row("a"), row("c"), row("b")]);
  });

  it("up by one swaps with the one before", () => {
    expect(moveSpecRow(rows, 2, -1)).toEqual([row("a"), row("c"), row("b")]);
    expect(moveSpecRow(rows, 1, -1)).toEqual([row("b"), row("a"), row("c")]);
  });

  it("past the first or the last row changes nothing", () => {
    expect(moveSpecRow(rows, 0, -1)).toEqual(rows);
    expect(moveSpecRow(rows, 2, 1)).toEqual(rows);
  });

  it("a row that is not there changes nothing", () => {
    expect(moveSpecRow(rows, 7, -1)).toEqual(rows);
    expect(moveSpecRow(rows, -1, 1)).toEqual(rows);
  });

  it("is a NEW array every time, even when nothing moved, and the rows are not changed", () => {
    expect(moveSpecRow(rows, 0, -1)).not.toBe(rows);
    expect(moveSpecRow(rows, 0, 1)).not.toBe(rows);
    expect(rows).toEqual([row("a"), row("b"), row("c")]);
  });

  it("keeps a heading a heading", () => {
    expect(moveSpecRow(frozen([heading("G"), row("a")]), 0, 1)).toEqual([row("a"), heading("G")]);
  });
});

describe("removeSpecRow", () => {
  it("takes that row out", () => {
    const rows = frozen([row("a"), row("b"), row("c")]);
    expect(removeSpecRow(rows, 1)).toEqual([row("a"), row("c")]);
    expect(removeSpecRow(rows, 0)).toEqual([row("b"), row("c")]);
    expect(removeSpecRow(rows, 2)).toEqual([row("a"), row("b")]);
  });

  it("removing the ONLY row leaves one empty row — never zero rows", () => {
    expect(removeSpecRow(frozen([row("a", "1")]), 0)).toEqual([emptySpecRow()]);
    expect(removeSpecRow(frozen([heading("G")]), 0)).toEqual([emptySpecRow()]);
  });

  it("an empty list is one empty row too", () => {
    expect(removeSpecRow([], 0)).toEqual([emptySpecRow()]);
  });

  it("a row that is not there changes nothing", () => {
    const rows = frozen([row("a"), row("b")]);
    expect(removeSpecRow(rows, 5)).toEqual(rows);
    expect(removeSpecRow(rows, -1)).toEqual(rows);
    expect(removeSpecRow(rows, 5)).not.toBe(rows);
  });
});

describe("insertSpecRowAfter", () => {
  const rows = frozen([row("a"), row("b")]);

  it("puts the row right after that index", () => {
    expect(insertSpecRowAfter(rows, 0, row("x"))).toEqual([row("a"), row("x"), row("b")]);
    expect(insertSpecRowAfter(rows, 1, row("x"))).toEqual([row("a"), row("b"), row("x")]);
  });

  it("an index past the end appends; before the start puts it first", () => {
    expect(insertSpecRowAfter(rows, 9, row("x"))).toEqual([row("a"), row("b"), row("x")]);
    expect(insertSpecRowAfter(rows, -1, row("x"))).toEqual([row("x"), row("a"), row("b")]);
  });

  it("is a new array and leaves the old one alone", () => {
    const out = insertSpecRowAfter(rows, 0, emptySpecHeading());
    expect(out).not.toBe(rows);
    expect(rows).toEqual([row("a"), row("b")]);
    expect(out[1]).toEqual({ label: "", value: "", heading: true });
  });
});

describe("updateSpecRow", () => {
  const rows = frozen([row("a", "1"), row("b", "2")]);

  it("changes only the fields in the patch, only in that row", () => {
    expect(updateSpecRow(rows, 1, { value: "22" })).toEqual([row("a", "1"), row("b", "22")]);
    expect(updateSpecRow(rows, 0, { label: "A" })).toEqual([row("A", "1"), row("b", "2")]);
  });

  it("can turn on heading", () => {
    expect(updateSpecRow(rows, 0, { heading: true })).toEqual([{ label: "a", value: "1", heading: true }, row("b", "2")]);
  });

  it("is a new array of which only the changed row is new, and nothing is mutated", () => {
    const out = updateSpecRow(rows, 1, { label: "B" });
    expect(out).not.toBe(rows);
    expect(out[0]).toBe(rows[0]);
    expect(out[1]).not.toBe(rows[1]);
    expect(rows[1]).toEqual(row("b", "2"));
  });

  it("a row that is not there changes nothing", () => {
    expect(updateSpecRow(rows, 4, { label: "x" })).toEqual(rows);
    expect(updateSpecRow(rows, -1, { label: "x" })).toEqual(rows);
    expect(updateSpecRow(rows, 4, { label: "x" })).not.toBe(rows);
  });
});

describe("shownSpecRows — what a visitor sees", () => {
  it("is nothing for no rows", () => {
    expect(shownSpecRows(undefined)).toEqual([]);
    expect(shownSpecRows([])).toEqual([]);
  });

  it("keeps the rows that have a label, a value, or both, in order", () => {
    const rows = [row("a", "1"), row("b"), row("", "v")];
    expect(shownSpecRows(rows)).toEqual(rows);
  });

  it("drops a row whose label and value are both blank (spaces too)", () => {
    expect(shownSpecRows([row("a", "1"), emptySpecRow(), row("  ", "\t"), row("b", "2")])).toEqual([row("a", "1"), row("b", "2")]);
  });

  it("keeps a heading that has text, drops a heading with a blank label", () => {
    expect(shownSpecRows([heading("ข้อมูลทั่วไป"), emptySpecHeading(), heading("   "), row("a", "1")])).toEqual([
      heading("ข้อมูลทั่วไป"),
      row("a", "1"),
    ]);
  });

  it("a heading's value does not save it", () => {
    expect(shownSpecRows([{ label: "", value: "x", heading: true }])).toEqual([]);
  });

  it("never throws on rows that are not rows (data from outside)", () => {
    const junk = [null, 5, "x", ["a"], { label: 3, value: null }, { label: "ok" }, row("b", "2")] as unknown as SpecRow[];
    expect(shownSpecRows(junk)).toEqual([row("ok", ""), row("b", "2")]);
    expect(shownSpecRows("nope" as unknown as SpecRow[])).toEqual([]);
  });

  it("does not change what it was given", () => {
    const rows = frozen([row("a", "1"), emptySpecRow()]);
    expect(shownSpecRows(rows)).toEqual([row("a", "1")]);
    expect(rows).toHaveLength(2);
  });
});

describe("specRowsWithContent", () => {
  it("counts the rows a visitor would see", () => {
    expect(specRowsWithContent(undefined)).toBe(0);
    expect(specRowsWithContent([])).toBe(0);
    expect(specRowsWithContent([emptySpecRow(), emptySpecRow(), emptySpecRow()])).toBe(0);
    expect(specRowsWithContent([row("a", "1"), emptySpecRow(), row("b")])).toBe(2);
    expect(specRowsWithContent([heading("G"), row("a", "1"), emptySpecHeading()])).toBe(2);
  });
});
