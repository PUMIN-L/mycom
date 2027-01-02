/**
 * `readLines` — the lines of a table cell's text as the browser wrapped them — and what `measureBillingPaper` does with
 * it (app/accounting/billing-notes/readLines.ts, measureBillingPaper.ts). They are for a row taller than a whole sheet:
 * the paginator (billingPages.ts) splits such a row at a line, and the sheets draw the lines of each piece.
 *
 * jsdom has no layout. `Range.prototype.getClientRects` does not even exist there, and `getBoundingClientRect` answers
 * zeros, so both are STOOD IN FOR: `layOut` simulates a column `cols` characters wide whose lines are `pitch` px apart
 * (a character past the edge wraps to the next line, a combining mark or a space at the wrap has no width) and the
 * stub answers from that table. The real function runs on it, not a copy. What the real browser does with real fonts is
 * checked in Chrome, not here.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readLines } from "@/app/accounting/billing-notes/readLines";
import { measureBillingPaper } from "@/app/accounting/billing-notes/measureBillingPaper";

const PITCH = 17.475;

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

const rect = (top: number, width: number): Rect => ({ top, left: 0, width, height: PITCH, right: width, bottom: top + PITCH });

const undo: (() => void)[] = [];
afterEach(() => {
  while (undo.length) undo.pop()!();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

/** What `Range.getClientRects` answers: from the table `layOut` made. Records every (node, start, end) it was asked. */
function stubClientRects(table: Map<Node, Map<number, Rect[]>>) {
  const asked: { node: Node; start: number; end: number }[] = [];
  const original = Object.getOwnPropertyDescriptor(Range.prototype, "getClientRects");
  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    writable: true,
    value(this: Range) {
      asked.push({ node: this.startContainer, start: this.startOffset, end: this.endOffset });
      return (table.get(this.startContainer)?.get(this.startOffset) ?? []) as unknown as DOMRectList;
    },
  });
  undo.push(() => {
    if (original) Object.defineProperty(Range.prototype, "getClientRects", original);
    else delete (Range.prototype as { getClientRects?: unknown }).getClientRects;
  });
  return asked;
}

const isBlock = (el: Element, cell: HTMLElement) => el === cell || (el as HTMLElement).style.display === "block";
const blockOf = (el: Element, cell: HTMLElement): Element => {
  let at: Element = el;
  while (!isBlock(at, cell)) at = at.parentElement!;
  return at;
};

interface Layout {
  /** The column's width in characters. */
  cols: number;
  /** Added to a character's top — the jitter of a mixed-script line. */
  jitter?: (n: number) => number;
}

/**
 * Lay the cell's text out the way a browser would: a block starts on a line of its own; a character wraps to the next line
 * when the line has `cols`; a "\n" in `white-space: pre*` ends a line (a trailing one adds none); a combining mark has a
 * rect of no width at a wrong height; a space that would start a line is collapsed (no rect at all).
 */
function layOut(cell: HTMLElement, { cols, jitter = () => 0 }: Layout) {
  const table = new Map<Node, Map<number, Rect[]>>();
  const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
  let blockTop = 0;
  let line = 0;
  let col = 0;
  let pendingBreak = false;
  let prev: Element | null = null;
  let n = 0;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const parent = node.parentElement!;
    const block = blockOf(parent, cell);
    if (prev && block !== prev) {
      blockTop += (line + 1) * PITCH;
      line = 0;
      col = 0;
      pendingBreak = false;
    }
    prev = block;
    const keeps = /^pre/.test(getComputedStyle(parent).whiteSpace);
    const rects = new Map<number, Rect[]>();
    table.set(node, rects);
    let offset = 0;
    for (const ch of node.data) {
      const at = offset;
      offset += ch.length;
      if (ch === "\n" && keeps) {
        if (pendingBreak) line++;
        else pendingBreak = true;
        continue; // no rect: a line break has no glyph
      }
      if (/\p{M}/u.test(ch)) {
        rects.set(at, [rect(blockTop + 999, 0)]); // no width, and not even at the line's height
        continue;
      }
      if (pendingBreak) {
        line++;
        col = 0;
        pendingBreak = false;
      }
      if (/\s/.test(ch) && col === cols) continue; // collapsed where the line would wrap
      if (col === cols) {
        line++;
        col = 0;
      }
      rects.set(at, [rect(blockTop + line * PITCH + jitter(n++), 8)]);
      col++;
    }
  }
  return table;
}

