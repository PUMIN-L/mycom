/**
 * /showcase/[id] editor — the spec table block, "📋 ตารางสเปก" (editor step 4.1), through the whole page.
 *
 *  - A visitor sees the table of the rows; the editor sees an input pair per row.
 *  - Adding one — from the bar under the blocks or from a "+ เพิ่มตรงนี้" row — puts it where it was asked for
 *    and is an edit like any other (the bar says so, nothing is sent until บันทึก).
 *  - Typing in a row, moving it, adding one or pasting several from Excel are edits; the one PUT of บันทึก
 *    carries `specRows`. A page opened and left alone is clean, whatever the table holds.
 *  - ดูตัวอย่าง shows the table as a visitor will see it.
 */
import { screen, fireEvent, waitFor, cleanup, configure, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

const nav = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => nav.router,
  usePathname: () => "/showcase/c1",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true }),
}));
vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: "th", setLang: vi.fn() }),
  useT: () => (o: { th: string } | undefined) => o?.th ?? "",
}));
vi.mock("@/app/components/Navbar", () => ({ default: () => null }));
vi.mock("@/app/components/Footer", () => ({ default: () => null }));
vi.mock("@/app/components/RichTextEditor", async () => (await import("../helpers/showcaseEditorPage")).richTextEditorMock);

import {
  barState,
  block,
  blockOrder,
  cancelButton,
  deleteBlock,
  enterEditMode,
  renderShowcaseEditor,
  saveButton,
  settle,
} from "../helpers/showcaseEditorPage";
import type { ContentBlock, SpecRow } from "@/app/lib/types";

const CLEAN = "ยังไม่มีการแก้ไข";
const DIRTY = "มีการแก้ไขที่ยังไม่ได้บันทึก";

const ROWS: SpecRow[] = [
  { label: "ข้อมูลทั่วไป", value: "", heading: true },
  { label: "พิกัดน้ำหนัก", value: "220 g" },
  { label: "ความละเอียด", value: "0.001 g" },
];
/** A saved page: text, the spec table, text. */
const PAGE = (): ContentBlock[] =>
  [
    { id: "t1", type: "text", content: "<p>ข้อความแรก</p>" },
    { id: "sp1", type: "spec-table", specRows: ROWS.map((r) => ({ ...r })) },
    { id: "t2", type: "text", content: "<p>ข้อความท้าย</p>" },
  ] as ContentBlock[];

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  nav.router.push.mockReset();
  nav.router.refresh.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const labelOf = (id: string, n: number) => within(block(id)).getByLabelText(`หัวข้อแถวที่ ${n}`) as HTMLInputElement;
const valueOf = (id: string, n: number) => within(block(id)).getByLabelText(`ค่าแถวที่ ${n}`) as HTMLInputElement;
const headingOf = (id: string, n: number) => within(block(id)).getByLabelText(`หัวข้อกลุ่มแถวที่ ${n}`) as HTMLInputElement;
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const paste = (el: HTMLElement, text: string) => fireEvent.paste(el, { clipboardData: { getData: () => text } });
const endBar = () => screen.getByText("เพิ่มบล็อกท้ายหน้า").parentElement as HTMLElement;
const pills = () => screen.getAllByRole("button", { name: "+ เพิ่มตรงนี้" });
const savedSpec = (page: ReturnType<typeof renderShowcaseEditor>, id = "sp1") => page.calls.puts[0].blocks.find((b) => b.id === id)!;

describe("a visitor sees the table", () => {
  it("the rows as a table, the heading as one wide cell", async () => {
    renderShowcaseEditor({ blocks: PAGE() });
    await screen.findByRole("button", { name: /แก้ไข$/ });
    const table = block("sp1").querySelector("table") as HTMLElement;
    expect(table).not.toBeNull();
    const trs = Array.from(table.querySelectorAll("tr"));
    expect(trs.map((tr) => tr.textContent)).toEqual(["ข้อมูลทั่วไป", "พิกัดน้ำหนัก220 g", "ความละเอียด0.001 g"]);
    expect(table.querySelector("th[scope='colgroup']")?.getAttribute("colspan")).toBe("2");
    expect(block("sp1").querySelector("input")).toBeNull();
  });

  it("a table with nothing filled in is not drawn at all: no table, and no empty block in its place", async () => {
    renderShowcaseEditor({ blocks: [{ id: "sp1", type: "spec-table", specRows: [{ label: "", value: "" }] } as ContentBlock] });
    await screen.findByRole("button", { name: /แก้ไข$/ });
    expect(block("sp1")).toBeNull();
    expect(document.querySelector("table")).toBeNull();
    expect(blockOrder()).toEqual([]);
  });
});

