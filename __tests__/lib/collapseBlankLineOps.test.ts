/**
 * collapseBlankLineOps — the cleaning of a PASTE, on the ops of the Delta Quill
 * made from what was pasted, before it is put into the text.
 *
 * Rules: a run of blank lines becomes the first of them; blank lines at the start
 * and at the end of what was pasted go; a trailing unformatted "\n" is dropped (as
 * Quill's own convert does), so the caret lands right after the last pasted text;
 * every other op comes out unchanged. A line is blank when it holds only spaces,
 * U+00A0 or zero-width characters (no picture), and its newline is not a list item,
 * a code line or a quote.
 */
import { describe, it, expect } from "vitest";

import { collapseBlankLineOps } from "@/app/lib/richTextDisplay";

type Op = Parameters<typeof collapseBlankLineOps>[0][number];

const NBSP = "\u00a0";
const ZWSP = "\u200b";

describe("a run of blank lines", () => {
  it("becomes the first of them", () => {
    expect(collapseBlankLineOps([{ insert: "One\n\n\n\nTwo" }])).toEqual([{ insert: "One\n\nTwo" }]);
  });

  it("works when the newlines are ops of their own, as Quill's convert writes them", () => {
    const ops: Op[] = [
      { insert: "วางหนึ่ง" },
      { insert: "\n" },
      { insert: "\n" },
      { insert: "\n" },
      { insert: "\n" },
      { insert: "วางสอง" },
      { insert: "\n" },
      { insert: "\n" },
    ];
    // …and the end: a blank line at the end goes, then the last "\n" (the caret lands after "วางสอง")
    expect(collapseBlankLineOps(ops)).toEqual([{ insert: "วางหนึ่ง\n\nวางสอง" }]);
  });

  it("is the example of the Chrome run: 'วางหนึ่ง\\n\\n\\n\\nวางสอง\\n\\n' becomes 'วางหนึ่ง\\n\\nวางสอง'", () => {
    expect(collapseBlankLineOps([{ insert: "วางหนึ่ง\n\n\n\nวางสอง\n\n" }])).toEqual([{ insert: "วางหนึ่ง\n\nวางสอง" }]);
  });

  it("each run on its own: two separate runs each become one", () => {
    expect(collapseBlankLineOps([{ insert: "A\n\n\nB\n\n\n\nC" }])).toEqual([{ insert: "A\n\nB\n\nC" }]);
  });

  it("a single blank line between two is left alone", () => {
    const ops: Op[] = [{ insert: "A\n\nB" }];
    expect(collapseBlankLineOps(ops)).toEqual([{ insert: "A\n\nB" }]);
  });

  it("holds when one insert has several newlines in it (a plain-text paste is ONE insert)", () => {
    expect(collapseBlankLineOps([{ insert: "One\n\n\n\nTwo\n\n\n" }])).toEqual([{ insert: "One\n\nTwo" }]);
  });

  it("keeps the text's own attributes, and merges what has the same ones", () => {
    const ops: Op[] = [
      { insert: "A", attributes: { bold: true } },
      { insert: "\n\n\n" },
      { insert: "B", attributes: { link: "https://example.com/a" } },
    ];
    expect(collapseBlankLineOps(ops)).toEqual([
      { insert: "A", attributes: { bold: true } },
      { insert: "\n\n" },
      { insert: "B", attributes: { link: "https://example.com/a" } },
    ]);
  });
});

describe("blank lines at the start and at the end of what was pasted", () => {
  it("go", () => {
    expect(collapseBlankLineOps([{ insert: "\n\n\nOne\nTwo" }])).toEqual([{ insert: "One\nTwo" }]);
    expect(collapseBlankLineOps([{ insert: "One\nTwo\n\n\n" }])).toEqual([{ insert: "One\nTwo" }]);
    expect(collapseBlankLineOps([{ insert: "\n\nOne\n\n\n\nTwo\n\n" }])).toEqual([{ insert: "One\n\nTwo" }]);
  });

  it("a paste that is only blank lines leaves nothing", () => {
    expect(collapseBlankLineOps([{ insert: "\n\n\n" }])).toEqual([]);
    expect(collapseBlankLineOps([{ insert: "\n" }])).toEqual([]);
    expect(collapseBlankLineOps([{ insert: " " + NBSP + "\n" + ZWSP + "\n" }])).toEqual([]);
  });
});