/** A td: the name as a bare text node, then each detail as its own block (a `block whitespace-pre-line` span). */
function makeCell(name: string, details: string[] = []): HTMLElement {
  const td = document.createElement("td");
  td.setAttribute("style", `line-height: ${PITCH}px`);
  if (name) td.append(document.createTextNode(name));
  for (const d of details) {
    const span = document.createElement("span");
    span.setAttribute("style", "display: block; white-space: pre-line");
    span.textContent = d;
    td.append(span);
  }
  document.body.append(td);
  return td;
}

/** Lay `cell` out in a column of `cols` characters and read its lines. */
function read(cell: HTMLElement, layout: Layout) {
  const asked = stubClientRects(layOut(cell, layout));
  return { lines: readLines(cell, PITCH), asked };
}

describe("readLines — the lines of a cell as the browser wrapped it", () => {
  it("a long text is cut where the browser wrapped it", () => {
    const { lines } = read(makeCell("abcdefghijklmnopqrstuvwxy"), { cols: 10 });
    expect(lines).toEqual(["abcdefghij", "klmnopqrst", "uvwxy"]);
  });

  it("the name, then each detail line — a block of its own, and its own lines when it wraps", () => {
    const { lines } = read(makeCell("ABCDEFGHIJKLMNOPQRST", ["serial 1", "01234567890123"]), { cols: 8 });
    expect(lines).toEqual(["ABCDEFGH", "IJKLMNOP", "QRST", "serial 1", "01234567", "890123"]);
  });

  it("a text shorter than a line is one line; a cell with no text has none", () => {
    expect(read(makeCell("abc"), { cols: 10 }).lines).toEqual(["abc"]);
    expect(read(makeCell(""), { cols: 10 }).lines).toEqual([]);
  });

  it("two text nodes of the same parent are one block: no new line between them", () => {
    const td = makeCell("");
    td.append("abc", "def");
    expect(read(td, { cols: 10 }).lines).toEqual(["abcdef"]);
  });

  it("a break kept by white-space: \"a\\n\\nb\" is three lines — a, an empty one, b", () => {
    expect(read(makeCell("", ["a\n\nb"]), { cols: 10 }).lines).toEqual(["a", "", "b"]);
  });

  it("a leading break adds an empty line; a trailing one adds none; two trailing ones add one", () => {
    expect(read(makeCell("", ["\na"]), { cols: 10 }).lines).toEqual(["", "a"]);
    expect(read(makeCell("", ["a\n"]), { cols: 10 }).lines).toEqual(["a"]);
    expect(read(makeCell("", ["a\n\n"]), { cols: 10 }).lines).toEqual(["a", ""]);
  });

  it("a break and a wrap together, and a break at the end of a block before the next block", () => {
    const { lines } = read(makeCell("N", ["abcdefghij\nxyz\n", "next"]), { cols: 4 });
    expect(lines).toEqual(["N", "abcd", "efgh", "ij", "xyz", "next"]);
  });

  it("where white-space does not keep breaks a \"\\n\" is a space, on the line it falls on", () => {
    const td = makeCell("a\nb");
    expect(read(td, { cols: 10 }).lines).toEqual(["a b"]);
  });

  it("characters with no width — a combining mark (a rect of width 0, at any height) — stay on the current line", () => {
    // "เกี่ยว" has two marks (ี ่ ), "ก็" one: only the base letters count towards the wrap.
    const text = "เกี่ยวกับก็ดี";
    const { lines } = read(makeCell(text), { cols: 4 });
    expect(lines.join("")).toBe(text);
    expect(lines.every((l) => [...l.replace(/\p{M}/gu, "")].length <= 4)).toBe(true);
    // The marks are on the line of the letter before them: no line begins with one.
    for (const l of lines) expect(/^\p{M}/u.test(l)).toBe(false);
  });

  it("a space the browser collapsed at the wrap (no rect at all) stays on the line it was at the end of", () => {
    const { lines } = read(makeCell("abcd efgh ij"), { cols: 4 });
    expect(lines).toEqual(["abcd ", "efgh ", "ij"]);
  });

  it("a jitter of 2 px in the top of the characters of a line does not start a line — a mix of scripts sits a pixel or two apart", () => {
    const text = "abcdefghijklmnopqrstuvwxyz";
    const jitter = (n: number) => [0, 2, -1.5, 1, -2][n % 5];
    const { lines } = read(makeCell(text), { cols: 9, jitter });
    expect(lines).toEqual(["abcdefghi", "jklmnopqr", "stuvwxyz"]);
    // …even with the whole text on one line.
    expect(read(makeCell("abcdefgh"), { cols: 20, jitter }).lines).toEqual(["abcdefgh"]);
  });

  it("an emoji (a surrogate pair) is never cut in half — it is asked about whole, and lands on one line", () => {
    const { lines, asked } = read(makeCell("ab😀cd😀e"), { cols: 3 });
    expect(lines).toEqual(["ab😀", "cd😀", "e"]);
    for (const { node, start, end } of asked) {
      const piece = (node as Text).data.slice(start, end);
      expect([...piece]).toHaveLength(1);
    }
    expect(asked.map(({ node, start, end }) => (node as Text).data.slice(start, end)).filter((c) => c === "😀")).toHaveLength(2);
  });

  it("the property: the lines joined are the text without its newlines — whatever the wrap, the breaks, the marks, the spaces and the emoji", () => {
    // A small seeded generator: the same texts every run.
    let seed = 20261210;
    const next = (n: number) => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return Math.floor((seed / 4294967296) * n);
    };
    const alphabet = ["a", "b", "c", "d", "e", " ", " ", "\n", "ก", "ข", "ิ", "ี", "่", "😀", "x"];
    for (let round = 0; round < 150; round++) {
      const parts = Array.from({ length: 1 + next(4) }, () => Array.from({ length: next(40) }, () => alphabet[next(alphabet.length)]).join(""));
      const name = parts[0].replace(/\n/g, " ");
      const details = parts.slice(1).filter((d) => d !== "");
      document.body.innerHTML = "";
      const td = makeCell(name, details);
      const cols = 3 + next(12);
      const { lines } = read(td, { cols });
      // The name has no newline kept (its block does not keep them), so only the details lose any.
      const expected = name + details.map((d) => d.replace(/\n/g, "")).join("");
      expect(lines.join(""), `${JSON.stringify(parts)} cols ${cols}`).toBe(expected);
      undo.pop()!();
    }
  });
});