describe("a table that is opened and left alone", () => {
  it("is clean: the bar says nothing changed, and the rows are in the inputs", async () => {
    const page = renderShowcaseEditor({ blocks: PAGE() });
    await enterEditMode();
    expect(barState()).toBe(CLEAN);
    expect(headingOf("sp1", 1).value).toBe("ข้อมูลทั่วไป");
    expect(labelOf("sp1", 2).value).toBe("พิกัดน้ำหนัก");
    expect(valueOf("sp1", 3).value).toBe("0.001 g");
    await settle();
    expect(page.calls.puts).toHaveLength(0);
  });

  it("a saved block with no rows at all shows one empty row and the page is still clean", async () => {
    const page = renderShowcaseEditor({ blocks: [{ id: "sp9", type: "spec-table" } as ContentBlock] });
    await enterEditMode();
    expect(labelOf("sp9", 1).value).toBe("");
    expect(valueOf("sp9", 1).value).toBe("");
    expect(barState()).toBe(CLEAN);
    await settle();
    expect(page.calls.puts).toHaveLength(0);
  });
});

describe("typing in a table is an edit", () => {
  it("the bar says so, and nothing is sent until บันทึก", async () => {
    const page = renderShowcaseEditor({ blocks: PAGE() });
    await enterEditMode();
    type(valueOf("sp1", 2), "320 g");
    expect(barState()).toBe(DIRTY);
    await settle();
    expect(page.calls.puts).toHaveLength(0);
  });

  it("typed and put back again, the page is clean again", async () => {
    renderShowcaseEditor({ blocks: PAGE() });
    await enterEditMode();
    type(valueOf("sp1", 2), "320 g");
    expect(barState()).toBe(DIRTY);
    type(valueOf("sp1", 2), "220 g");
    expect(barState()).toBe(CLEAN);
  });

  it("บันทึก sends the rows as typed, in the one PUT, and the other blocks as they were", async () => {
    const page = renderShowcaseEditor({ blocks: PAGE() });
    await enterEditMode();
    type(valueOf("sp1", 2), "320 g");
    type(headingOf("sp1", 1), "ข้อมูลหลัก");
    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    expect(savedSpec(page).type).toBe("spec-table");
    expect(savedSpec(page).specRows).toEqual([
      { label: "ข้อมูลหลัก", value: "", heading: true },
      { label: "พิกัดน้ำหนัก", value: "320 g" },
      { label: "ความละเอียด", value: "0.001 g" },
    ]);
    expect(page.calls.puts[0].blocks.map((b) => b.id)).toEqual(["t1", "sp1", "t2"]);
    await settle();
  });

  it("after บันทึก a visitor's page shows the table from the row the server sent back", async () => {
    const page = renderShowcaseEditor({ blocks: PAGE() });
    await enterEditMode();
    type(valueOf("sp1", 3), "0.01 g");
    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull()); // out of edit mode
    const table = block("sp1").querySelector("table") as HTMLElement;
    expect(within(table).getByText("0.01 g")).toBeInTheDocument();
    expect(block("sp1").querySelector("input")).toBeNull();
  });

  it("ยกเลิก (ทิ้งการแก้ไข) puts the rows back as they were saved", async () => {
    renderShowcaseEditor({ blocks: PAGE() });
    await enterEditMode();
    type(valueOf("sp1", 2), "999 g");
    fireEvent.click(cancelButton());
    fireEvent.click(await screen.findByRole("button", { name: "ทิ้งการแก้ไข" }));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(within(block("sp1")).queryByText("999 g")).toBeNull();
    expect(within(block("sp1")).getByText("220 g")).toBeInTheDocument();
    await enterEditMode();
    expect(valueOf("sp1", 2).value).toBe("220 g");
  });
});

