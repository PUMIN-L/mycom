/**
 * SpecTableBlock — the "ตารางสเปก" block (editor step 4.1): a two-column table, หัวข้อ and ค่า, with optional
 * group-heading rows.
 *
 *  - Edit mode: an input pair per row, ▲ ▼ ✕ on every row, "+ เพิ่มแถว" / "+ เพิ่มหัวข้อกลุ่ม", Enter to
 *    move on, and a paste of several rows from Excel or a web page that becomes several rows.
 *  - View mode (a visitor, the admin's view and the editors' preview): the table; nothing at all when
 *    nothing is filled in.
 *
 * The block keeps no data of its own: every change goes out as `onUpdateBlock(id, { specRows })`.
 */
import { useState } from "react";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";

import SpecTableBlock from "@/app/components/contentBlocks/SpecTableBlock";
import { SPEC_ROWS_LIMIT } from "@/app/components/contentBlocks/specTable";
import type { ContentBlock, SpecRow } from "@/app/lib/types";

afterEach(() => {
  cleanup();
});

const row = (label: string, value = ""): SpecRow => ({ label, value });
const heading = (label: string): SpecRow => ({ label, value: "", heading: true });
const specBlock = (specRows?: SpecRow[]): ContentBlock => ({ id: "s1", type: "spec-table", specRows });

/** The block on its own, with a spy for what it sends out (the rows it is given never change). */
function renderBlock(specRows: SpecRow[] | undefined, editing = true) {
  const onUpdateBlock = vi.fn();
  const view = render(<SpecTableBlock block={specBlock(specRows)} editing={editing} onUpdateBlock={onUpdateBlock} />);
  return { ...view, onUpdateBlock };
}

/** The block as a page holds it: what it sends out is applied, so the next render shows it. */
function Harness({ initial, spy }: { initial: SpecRow[] | undefined; spy: (id: string, patch: Partial<ContentBlock>) => void }) {
  const [block, setBlock] = useState<ContentBlock>(specBlock(initial));
  return (
    <SpecTableBlock
      block={block}
      editing
      onUpdateBlock={(id, patch) => {
        spy(id, patch);
        setBlock((prev) => ({ ...prev, ...patch }));
      }}
    />
  );
}
function renderPage(initial: SpecRow[] | undefined) {
  const spy = vi.fn();
  const view = render(<Harness initial={initial} spy={spy} />);
  /** What the page would save now: the rows of the last update. */
  const rows = () => (spy.mock.calls.at(-1)?.[1] as { specRows: SpecRow[] }).specRows;
  return { ...view, spy, rows };
}

const labelInput = (n: number) => screen.getByLabelText(`หัวข้อแถวที่ ${n}`) as HTMLInputElement;
const valueInput = (n: number) => screen.getByLabelText(`ค่าแถวที่ ${n}`) as HTMLInputElement;
const headingInput = (n: number) => screen.getByLabelText(`หัวข้อกลุ่มแถวที่ ${n}`) as HTMLInputElement;
const up = (n: number) => screen.getByRole("button", { name: `เลื่อนแถวที่ ${n} ขึ้น` }) as HTMLButtonElement;
const down = (n: number) => screen.getByRole("button", { name: `เลื่อนแถวที่ ${n} ลง` }) as HTMLButtonElement;
const remove = (n: number) => screen.getByRole("button", { name: `ลบแถวที่ ${n}` }) as HTMLButtonElement;
const addRow = () => screen.getByRole("button", { name: "+ เพิ่มแถว" }) as HTMLButtonElement;
const addHeading = () => screen.getByRole("button", { name: "+ เพิ่มหัวข้อกลุ่ม" }) as HTMLButtonElement;
const paste = (el: HTMLElement, text: string) => fireEvent.paste(el, { clipboardData: { getData: () => text } });
const pressEnter = (el: HTMLElement, init: KeyboardEventInit = {}) => fireEvent.keyDown(el, { key: "Enter", ...init });

// ─── edit mode ───────────────────────────────────────────────────────────────