// ── measureBillingPaper: `tall` is given for a unit taller than an empty sheet, and for no other ─────────────────

/** getBoundingClientRect from `data-top` / `data-bottom` / `data-width` (jsdom answers zeros). */
function stubBoxes() {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const g = (k: string) => Number(this.getAttribute(`data-${k}`) ?? 0);
    const top = g("top");
    const bottom = g("bottom");
    const width = g("width");
    return { top, bottom, left: 0, right: width, width, height: bottom - top, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  });
}

interface UnitSpec {
  top: number;
  /** An invoice's sub-heading unit: 24 px, the item row after it (no marker of its own). */
  subhead?: boolean;
  /** The detail lines of the row's cell (its name is "ชื่อ"). */
  details?: string[];
  lineHeight?: string;
}

/**
 * A measuring copy: a sheet 794 px wide, the body at 300, the table head 30 px (the first unit at 330), the units at
 * their tops, the table ending at `tableBottom`, the totals 200 px under it, no note.
 */
function measuringCopy(units: UnitSpec[], tableBottom: number): HTMLElement {
  const root = document.createElement("div");
  const rows = units
    .map((u, i) => {
      const bottom = i + 1 < units.length ? units[i + 1].top : tableBottom;
      const lh = `style="line-height: ${u.lineHeight ?? `${PITCH}px`}"`;
      if (u.subhead) {
        return `<tr class="bn-subhead" data-bn-unit="" data-top="${u.top}" data-bottom="${u.top + 24}"><td colspan="9">ใบแจ้งหนี้ INV${i}</td></tr>
                <tr class="bn-row" data-top="${u.top + 24}" data-bottom="${bottom}"><td>${i + 1}</td><td ${lh} data-cell="${i}"></td></tr>`;
      }
      return `<tr class="bn-row" data-bn-unit="" data-top="${u.top}" data-bottom="${bottom}"><td>${i + 1}</td><td ${lh} data-cell="${i}"></td></tr>`;
    })
    .join("");
  root.innerHTML = `
    <section data-bn-sheet="" data-top="0" data-bottom="1100" data-width="794">
      <div data-bn-body="" data-top="300" data-bottom="1500" data-width="700">
        <table data-bn-table="" data-top="300" data-bottom="${tableBottom}" data-width="700"><tbody>${rows}</tbody></table>
        <div data-bn-totals="" data-top="${tableBottom}" data-bottom="${tableBottom + 200}" data-width="700"></div>
      </div>
    </section>`;
  document.body.append(root);
  units.forEach((u, i) => {
    const cell = root.querySelector<HTMLElement>(`td[data-cell="${i}"]`)!;
    cell.append(document.createTextNode("ชื่อ"));
    for (const d of u.details ?? []) {
      const span = document.createElement("span");
      span.setAttribute("style", "display: block; white-space: pre-line");
      span.textContent = d;
      cell.append(span);
    }
  });
  return root;
}