describe("what counts as a blank line", () => {
  it("spaces, U+00A0 and zero-width characters (the set the page's collapseBlankLines uses)", () => {
    const ops: Op[] = [{ insert: `A\n \n${NBSP}\n${ZWSP}\n\t\nB` }];
    expect(collapseBlankLineOps(ops)).toEqual([{ insert: "A\n \nB" }]);
  });

  it("is not for a line with text in it, however short", () => {
    const ops: Op[] = [{ insert: "A\n.\n.\nB" }];
    expect(collapseBlankLineOps(ops)).toBe(ops);
  });

  it("a picture is never blank: a line with only an embed stays, and so does one with spaces and an embed", () => {
    const ops: Op[] = [
      { insert: "A\n" },
      { insert: { image: "https://example.com/a.png" } },
      { insert: "\n" },
      { insert: { image: "https://example.com/b.png" } },
      { insert: "\n" },
      { insert: " " },
      { insert: { image: "https://example.com/c.png" } },
      { insert: "\nB" },
    ];
    expect(collapseBlankLineOps(ops)).toBe(ops);
  });

  it("a blank run between pictures still becomes one", () => {
    const ops: Op[] = [{ insert: { image: "a.png" } }, { insert: "\n\n\n\n" }, { insert: { image: "b.png" } }, { insert: "\n" }, { insert: "t" }];
    expect(collapseBlankLineOps(ops)).toEqual([{ insert: { image: "a.png" } }, { insert: "\n\n" }, { insert: { image: "b.png" } }, { insert: "\nt" }]);
  });

  it("an empty list item, code line or quote is never blank", () => {
    for (const attributes of [{ list: "bullet" }, { list: "ordered" }, { "code-block": "plain" }, { blockquote: true }]) {
      const ops: Op[] = [
        { insert: "A" },
        { insert: "\n", attributes },
        { insert: "\n", attributes },
        { insert: "\n", attributes },
        { insert: "B" },
        { insert: "\n", attributes },
      ];
      expect(collapseBlankLineOps(ops), JSON.stringify(attributes)).toBe(ops);
    }
  });

  it("a list's own empty items stay while plain blank lines around them are cleaned", () => {
    const ops: Op[] = [
      { insert: "A\n\n\n" },
      { insert: "item" },
      { insert: "\n", attributes: { list: "bullet" } },
      { insert: "\n", attributes: { list: "bullet" } },
      { insert: "B" },
    ];
    // (two newlines with the same attributes are one op, as Quill's own Delta writes them)
    expect(collapseBlankLineOps(ops)).toEqual([
      { insert: "A\n\nitem" },
      { insert: "\n\n", attributes: { list: "bullet" } },
      { insert: "B" },
    ]);
  });

  it("a header or an alignment alone does not stop a line from being blank", () => {
    for (const attributes of [{ header: 2 }, { align: "center" }, { header: 3, align: "right" }]) {
      const ops: Op[] = [{ insert: "A\n" }, { insert: "\n", attributes }, { insert: "\n", attributes }, { insert: "\n" }, { insert: "B" }];
      // the FIRST of the run is the one that stays, attributes and all
      expect(collapseBlankLineOps(ops), JSON.stringify(attributes)).toEqual([{ insert: "A\n" }, { insert: "\n", attributes }, { insert: "B" }]);
    }
  });

  it("a blank line with formatted spaces is still blank", () => {
    const ops: Op[] = [{ insert: "A\n" }, { insert: "  ", attributes: { bold: true } }, { insert: "\n\n" }, { insert: "B" }];
    expect(collapseBlankLineOps(ops)).toEqual([{ insert: "A\n" }, { insert: "  ", attributes: { bold: true } }, { insert: "\nB" }]);
  });
});