describe("SpecTableBlock — edit mode: the rows", () => {
  it("a row is two text inputs: the label (200) and the value (500), named by their row's number", () => {
    renderBlock([row("พิกัดน้ำหนัก", "220 g"), row("ความละเอียด", "0.001 g")]);
    expect(labelInput(1).type).toBe("text");
    expect(labelInput(1).value).toBe("พิกัดน้ำหนัก");
    expect(labelInput(1).maxLength).toBe(200);
    expect(valueInput(1).type).toBe("text");
    expect(valueInput(1).value).toBe("220 g");
    expect(valueInput(1).maxLength).toBe(500);
    expect(labelInput(2).value).toBe("ความละเอียด");
    expect(valueInput(2).value).toBe("0.001 g");
    expect(screen.getAllByRole("textbox")).toHaveLength(4);
  });

  it("the FIRST row shows examples as placeholders; every other row says what its box is (หัวข้อ / ค่า)", () => {
    // On a phone the column heads are hidden, so an empty box on any row must say which one it is.
    renderBlock([row("", ""), row("", ""), row("", "")]);
    expect(labelInput(1).placeholder).toBe("เช่น พิกัดน้ำหนัก");
    expect(valueInput(1).placeholder).toBe("เช่น 220 g");
    for (const n of [2, 3]) {
      expect(labelInput(n).placeholder).toBe("หัวข้อ");
      expect(valueInput(n).placeholder).toBe("ค่า");
    }
  });

  it("a heading row says หัวข้อกลุ่ม, except that a heading that is the first row shows the example", () => {
    renderBlock([row("", ""), heading(""), heading("")]);
    expect(headingInput(2).placeholder).toBe("หัวข้อกลุ่ม");
    expect(headingInput(3).placeholder).toBe("หัวข้อกลุ่ม");
  });

  it("the column heads, หัวข้อ and ค่า, are above the rows", () => {
    const { container } = renderBlock([row("a")]);
    const head = screen.getByText("หัวข้อ");
    const value = screen.getByText("ค่า");
    expect(head.className).toContain("text-xs");
    expect(head.className).toContain("text-gray-500");
    expect(head.compareDocumentPosition(labelInput(1)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(head.compareDocumentPosition(value) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelectorAll("table")).toHaveLength(0);
  });

  it("on a phone the two inputs stack, from sm they sit side by side with the label narrower", () => {
    renderBlock([row("a", "1")]);
    const pair = labelInput(1).parentElement as HTMLElement;
    expect(valueInput(1).parentElement).toBe(pair);
    expect(pair.className).toMatch(/(?:^|\s)flex-col(?:\s|$)/);
    expect(pair.className).toMatch(/(?:^|\s)sm:flex-row(?:\s|$)/);
    expect(labelInput(1).className).toContain("sm:w-2/5");
    expect(labelInput(1).className).toContain("min-w-0");
    expect(valueInput(1).className).toContain("min-w-0");
    expect(valueInput(1).className).toContain("sm:flex-1");
  });

  // jsdom has no layout, so the phone look is pinned by its classes: below sm each row is one unit — a thin
  // divider between rows and more room between rows than inside a pair — and from sm it is what it was.
  describe("on a phone each row reads as one unit", () => {
    const tokens = (el: Element): string[] => el.className.split(/\s+/).filter(Boolean);
    const rowBoxes = () => screen.getAllByTestId("spec-row");
    const list = () => screen.getByTestId("spec-rows");

    it("the rows sit in a list of their own: more room between rows on a phone (gap-3), the old gap-2 from sm", () => {
      const { container } = renderBlock([row("a", "1"), heading("G"), row("b", "2")]);
      expect(tokens(list())).toEqual(expect.arrayContaining(["flex", "flex-col", "gap-3", "sm:gap-2"]));
      expect(tokens(list())).not.toContain("gap-2");
      // Only the row wrappers are in it — not the column heads, the add buttons or the hint — so the divider and
      // `last:` rules cannot reach those.
      expect(Array.from(list().children)).toEqual(rowBoxes());
      expect(rowBoxes()).toHaveLength(3);
      const root = list().parentElement as HTMLElement;
      expect(root).toBe(container.firstElementChild);
      expect(tokens(root)).toEqual(["flex", "flex-col", "gap-2"]);
      for (const other of Array.from(root.children).filter((child) => child !== list())) {
        const own = tokens(other);
        for (const token of ["border-b", "pb-3", "last:border-b-0", "last:pb-0", "sm:border-b-0", "sm:pb-0"]) {
          expect(own).not.toContain(token);
        }
      }
    });

    it("every row wrapper — a normal row and a heading alike — has a thin divider below sm and none from sm", () => {
      renderBlock([row("a", "1"), heading("G"), row("b", "2")]);
      for (const box of rowBoxes()) {
        expect(tokens(box)).toEqual(
          expect.arrayContaining([
            "border-b",
            "border-gray-200",
            "pb-3",
            "last:border-b-0",
            "last:pb-0",
            "sm:border-b-0",
            "sm:pb-0",
          ])
        );
      }
    });

    it("the row wrapper still lines its inputs and its ▲ ▼ ✕ up in one row with the buttons centred on it", () => {
      renderBlock([row("a", "1"), heading("G")]);
      const [normal, headingBox] = rowBoxes();
      for (const box of [normal, headingBox]) {
        expect(tokens(box)).toEqual(expect.arrayContaining(["flex", "items-center", "gap-2"]));
      }
      for (const n of [1, 2]) {
        const group = up(n).parentElement as HTMLElement;
        expect(group.parentElement).toBe(rowBoxes()[n - 1]);
        expect(down(n).parentElement).toBe(group);
        expect(remove(n).parentElement).toBe(group);
        expect(tokens(group)).toContain("shrink-0");
      }
      expect(labelInput(1).closest('[data-testid="spec-row"]')).toBe(normal);
      expect(headingInput(2).closest('[data-testid="spec-row"]')).toBe(headingBox);
    });

    it("the two inputs of a pair are closer together (gap-1.5) than the rows are (gap-3); from sm the pair's gap is the old gap-2", () => {
      renderBlock([row("a", "1")]);
      const pair = labelInput(1).parentElement as HTMLElement;
      expect(tokens(pair)).toEqual(expect.arrayContaining(["flex", "flex-col", "gap-1.5", "sm:gap-2", "sm:flex-row"]));
      expect(tokens(pair)).not.toContain("gap-2");
    });

    it("the column heads and the add buttons keep their own look (nothing of the row's divider reaches them)", () => {
      renderBlock([row("a", "1")]);
      const heads = screen.getByText("หัวข้อ").parentElement?.parentElement as HTMLElement;
      expect(tokens(heads)).toEqual(["hidden", "gap-2", "sm:flex"]);
      const buttons = addRow().parentElement as HTMLElement;
      expect(tokens(buttons)).toEqual(["mt-1", "flex", "flex-wrap", "gap-2"]);
    });
  });

  it("a heading row is ONE wide input, tinted orange — no value input", () => {
    renderBlock([heading("ข้อมูลทั่วไป"), row("a", "1")]);
    const input = headingInput(1);
    expect(input.type).toBe("text");
    expect(input.value).toBe("ข้อมูลทั่วไป");
    expect(input.maxLength).toBe(200);
    expect(input.placeholder).toBe("เช่น ข้อมูลทั่วไป");
    expect(input.className).toContain("bg-orange-50");
    expect(input.className).toContain("border-orange-200");
    expect(screen.queryByLabelText("หัวข้อแถวที่ 1")).toBeNull();
    expect(screen.queryByLabelText("ค่าแถวที่ 1")).toBeNull();
    // …and the row after it is row 2: the numbers count every row, headings too.
    expect(labelInput(2).value).toBe("a");
    expect(valueInput(2).value).toBe("1");
  });

  it("the examples of the first row go to a heading when the heading is first; the row after it says หัวข้อ / ค่า", () => {
    renderBlock([heading(""), row("", ""), heading("")]);
    expect(headingInput(1).placeholder).toBe("เช่น ข้อมูลทั่วไป");
    expect(labelInput(2).placeholder).toBe("หัวข้อ");
    expect(valueInput(2).placeholder).toBe("ค่า");
    expect(headingInput(3).placeholder).toBe("หัวข้อกลุ่ม");
  });

  it("a row that is new (added with the button) has the generic placeholders, the first row keeps its examples", () => {
    renderPage([row("a", "1")]);
    fireEvent.click(addRow());
    fireEvent.click(addHeading());
    expect(labelInput(1).placeholder).toBe("เช่น พิกัดน้ำหนัก");
    expect(labelInput(2).placeholder).toBe("หัวข้อ");
    expect(valueInput(2).placeholder).toBe("ค่า");
    expect(headingInput(3).placeholder).toBe("หัวข้อกลุ่ม");
  });

  it("a block with no rows shows ONE empty row, and so does one with an empty list", () => {
    for (const rows of [undefined, []]) {
      renderBlock(rows);
      expect(screen.getAllByRole("textbox")).toHaveLength(2);
      expect(labelInput(1).value).toBe("");
      expect(valueInput(1).value).toBe("");
      expect(labelInput(1).placeholder).toBe("เช่น พิกัดน้ำหนัก");
      cleanup();
    }
  });

  it("writes nothing to the page when it opens, whatever it was given", () => {
    for (const rows of [undefined, [], [row("a", "1")], [heading("G"), row("b")]]) {
      const { onUpdateBlock } = renderBlock(rows);
      expect(onUpdateBlock).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it("the hint under the buttons says a paste from Excel or the web is split into rows", () => {
    renderBlock([row("a")]);
    const hint = screen.getByText("คัดลอกหลายแถวจาก Excel หรือเว็บ แล้ววางในช่องไหนก็ได้ ระบบจะแยกเป็นแถวให้");
    expect(hint.className).toContain("text-gray-500");
    expect(addHeading().compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("SpecTableBlock — edit mode: typing", () => {
  it("a label typed goes out as the whole new list, one row changed", () => {
    const { onUpdateBlock } = renderBlock([row("a", "1"), row("b", "2")]);
    fireEvent.change(labelInput(2), { target: { value: "bb" } });
    expect(onUpdateBlock).toHaveBeenCalledTimes(1);
    expect(onUpdateBlock).toHaveBeenCalledWith("s1", { specRows: [row("a", "1"), row("bb", "2")] });
  });

  it("a value typed goes out the same way", () => {
    const { onUpdateBlock } = renderBlock([row("a", "1"), row("b", "2")]);
    fireEvent.change(valueInput(1), { target: { value: "11 g" } });
    expect(onUpdateBlock).toHaveBeenCalledWith("s1", { specRows: [row("a", "11 g"), row("b", "2")] });
  });

  it("a heading typed keeps it a heading", () => {
    const { onUpdateBlock } = renderBlock([heading("G"), row("a", "1")]);
    fireEvent.change(headingInput(1), { target: { value: "ข้อมูล" } });
    expect(onUpdateBlock).toHaveBeenCalledWith("s1", { specRows: [heading("ข้อมูล"), row("a", "1")] });
  });

  it("typing in the empty row of a block with no rows writes that one row", () => {
    const { onUpdateBlock } = renderBlock(undefined);
    fireEvent.change(labelInput(1), { target: { value: "รุ่น" } });
    expect(onUpdateBlock).toHaveBeenCalledWith("s1", { specRows: [row("รุ่น", "")] });
  });

  it("the text goes out as typed: spaces stay (the server trims)", () => {
    const { onUpdateBlock } = renderBlock([row("a")]);
    fireEvent.change(labelInput(1), { target: { value: "a b " } });
    expect(onUpdateBlock).toHaveBeenCalledWith("s1", { specRows: [row("a b ", "")] });
  });

  it("the rows it was given are not changed", () => {
    const rows = [row("a", "1")];
    const { onUpdateBlock } = renderBlock(rows);
    fireEvent.change(labelInput(1), { target: { value: "z" } });
    expect(rows).toEqual([row("a", "1")]);
    expect((onUpdateBlock.mock.calls[0][1] as { specRows: SpecRow[] }).specRows).not.toBe(rows);
  });
});

describe("SpecTableBlock — edit mode: the buttons of a row", () => {
  it("every row has ▲ ▼ ✕: type=button, named and titled by its number", () => {
    renderBlock([row("a"), row("b"), row("c")]);
    for (const n of [1, 2, 3]) {
      for (const [button, name, mark] of [
        [up(n), `เลื่อนแถวที่ ${n} ขึ้น`, "▲"],
        [down(n), `เลื่อนแถวที่ ${n} ลง`, "▼"],
        [remove(n), `ลบแถวที่ ${n}`, "✕"],
      ] as const) {
        expect(button.getAttribute("type")).toBe("button");
        expect(button.getAttribute("aria-label")).toBe(name);
        expect(button.getAttribute("title")).toBe(name);
        expect(button.textContent).toBe(mark);
      }
    }
  });

  it("▲ is off on the first row, ▼ on the last; the others are on", () => {
    renderBlock([row("a"), row("b"), row("c")]);
    expect(up(1).disabled).toBe(true);
    expect(up(2).disabled).toBe(false);
    expect(up(3).disabled).toBe(false);
    expect(down(1).disabled).toBe(false);
    expect(down(2).disabled).toBe(false);
    expect(down(3).disabled).toBe(true);
    for (const n of [1, 2, 3]) expect(remove(n).disabled).toBe(false);
  });

  it("a heading row has them too, and a lone row can move nowhere", () => {
    renderBlock([heading("G")]);
    expect(up(1).disabled).toBe(true);
    expect(down(1).disabled).toBe(true);
    expect(remove(1).disabled).toBe(false);
  });

  it("▼ and ▲ send the rows with that row moved", () => {
    const { onUpdateBlock } = renderBlock([row("a"), row("b"), row("c")]);
    fireEvent.click(down(1));
    expect(onUpdateBlock).toHaveBeenLastCalledWith("s1", { specRows: [row("b"), row("a"), row("c")] });
    fireEvent.click(up(3));
    expect(onUpdateBlock).toHaveBeenLastCalledWith("s1", { specRows: [row("a"), row("c"), row("b")] });
  });

  it("✕ removes the row at once — no question", () => {
    const { onUpdateBlock } = renderBlock([row("a", "1"), row("b", "2"), row("c", "3")]);
    fireEvent.click(remove(2));
    expect(screen.queryByText(/ต้องการลบ/)).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onUpdateBlock).toHaveBeenCalledWith("s1", { specRows: [row("a", "1"), row("c", "3")] });
  });

  it("✕ on the only row leaves ONE empty row, never none", () => {
    const { onUpdateBlock } = renderBlock([row("a", "1")]);
    fireEvent.click(remove(1));
    expect(onUpdateBlock).toHaveBeenCalledWith("s1", { specRows: [row("", "")] });
  });

  it("✕ on the only row of a page leaves one empty row on the screen", () => {
    renderPage([row("a", "1")]);
    fireEvent.click(remove(1));
    expect(screen.getAllByRole("textbox")).toHaveLength(2);
    expect(labelInput(1).value).toBe("");
    expect(valueInput(1).value).toBe("");
  });
});

describe("SpecTableBlock — edit mode: adding rows", () => {
  it("two buttons under the rows, type=button: + เพิ่มแถว and + เพิ่มหัวข้อกลุ่ม", () => {
    renderBlock([row("a")]);
    expect(addRow().getAttribute("type")).toBe("button");
    expect(addHeading().getAttribute("type")).toBe("button");
    expect(down(1).compareDocumentPosition(addRow()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(addRow().compareDocumentPosition(addHeading()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("+ เพิ่มแถว appends an empty row and puts the cursor in its label", () => {
    const { spy, rows } = renderPage([row("a", "1")]);
    fireEvent.click(addRow());
    expect(spy).toHaveBeenLastCalledWith("s1", { specRows: [row("a", "1"), row("", "")] });
    expect(rows()).toHaveLength(2);
    expect(screen.getAllByRole("textbox")).toHaveLength(4);
    expect(document.activeElement).toBe(labelInput(2));
  });

  it("+ เพิ่มหัวข้อกลุ่ม appends a heading and puts the cursor in it", () => {
    const { spy } = renderPage([row("a", "1")]);
    fireEvent.click(addHeading());
    expect(spy).toHaveBeenLastCalledWith("s1", { specRows: [row("a", "1"), { label: "", value: "", heading: true }] });
    expect(document.activeElement).toBe(headingInput(2));
  });

  it("each is added AFTER the last row, however many are there", () => {
    const { rows } = renderPage([row("a")]);
    fireEvent.click(addRow());
    fireEvent.click(addHeading());
    fireEvent.click(addRow());
    expect(rows()).toEqual([row("a"), row("", ""), { label: "", value: "", heading: true }, row("", "")]);
    expect(document.activeElement).toBe(labelInput(4));
  });

  it("a block with no rows: the shown empty row stays, the new one goes after it", () => {
    const { spy } = renderPage(undefined);
    fireEvent.click(addRow());
    expect(spy).toHaveBeenCalledWith("s1", { specRows: [row("", ""), row("", "")] });
  });

  it("the buttons are off at 200 rows, and say why", () => {
    const rows = Array.from({ length: SPEC_ROWS_LIMIT }, (_, i) => row(`r${i}`, "v"));
    const { onUpdateBlock } = renderBlock(rows);
    expect(addRow().disabled).toBe(true);
    expect(addHeading().disabled).toBe(true);
    expect(addRow().getAttribute("title")).toBe("ครบ 200 แถวแล้ว");
    fireEvent.click(addRow());
    expect(onUpdateBlock).not.toHaveBeenCalled();
    cleanup();
    renderBlock(rows.slice(0, SPEC_ROWS_LIMIT - 1));
    expect(addRow().disabled).toBe(false);
    expect(addRow().getAttribute("title")).toBeNull();
  });
});

describe("SpecTableBlock — edit mode: Enter", () => {
  it("in a label: the cursor goes to that row's value, and nothing is written", () => {
    const { spy } = renderPage([row("a", "1"), row("b", "2")]);
    labelInput(2).focus();
    pressEnter(labelInput(2));
    expect(document.activeElement).toBe(valueInput(2));
    expect(spy).not.toHaveBeenCalled();
  });

  it("in a value: an empty row is inserted right after it, and the cursor goes to its label", () => {
    const { spy, rows } = renderPage([row("a", "1"), row("b", "2")]);
    valueInput(1).focus();
    pressEnter(valueInput(1));
    expect(spy).toHaveBeenLastCalledWith("s1", { specRows: [row("a", "1"), row("", ""), row("b", "2")] });
    expect(rows()).toHaveLength(3);
    expect(document.activeElement).toBe(labelInput(2));
    expect(labelInput(3).value).toBe("b");
  });

  it("in a value of the last row: the new row is last", () => {
    const { rows } = renderPage([row("a", "1")]);
    pressEnter(valueInput(1));
    expect(rows()).toEqual([row("a", "1"), row("", "")]);
    expect(document.activeElement).toBe(labelInput(2));
  });

  it("in a heading: an empty row is inserted after it", () => {
    const { rows } = renderPage([heading("G"), row("a", "1")]);
    pressEnter(headingInput(1));
    expect(rows()).toEqual([heading("G"), row("", ""), row("a", "1")]);
    expect(document.activeElement).toBe(labelInput(2));
  });

  it("Enter never submits anything: the key's default is prevented, in every kind of input", () => {
    renderPage([heading("G"), row("a", "1")]);
    expect(pressEnter(headingInput(1))).toBe(false);
    expect(pressEnter(labelInput(2))).toBe(false);
    expect(pressEnter(valueInput(2))).toBe(false);
  });

  it("another key does nothing", () => {
    const { spy } = renderPage([row("a", "1")]);
    labelInput(1).focus();
    fireEvent.keyDown(labelInput(1), { key: "Tab" });
    fireEvent.keyDown(valueInput(1), { key: "a" });
    expect(spy).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(labelInput(1));
  });

  it("Enter that only confirms an IME word (Thai, Chinese) is left alone", () => {
    const { spy } = renderPage([row("a", "1")]);
    labelInput(1).focus();
    expect(pressEnter(labelInput(1), { isComposing: true })).toBe(true);
    expect(pressEnter(valueInput(1), { isComposing: true })).toBe(true);
    expect(spy).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(labelInput(1));
  });

  it("at 200 rows Enter in a value adds nothing (and still does not submit)", () => {
    const rows = Array.from({ length: SPEC_ROWS_LIMIT }, (_, i) => row(`r${i}`, "v"));
    const { onUpdateBlock } = renderBlock(rows);
    expect(pressEnter(valueInput(5))).toBe(false);
    expect(onUpdateBlock).not.toHaveBeenCalled();
  });
});

describe("SpecTableBlock — edit mode: paste", () => {
  it("several rows pasted into the empty row replace it, and the paste is not left to the browser", () => {
    const { spy, rows } = renderPage([row("", "")]);
    const notPrevented = paste(labelInput(1), "พิกัด\t220 g\nความละเอียด\t0.001 g");
    expect(notPrevented).toBe(false);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(rows()).toEqual([row("พิกัด", "220 g"), row("ความละเอียด", "0.001 g")]);
    expect(labelInput(2).value).toBe("ความละเอียด");
  });

  it("into a row that has something, the pasted rows go right after it", () => {
    const { rows } = renderPage([row("a", "1"), row("b", "2")]);
    paste(valueInput(1), "x: 1\ny: 2");
    expect(rows()).toEqual([row("a", "1"), row("x", "1"), row("y", "2"), row("b", "2")]);
  });

  it("works from every kind of input: label, value and heading", () => {
    for (const pick of [() => labelInput(2), () => valueInput(2), () => headingInput(1)]) {
      const { rows } = renderPage([heading(""), row("", "")]);
      const target = pick();
      expect(paste(target, "p\tq\nr\ts")).toBe(false);
      expect(rows().filter((r) => r.label === "p" || r.label === "r")).toHaveLength(2);
      cleanup();
    }
  });

  it("a one-cell paste is left to the browser: not prevented, nothing written", () => {
    const { spy } = renderPage([row("a", "1")]);
    expect(paste(labelInput(1), "just one cell")).toBe(true);
    expect(paste(valueInput(1), "220 g\r\n")).toBe(true);
    expect(paste(valueInput(1), "")).toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });

  it("a paste that has no text (a picture, say) is left to the browser too", () => {
    const { spy } = renderPage([row("a", "1")]);
    expect(fireEvent.paste(labelInput(1), { clipboardData: { getData: () => "" } })).toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });

  it("asks the clipboard for plain text", () => {
    renderPage([row("", "")]);
    const getData = vi.fn(() => "a\tb\nc\td");
    fireEvent.paste(labelInput(1), { clipboardData: { getData } });
    expect(getData).toHaveBeenCalledWith("text/plain");
  });

  it("pasted rows past 200 are left out", () => {
    const rows = Array.from({ length: 199 }, (_, i) => row(`r${i}`, "v"));
    const { onUpdateBlock } = renderBlock(rows);
    paste(valueInput(1), Array.from({ length: 5 }, (_, i) => `p${i}\tx`).join("\n"));
    const sent = (onUpdateBlock.mock.calls[0][1] as { specRows: SpecRow[] }).specRows;
    expect(sent).toHaveLength(SPEC_ROWS_LIMIT);
  });
});

describe("SpecTableBlock — edit mode: rows keep their place on screen", () => {
  it("after ▲ the row's own input moved with it (not a neighbour's), and typing in it goes to that row", () => {
    const { rows } = renderPage([row("A", "1"), row("B", "2"), row("C", "3")]);
    const inputB = labelInput(2);
    fireEvent.click(up(2)); // B goes first
    expect(rows().map((r) => r.label)).toEqual(["B", "A", "C"]);
    expect(labelInput(1)).toBe(inputB); // the same input, moved with its row
    expect(inputB.value).toBe("B");
    fireEvent.change(inputB, { target: { value: "B2" } });
    expect(rows()).toEqual([row("B2", "2"), row("A", "1"), row("C", "3")]);
  });

  it("after ▼ the same: the row's own input moved with it, and typing still goes to the right row", () => {
    const { rows } = renderPage([row("A", "1"), row("B", "2"), row("C", "3")]);
    const valueA = valueInput(1);
    fireEvent.click(down(1));
    expect(rows().map((r) => r.label)).toEqual(["B", "A", "C"]);
    expect(valueInput(2)).toBe(valueA);
    expect(valueA.value).toBe("1");
    fireEvent.change(valueA, { target: { value: "11" } });
    expect(rows()).toEqual([row("B", "2"), row("A", "11"), row("C", "3")]);
  });

  it("a cursor in a row's input stays in THAT row's input when another row is moved past it", () => {
    renderPage([row("A", "1"), row("B", "2"), row("C", "3")]);
    const inputC = labelInput(3);
    inputC.focus();
    fireEvent.click(down(1)); // A goes below B; C is not touched
    expect(document.activeElement).toBe(inputC);
    expect(inputC.value).toBe("C");
  });

  it("the cursor follows the button that was used: ▼ pressed on a row is on its ▼ in the new place", () => {
    renderPage([row("A"), row("B"), row("C")]);
    down(1).focus();
    fireEvent.click(down(1));
    expect(document.activeElement).toBe(down(2));
    fireEvent.click(down(2));
    // The row is last now: its ▼ is off, so the cursor takes its ▲ and the arrows can go on.
    expect(document.activeElement).toBe(up(3));
    expect(down(3).disabled).toBe(true);
  });

  it("▲ the same, from the bottom to the top", () => {
    renderPage([row("A"), row("B"), row("C")]);
    up(3).focus();
    fireEvent.click(up(3));
    expect(document.activeElement).toBe(up(2));
    fireEvent.click(up(2));
    expect(document.activeElement).toBe(down(1));
    expect(labelInput(1).value).toBe("C");
  });

  it("after ✕ (pressed with the cursor on it) the cursor is in the label of the row that took its place, or of the last row", () => {
    renderPage([row("A"), row("B"), row("C")]);
    remove(2).focus();
    fireEvent.click(remove(2));
    expect(document.activeElement).toBe(labelInput(2));
    expect(labelInput(2).value).toBe("C");
    remove(2).focus();
    fireEvent.click(remove(2));
    expect(document.activeElement).toBe(labelInput(1));
    expect(labelInput(1).value).toBe("A");
  });

  it("a button pressed without the cursor on it (Safari does not focus a clicked button) does not pull the cursor away from where it was", () => {
    renderPage([row("A"), row("B"), row("C")]);
    labelInput(3).focus();
    fireEvent.click(remove(1));
    expect(document.activeElement).toBe(labelInput(2)); // C, which moved up with its row
    expect((document.activeElement as HTMLInputElement).value).toBe("C");
  });

  it("a row inserted in the middle does not take over a neighbour's input", () => {
    renderPage([row("A", "1"), row("B", "2")]);
    const inputB = labelInput(2);
    pressEnter(valueInput(1));
    expect(labelInput(3)).toBe(inputB);
    expect(labelInput(3).value).toBe("B");
    expect(labelInput(2).value).toBe("");
  });

  it("when the page hands over a different number of rows, all of them show", () => {
    const onUpdateBlock = vi.fn();
    const { rerender } = render(<SpecTableBlock block={specBlock([row("a", "1")])} editing onUpdateBlock={onUpdateBlock} />);
    rerender(<SpecTableBlock block={specBlock([row("x", "1"), row("y", "2"), row("z", "3")])} editing onUpdateBlock={onUpdateBlock} />);
    expect(labelInput(1).value).toBe("x");
    expect(labelInput(2).value).toBe("y");
    expect(labelInput(3).value).toBe("z");
    rerender(<SpecTableBlock block={specBlock([row("only")])} editing onUpdateBlock={onUpdateBlock} />);
    expect(screen.getAllByRole("textbox")).toHaveLength(2);
    expect(labelInput(1).value).toBe("only");
    expect(onUpdateBlock).not.toHaveBeenCalled();
  });

  it("no React warning about keys", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    renderPage([row("A"), row("B")]);
    fireEvent.click(addRow());
    fireEvent.click(down(1));
    fireEvent.click(remove(1));
    paste(labelInput(1), "p\tq\nr\ts");
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });
});

// ─── view mode ───────────────────────────────────────────────────────────────

describe("SpecTableBlock — view mode: the table", () => {
  it("is a bordered, scrolling box around a full-width table with one tbody", () => {
    const { container } = renderBlock([row("พิกัดน้ำหนัก", "220 g")], false);
    const box = container.firstElementChild as HTMLElement;
    expect(box.tagName).toBe("DIV");
    expect(box.className).toBe("overflow-x-auto rounded-xl border border-gray-200");
    const table = box.firstElementChild as HTMLElement;
    expect(table.tagName).toBe("TABLE");
    expect(table.className).toBe("w-full border-collapse text-left text-sm sm:text-base");
    expect(table.children).toHaveLength(1);
    expect(table.firstElementChild?.tagName).toBe("TBODY");
  });

  it("its HTML is exactly this, byte for byte — the phone layout of the editor never reaches a visitor", () => {
    const { container } = renderBlock([row("พิกัดน้ำหนัก", "220 g"), heading("G"), row("a", "1"), row("b", "2")], false);
    const TH = "w-2/5 sm:w-1/3 px-4 py-2.5 align-top font-semibold text-gray-700 wrap-break-word";
    const TD = "px-4 py-2.5 align-top text-gray-900 wrap-break-word";
    const TR = "border-b border-gray-100 last:border-b-0";
    expect(container.innerHTML).toBe(
      '<div class="overflow-x-auto rounded-xl border border-gray-200">' +
        '<table class="w-full border-collapse text-left text-sm sm:text-base"><tbody>' +
        `<tr class="${TR}"><th scope="row" class="${TH}">พิกัดน้ำหนัก</th><td class="${TD}">220 g</td></tr>` +
        '<tr><th scope="colgroup" colspan="2" class="bg-orange-50 px-4 py-2 text-left font-bold text-orange-800">G</th></tr>' +
        `<tr class="${TR}"><th scope="row" class="${TH}">a</th><td class="${TD}">1</td></tr>` +
        `<tr class="${TR} bg-gray-50"><th scope="row" class="${TH}">b</th><td class="${TD}">2</td></tr>` +
        "</tbody></table></div>"
    );
    expect(container.querySelector("[data-testid]")).toBeNull();
  });

  it("a normal row: the label is a row header, the value a cell", () => {
    const { container } = renderBlock([row("พิกัดน้ำหนัก", "220 g"), row("ความละเอียด", "0.001 g")], false);
    const trs = Array.from(container.querySelectorAll("tbody > tr"));
    expect(trs).toHaveLength(2);
    const th = trs[0].querySelector("th") as HTMLElement;
    const td = trs[0].querySelector("td") as HTMLElement;
    expect(th.getAttribute("scope")).toBe("row");
    expect(th.textContent).toBe("พิกัดน้ำหนัก");
    expect(th.className).toBe("w-2/5 sm:w-1/3 px-4 py-2.5 align-top font-semibold text-gray-700 wrap-break-word");
    expect(td.textContent).toBe("220 g");
    expect(td.className).toBe("px-4 py-2.5 align-top text-gray-900 wrap-break-word");
    expect(td.hasAttribute("colspan")).toBe(false);
    expect(trs[0].className).toContain("border-b border-gray-100 last:border-b-0");
  });

  it("a row with a label and no value keeps its empty cell", () => {
    const { container } = renderBlock([row("รุ่น", "")], false);
    const tr = container.querySelector("tbody > tr") as HTMLElement;
    expect(tr.querySelector("th")?.textContent).toBe("รุ่น");
    expect(tr.querySelectorAll("td")).toHaveLength(1);
    expect(tr.querySelector("td")?.textContent).toBe("");
    expect(tr.querySelector("td")?.hasAttribute("colspan")).toBe(false);
  });

  it("a row with a value and no label is one wide cell", () => {
    const { container } = renderBlock([row("", "ใช้ภายในอาคารเท่านั้น")], false);
    const tr = container.querySelector("tbody > tr") as HTMLElement;
    expect(tr.querySelector("th")).toBeNull();
    const td = tr.querySelector("td") as HTMLElement;
    expect(td.getAttribute("colspan")).toBe("2");
    expect(td.textContent).toBe("ใช้ภายในอาคารเท่านั้น");
    expect(td.className).toBe("px-4 py-2.5 align-top text-gray-900 wrap-break-word");
  });

  it("a heading is one wide orange header cell", () => {
    const { container } = renderBlock([heading("ข้อมูลทั่วไป"), row("รุ่น", "PR224")], false);
    const th = container.querySelector("tbody > tr:first-child > th") as HTMLElement;
    expect(th.getAttribute("scope")).toBe("colgroup");
    expect(th.getAttribute("colspan")).toBe("2");
    expect(th.textContent).toBe("ข้อมูลทั่วไป");
    expect(th.className).toBe("bg-orange-50 px-4 py-2 text-left font-bold text-orange-800");
    expect(container.querySelector("tbody > tr:first-child > td")).toBeNull();
  });

  it("rows with nothing in them are not drawn, a heading with a blank label neither", () => {
    const { container } = renderBlock(
      [row("a", "1"), row("", ""), row("  ", "  "), heading(""), heading("  "), row("b", "2"), row("", "")],
      false
    );
    const trs = Array.from(container.querySelectorAll("tbody > tr"));
    expect(trs.map((tr) => tr.textContent)).toEqual(["a1", "b2"]);
  });

  it("draws nothing at all when nothing is filled in", () => {
    for (const rows of [undefined, [], [row("", "")], [row("", ""), heading("")]]) {
      const { container } = renderBlock(rows, false);
      expect(container.innerHTML).toBe("");
      cleanup();
    }
  });

  it("shows the texts as TEXT: markup in them is characters, not tags", () => {
    const { container } = renderBlock([row("<b>x</b> & y", "A&D <5 g> <script>alert(1)</script>")], false);
    const th = container.querySelector("th") as HTMLElement;
    const td = container.querySelector("td") as HTMLElement;
    expect(th.textContent).toBe("<b>x</b> & y");
    expect(td.textContent).toBe("A&D <5 g> <script>alert(1)</script>");
    expect(container.querySelector("b")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(th.innerHTML).toBe("&lt;b&gt;x&lt;/b&gt; &amp; y");
  });

  it("has no input and no button: it is only a table", () => {
    const { container } = renderBlock([row("a", "1"), heading("G")], false);
    expect(container.querySelector("input, button, textarea")).toBeNull();
    expect(screen.queryByText("+ เพิ่มแถว")).toBeNull();
    expect(screen.queryByText(/วางในช่องไหนก็ได้/)).toBeNull();
  });

  it("striping starts again after every heading", () => {
    const { container } = renderBlock(
      [row("a"), row("b"), row("c"), heading("G"), row("d"), row("e"), row("f"), heading("H"), row("g"), row("h")],
      false
    );
    const trs = Array.from(container.querySelectorAll("tbody > tr"));
    const striped = trs.map((tr) => tr.className.split(/\s+/).includes("bg-gray-50"));
    // the 2nd row of each group is striped; a heading never is
    expect(striped).toEqual([false, true, false, false, false, true, false, false, false, true]);
  });

  it("with no heading the stripe is every second row, as even: rows would be", () => {
    const { container } = renderBlock([row("a"), row("b"), row("c"), row("d")], false);
    const striped = Array.from(container.querySelectorAll("tbody > tr")).map((tr) => tr.className.split(/\s+/).includes("bg-gray-50"));
    expect(striped).toEqual([false, true, false, true]);
  });

  it("a row that is not drawn does not count for the stripes", () => {
    const { container } = renderBlock([row("a"), row("", ""), row("b"), row("c")], false);
    const striped = Array.from(container.querySelectorAll("tbody > tr")).map((tr) => tr.className.split(/\s+/).includes("bg-gray-50"));
    expect(striped).toEqual([false, true, false]);
  });

  it("never calls onUpdateBlock: a click on the table changes nothing", () => {
    const { onUpdateBlock, container } = renderBlock([row("a", "1")], false);
    fireEvent.click(container.querySelector("td") as HTMLElement);
    expect(onUpdateBlock).not.toHaveBeenCalled();
  });

  it("switching from edit to view and back keeps what was typed (the page holds the rows)", () => {
    const rows = [row("a", "1"), row("b", "2")];
    const onUpdateBlock = vi.fn();
    const { rerender, container } = render(<SpecTableBlock block={specBlock(rows)} editing onUpdateBlock={onUpdateBlock} />);
    expect(container.querySelectorAll("input")).toHaveLength(4);
    rerender(<SpecTableBlock block={specBlock(rows)} editing={false} onUpdateBlock={onUpdateBlock} />);
    expect(container.querySelectorAll("input")).toHaveLength(0);
    expect(within(container).getByText("a")).toBeInTheDocument();
    rerender(<SpecTableBlock block={specBlock(rows)} editing onUpdateBlock={onUpdateBlock} />);
    expect(labelInput(2).value).toBe("b");
  });
});