const detailLines = (n: number) => Array.from({ length: n }, (_, i) => `L${i + 1}`);

describe("measureBillingPaper — `tall`, the lines of a unit that is taller than an empty sheet", () => {
  it("a unit that fits the sheet is not read at all: no `tall`, and not one character was asked about", () => {
    stubBoxes();
    const root = measuringCopy([{ top: 330, details: detailLines(3) }, { top: 400, details: detailLines(2) }], 520);
    const asked = stubClientRects(new Map());
    const m = measureBillingPaper(root)!;
    expect(m.units).toEqual([70, 120]);
    expect("tall" in m).toBe(false);
    expect(asked).toHaveLength(0);
  });

  it("a unit taller than the room under the head (body at 300: 750.7 − 30 = 720.7 px) is read: its lines, the pitch and what the row takes besides its lines", () => {
    stubBoxes();
    const tall = detailLines(60);
    // Unit 0 is a short row; unit 1 is 1 name line + 60 detail lines (61 × 17.475) + 6.7 of padding and rule.
    const rowH = 61 * PITCH + 6.7;
    const root = measuringCopy([{ top: 330, details: ["x"] }, { top: 400, details: tall }], 400 + rowH);
    const cell = root.querySelector<HTMLElement>('td[data-cell="1"]')!;
    stubClientRects(layOut(cell, { cols: 30 }));
    const m = measureBillingPaper(root)!;
    expect(m.units[1]).toBeCloseTo(rowH, 6);
    expect(Object.keys(m.tall!)).toEqual(["1"]);
    expect(m.tall![1].lines).toEqual(["ชื่อ", ...tall]);
    expect(m.tall![1].pitch).toBeCloseTo(PITCH, 6);
    expect(m.tall![1].pad).toBeCloseTo(6.7, 6);
  });

  it("an invoice's sub-heading unit: the lines are those of the ITEM row (the next tr), and the pad does not count the sub-heading", () => {
    stubBoxes();
    const tall = detailLines(59);
    const rowH = 60 * PITCH + 6.7;
    const root = measuringCopy([{ top: 330, subhead: true, details: tall }], 330 + 24 + rowH);
    const cell = root.querySelector<HTMLElement>('td[data-cell="0"]')!;
    stubClientRects(layOut(cell, { cols: 30 }));
    const m = measureBillingPaper(root)!;
    expect(m.units[0]).toBeCloseTo(24 + rowH, 6);
    expect(m.tall![0].lines).toEqual(["ชื่อ", ...tall]);
    expect(m.tall![0].pad).toBeCloseTo(6.7, 6);
  });

  it("a line height the browser does not give as a number (\"normal\") means no split for that unit", () => {
    stubBoxes();
    const root = measuringCopy([{ top: 330, details: detailLines(60), lineHeight: "normal" }], 330 + 61 * PITCH + 6.7);
    const asked = stubClientRects(layOut(root.querySelector<HTMLElement>('td[data-cell="0"]')!, { cols: 30 }));
    const m = measureBillingPaper(root)!;
    expect(m.units[0]).toBeGreaterThan(720.7);
    expect("tall" in m).toBe(false);
    expect(asked).toHaveLength(0);
  });

  it("a sub-heading with no row after it (an invoice with no items) is skipped — the next unit's row is not taken for it", () => {
    stubBoxes();
    // Unit 0: only a sub-heading, made absurdly tall; unit 1 is a short row. Neither gives a `tall`.
    const root = document.createElement("div");
    root.innerHTML = `
      <section data-bn-sheet="" data-top="0" data-bottom="1100" data-width="794">
        <div data-bn-body="" data-top="300" data-bottom="1500" data-width="700">
          <table data-bn-table="" data-top="300" data-bottom="1500" data-width="700"><tbody>
            <tr class="bn-subhead" data-bn-unit="" data-top="330" data-bottom="1200"><td colspan="9">ใบแจ้งหนี้ INV0</td></tr>
            <tr class="bn-row" data-bn-unit="" data-top="1200" data-bottom="1500"><td>1</td><td style="line-height: ${PITCH}px">ชื่อ</td></tr>
          </tbody></table>
          <div data-bn-totals="" data-top="1500" data-bottom="1700" data-width="700"></div>
        </div>
      </section>`;
    document.body.append(root);
    const asked = stubClientRects(new Map());
    const m = measureBillingPaper(root)!;
    expect(m.units).toEqual([870, 300]);
    // Unit 1 (300 px) fits an empty sheet; unit 0 is a sub-heading alone, however tall.
    expect("tall" in m).toBe(false);
    expect(asked).toHaveLength(0);
  });
});