describe("the buttons of a row and of the table are edits", () => {
  it("▲ moves a row, and บันทึก sends the new order", async () => {
    const page = renderShowcaseEditor({ blocks: PAGE() });
    await enterEditMode();
    fireEvent.click(within(block("sp1")).getByRole("button", { name: "เลื่อนแถวที่ 3 ขึ้น" }));
    expect(barState()).toBe(DIRTY);
    expect(labelOf("sp1", 2).value).toBe("ความละเอียด");
    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    expect((savedSpec(page).specRows as SpecRow[]).map((r) => r.label)).toEqual(["ข้อมูลทั่วไป", "ความละเอียด", "พิกัดน้ำหนัก"]);
    await settle();
  });

  it("✕ takes a row off at once (no question), and บันทึก sends the rest", async () => {
    const page = renderShowcaseEditor({ blocks: PAGE() });
    await enterEditMode();
    fireEvent.click(within(block("sp1")).getByRole("button", { name: "ลบแถวที่ 2" }));
    expect(screen.queryByText(/^ต้องการลบ/)).toBeNull();
    expect(barState()).toBe(DIRTY);
    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    expect((savedSpec(page).specRows as SpecRow[]).map((r) => r.label)).toEqual(["ข้อมูลทั่วไป", "ความละเอียด"]);
    await settle();
  });

  it("+ เพิ่มแถว adds an empty row with the cursor in it; typing there is saved", async () => {
    const page = renderShowcaseEditor({ blocks: PAGE() });
    await enterEditMode();
    fireEvent.click(within(block("sp1")).getByRole("button", { name: "+ เพิ่มแถว" }));
    expect(document.activeElement).toBe(labelOf("sp1", 4));
    type(labelOf("sp1", 4), "ขนาดจาน");
    type(valueOf("sp1", 4), "Ø 120 mm");
    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    expect((savedSpec(page).specRows as SpecRow[])[3]).toEqual({ label: "ขนาดจาน", value: "Ø 120 mm" });
    await settle();
  });

  it("+ เพิ่มหัวข้อกลุ่ม adds a heading; it is saved as one", async () => {
    const page = renderShowcaseEditor({ blocks: PAGE() });
    await enterEditMode();
    fireEvent.click(within(block("sp1")).getByRole("button", { name: "+ เพิ่มหัวข้อกลุ่ม" }));
    expect(document.activeElement).toBe(headingOf("sp1", 4));
    type(headingOf("sp1", 4), "ขนาด");
    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    expect((savedSpec(page).specRows as SpecRow[])[3]).toEqual({ label: "ขนาด", value: "", heading: true });
    await settle();
  });

  it("several rows pasted from Excel into the empty row become rows, and are saved", async () => {
    const page = renderShowcaseEditor({ blocks: [{ id: "sp1", type: "spec-table" } as ContentBlock] });
    await enterEditMode();
    expect(paste(labelOf("sp1", 1), "พิกัดน้ำหนัก\t220 g\r\nความละเอียด\t0.001 g\r\nรุ่น\tPR224\r\n")).toBe(false);
    expect(barState()).toBe(DIRTY);
    expect(labelOf("sp1", 3).value).toBe("รุ่น");
    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    expect(savedSpec(page).specRows).toEqual([
      { label: "พิกัดน้ำหนัก", value: "220 g" },
      { label: "ความละเอียด", value: "0.001 g" },
      { label: "รุ่น", value: "PR224" },
    ]);
    await settle();
  });
});

describe("adding a spec table", () => {
  it("from the bar under the blocks: it goes last, with three empty rows, and the page is dirty", async () => {
    const page = renderShowcaseEditor({ blocks: PAGE() });
    await enterEditMode();
    fireEvent.click(within(endBar()).getByRole("button", { name: "📋 เพิ่มตารางสเปก" }));
    await waitFor(() => expect(blockOrder()).toHaveLength(4));
    const order = blockOrder();
    expect(order.slice(0, 3)).toEqual(["t1", "sp1", "t2"]);
    const added = order[3];
    expect(within(block(added)).getByText("📋 ตารางสเปก")).toBeInTheDocument();
    expect(within(block(added)).getAllByRole("textbox")).toHaveLength(6);
    expect(barState()).toBe(DIRTY);

    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    expect(page.calls.puts[0].blocks[3]).toEqual({
      id: added,
      type: "spec-table",
      specRows: [
        { label: "", value: "" },
        { label: "", value: "" },
        { label: "", value: "" },
      ],
    });
    await settle();
  });

  it("from '+ เพิ่มตรงนี้' above the 2nd block: it goes right before it", async () => {
    renderShowcaseEditor({ blocks: PAGE() });
    await enterEditMode();
    fireEvent.click(pills()[1]); // above sp1
    fireEvent.click(within(screen.getByRole("group", { name: "เพิ่มบล็อกตรงนี้" })).getByRole("button", { name: "📋 เพิ่มตารางสเปก" }));
    await waitFor(() => expect(blockOrder()).toHaveLength(4));
    const order = blockOrder();
    expect([order[0], order[2], order[3]]).toEqual(["t1", "sp1", "t2"]);
    expect(within(block(order[1])).getByText("📋 ตารางสเปก")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "เพิ่มบล็อกตรงนี้" })).toBeNull(); // closed by the choice
    expect(barState()).toBe(DIRTY);
  });

  it("from the start panel of an empty page", async () => {
    renderShowcaseEditor({ blocks: [] });
    fireEvent.click(await screen.findByRole("button", { name: /แก้ไข$/ }));
    await screen.findByRole("status");
    const panel = screen.getByRole("heading", { name: "เริ่มสร้างหน้านี้" }).parentElement as HTMLElement;
    fireEvent.click(within(panel).getByRole("button", { name: /เพิ่มตารางสเปก/ }));
    expect(blockOrder()).toHaveLength(1);
    expect(within(block(blockOrder()[0])).getAllByRole("textbox")).toHaveLength(6);
  });

  it("the page scrolls to the new block, as it does for any block it adds", async () => {
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this);
    });
    renderShowcaseEditor({ blocks: PAGE() });
    await enterEditMode();
    fireEvent.click(within(endBar()).getByRole("button", { name: "📋 เพิ่มตารางสเปก" }));
    await waitFor(() => expect(blockOrder()).toHaveLength(4));
    await waitFor(() => expect(scrolled.map((el) => el.id)).toContain(`block-${blockOrder()[3]}`));
  });
});