describe("the trailing newline", () => {
  it("an unformatted \\n at the end is dropped, so the caret lands right after the last text", () => {
    expect(collapseBlankLineOps([{ insert: "A\n" }])).toEqual([{ insert: "A" }]);
    expect(collapseBlankLineOps([{ insert: "A" }, { insert: "\n" }])).toEqual([{ insert: "A" }]);
    expect(collapseBlankLineOps([{ insert: "A\nB\n" }])).toEqual([{ insert: "A\nB" }]);
  });

  it("…only an unformatted one: the newline of a heading, a list item and so on stays (as in Quill's own convert)", () => {
    for (const attributes of [{ header: 2 }, { list: "bullet" }, { align: "center" }, { blockquote: true }]) {
      const ops: Op[] = [{ insert: "A" }, { insert: "\n", attributes }];
      expect(collapseBlankLineOps(ops), JSON.stringify(attributes)).toBe(ops);
    }
  });

  it("after blank lines at the end went, it is the last text's newline that is dropped", () => {
    expect(collapseBlankLineOps([{ insert: "A\nB\n\n\n" }])).toEqual([{ insert: "A\nB" }]);
    expect(collapseBlankLineOps([{ insert: "A" }, { insert: "\n", attributes: { header: 2 } }, { insert: "\n\n" }])).toEqual([
      { insert: "A" },
      { insert: "\n", attributes: { header: 2 } },
    ]);
  });
});

describe("a paste that ends in the middle of a line", () => {
  it("stays as it is: the last line has no newline, and is never blank", () => {
    const ops: Op[] = [{ insert: "One\nTwo" }];
    expect(collapseBlankLineOps(ops)).toBe(ops);
    const spaces: Op[] = [{ insert: "One\n\n   " }];
    expect(collapseBlankLineOps(spaces)).toBe(spaces);
  });

  it("while a run before it is still cleaned", () => {
    expect(collapseBlankLineOps([{ insert: "One\n\n\n\nTwo " }])).toEqual([{ insert: "One\n\nTwo " }]);
    expect(collapseBlankLineOps([{ insert: "\n\nOne\n\n\n   " }])).toEqual([{ insert: "One\n\n   " }]);
  });
});

describe("everything else", () => {
  it("nothing to clean gives the very same ops back", () => {
    for (const ops of [
      [] as Op[],
      [{ insert: "One" }],
      [{ insert: "One\nTwo" }],
      [{ insert: "One\n\nTwo" }],
      [{ insert: "Title" }, { insert: "\n", attributes: { header: 2 } }, { insert: "Text" }],
      [{ insert: "x", attributes: { bold: true, link: "https://example.com" } }],
      [{ insert: { image: "a.png" } }],
    ]) {
      expect(collapseBlankLineOps(ops)).toBe(ops);
    }
  });

  it("does not change the ops it was given", () => {
    const ops: Op[] = [{ insert: "A\n\n\n\nB\n\n", attributes: { bold: true } }];
    const copy = JSON.parse(JSON.stringify(ops));
    collapseBlankLineOps(ops);
    expect(ops).toEqual(copy);
  });

  it("leaves nothing to clean in its own answer", () => {
    for (const ops of [
      [{ insert: "A\n\n\n\nB\n\n\n" }],
      [{ insert: "\n\n\nA\n\n\n" }, { insert: "x", attributes: { bold: true } }, { insert: "\n\n\n\n" }, { insert: "y" }],
      [{ insert: "H" }, { insert: "\n", attributes: { header: 2 } }, { insert: "\n\n\n" }, { insert: "t\n" }],
    ] as Op[][]) {
      const once = collapseBlankLineOps(ops);
      expect(collapseBlankLineOps(once)).toEqual(once);
    }
  });
});