// ── An item's picture inside its row (the quotation's paper) ─────────────────────────────────────────────────────
describe("measureBillingPaper — a tall row with a picture beside or under its name", () => {
  const LINES = 60;

  /** A tall row whose cell holds the picture as the paper draws it; `bottom`: the picture's bottom edge, `height` its height. */
  function tallRow(mode: "right" | "name", height: number) {
    stubBoxes();
    const details = detailLines(LINES);
    const margins = mode === "name" ? 8 : 0;
    const rowH = (LINES + 1) * PITCH + 6.7 + (mode === "name" && height > 0 ? height + margins : mode === "name" ? margins : 0);
    const root = measuringCopy([{ top: 330, details }], 330 + rowH);
    const cell = root.querySelector<HTMLElement>('td[data-cell="0"]')!;
    cell.style.paddingTop = "5.7px";
    cell.setAttribute("data-top", "330");
    const img = document.createElement("img");
    img.setAttribute("data-bn-picture", "");
    img.className = `bn-pic-img bn-pic-${mode}`;
    const top = mode === "right" ? 330 + 5.7 + 2 : 330 + 5.7 + PITCH + 4;
    img.setAttribute("data-top", String(top));
    img.setAttribute("data-bottom", String(top + height));
    if (mode === "right") cell.prepend(img);
    else {
      img.style.margin = "4px 0";
      const name = document.createElement("span");
      name.setAttribute("style", "display: block");
      name.setAttribute("data-bn-name", "");
      name.append(cell.firstChild!);
      cell.prepend(name, img);
    }
    stubClientRects(layOut(cell, { cols: 30 }));
    return measureBillingPaper(root)!.tall![0];
  }

  it("right of the spec: the first piece needs the lines the picture stands beside", () => {
    const t = tallRow("right", 90);
    expect(t.lines).toHaveLength(LINES + 1);
    expect(t.firstLines).toBe(Math.ceil((2 + 90) / PITCH));
    expect(t.nameLines).toBeUndefined();
    expect(t.pad).toBeCloseTo(6.7, 6);
  });

  it("right, not loaded yet (no height): sane numbers", () => {
    expect(tallRow("right", 0).firstLines).toBe(1);
  });

  it("under the name: the name's lines and one more, and the pad does not count the picture or its margins", () => {
    const t = tallRow("name", 90);
    expect(t.nameLines).toBe(1);
    expect(t.firstLines).toBe(2);
    expect(t.lines[0]).toBe("ชื่อ");
    expect(t.pad).toBeCloseTo(6.7, 6);
  });

  it("under the name, not loaded yet: the margins alone are left out of the pad", () => {
    expect(tallRow("name", 0).pad).toBeCloseTo(6.7, 6);
  });

  it("a row with no picture has neither key", () => {
    stubBoxes();
    const root = measuringCopy([{ top: 330, details: detailLines(LINES) }], 330 + 61 * PITCH + 6.7);
    stubClientRects(layOut(root.querySelector<HTMLElement>('td[data-cell="0"]')!, { cols: 30 }));
    const t = measureBillingPaper(root)!.tall![0];
    expect("firstLines" in t).toBe(false);
    expect("nameLines" in t).toBe(false);
  });
});