describe("deleting a spec table", () => {
  it("one with rows in it asks first, saying how many rows go, and that the delete takes effect on save", async () => {
    renderShowcaseEditor({ blocks: PAGE() });
    await enterEditMode();
    fireEvent.click(within(block("sp1")).getByTitle("ลบบล็อกนี้"));
    expect(await screen.findByText("ต้องการลบตารางสเปกนี้ (3 แถว) ใช่ไหม? การลบจะมีผลเมื่อกดบันทึก")).toBeInTheDocument();
  });

  it("ลบ in the question removes it", async () => {
    renderShowcaseEditor({ blocks: PAGE() });
    await enterEditMode();
    await deleteBlock(1);
    await waitFor(() => expect(blockOrder()).toEqual(["t1", "t2"]));
  });

  it("one just added (all rows empty) goes at once", async () => {
    renderShowcaseEditor({ blocks: PAGE() });
    await enterEditMode();
    fireEvent.click(within(endBar()).getByRole("button", { name: "📋 เพิ่มตารางสเปก" }));
    await waitFor(() => expect(blockOrder()).toHaveLength(4));
    const added = blockOrder()[3];
    fireEvent.click(within(block(added)).getByTitle("ลบบล็อกนี้"));
    expect(screen.queryByText(/^ต้องการลบ/)).toBeNull();
    expect(blockOrder()).toEqual(["t1", "sp1", "t2"]);
  });
});

describe("ดูตัวอย่าง shows the table", () => {
  it("as a visitor will see it, from what is typed now, with nothing sent", async () => {
    const page = renderShowcaseEditor({ blocks: PAGE() });
    await enterEditMode();
    type(valueOf("sp1", 2), "320 g <ใหม่>");
    fireEvent.click(screen.getByRole("button", { name: "ดูตัวอย่าง" }));
    const preview = document.getElementById("preview-block-sp1") as HTMLElement;
    expect(preview).not.toBeNull();
    const table = preview.querySelector("table") as HTMLElement;
    expect(Array.from(table.querySelectorAll("tr")).map((tr) => tr.textContent)).toEqual([
      "ข้อมูลทั่วไป",
      "พิกัดน้ำหนัก320 g <ใหม่>",
      "ความละเอียด0.001 g",
    ]);
    expect(preview.querySelector("input")).toBeNull();
    // The editors are still there, hidden, with the same rows.
    expect(block("sp1").closest("[hidden]")).not.toBeNull();
    expect(valueOf("sp1", 2).value).toBe("320 g <ใหม่>");
    await settle();
    expect(page.calls.puts).toHaveLength(0);
  });

  it("a table added and not yet filled in is not in the preview at all (no table, no empty block)", async () => {
    renderShowcaseEditor({ blocks: PAGE() });
    await enterEditMode();
    fireEvent.click(within(endBar()).getByRole("button", { name: "📋 เพิ่มตารางสเปก" }));
    await waitFor(() => expect(blockOrder()).toHaveLength(4));
    fireEvent.click(screen.getByRole("button", { name: "ดูตัวอย่าง" }));
    const previews = Array.from(document.querySelectorAll('[id^="preview-block-"]'));
    // The three blocks of the page; the new table has nothing a visitor would see, so it is not drawn.
    expect(previews).toHaveLength(3);
    expect(previews.map((el) => el.id)).toEqual(blockOrder().slice(0, 3).map((id) => `preview-block-${id}`));
    // (the only table in the preview is the page's own, sp1)
    expect(document.querySelectorAll('[data-testid="editor-preview"] table')).toHaveLength(1);
  });
});
