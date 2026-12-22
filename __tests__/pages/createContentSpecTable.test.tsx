/**
 * /create-content — the spec table block, "📋 ตารางสเปก" (editor step 4.1).
 *
 * The page draws its blocks with the same list as /showcase/[id], so the table is the same one: an input
 * pair per row, ▲ ▼ ✕, "+ เพิ่มแถว", a paste from Excel. Adding one — from the start panel, from the bar under
 * the blocks or from a "+ เพิ่มตรงนี้" row — puts it where it was asked for; typing makes the page unsaved;
 * เผยแพร่เนื้อหา posts `specRows`; ดูตัวอย่าง shows the table as a visitor will see it.
 */
import { render, screen, fireEvent, waitFor, cleanup, configure, within } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

const nav = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => nav.router,
  usePathname: () => "/create-content",
  useSearchParams: () => new URLSearchParams("productId=p1"),
}));
vi.mock("@/app/context/AuthContext", () => ({
  useAuth: () => ({ isLoggedIn: true, isLoading: false }),
}));
// The rich-text editor (Quill) is not what is being tested here: an input.
vi.mock("@/app/components/RichTextEditor", () => ({
  default: ({ value, onChange, placeholder }: { value: string; onChange: (h: string) => void; placeholder?: string }) => (
    <input data-testid={`rich:${placeholder}`} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));

import CreateContent from "@/app/create-content/page";
import type { SpecRow } from "@/app/lib/types";

const TITLE = "rich:พิมพ์หัวข้อ...";
const BLOCK = "rich:พิมพ์ข้อความของคุณที่นี่...";
const CLEAN = "ยังไม่มีการแก้ไข";
const DIRTY = "มีการแก้ไขที่ยังไม่ได้บันทึก";

type Posted = { blocks: Array<Record<string, unknown>> };
let posts: Posted[];

function stubFetch() {
  const reply = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as unknown as Response;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/contents" && init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        return reply({});
      }
      if (url === "/api/products") return reply([{ id: "p1", categoryId: 1, title_th: "ก", title_en: "Scale A", title_zh: "" }]);
      if (url === "/api/products/categories") return reply([{ id: 1, name_th: "ก", name_en: "Scales", name_zh: "" }]);
      return reply([]);
    })
  );
}

const blockIds = () => Array.from(document.querySelectorAll('[id^="block-"]')).map((el) => el.id.slice("block-".length));
const block = (id: string) => document.getElementById(`block-${id}`) as HTMLElement;
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const paste = (el: HTMLElement, text: string) => fireEvent.paste(el, { clipboardData: { getData: () => text } });
const labelOf = (id: string, n: number) => within(block(id)).getByLabelText(`หัวข้อแถวที่ ${n}`) as HTMLInputElement;
const valueOf = (id: string, n: number) => within(block(id)).getByLabelText(`ค่าแถวที่ ${n}`) as HTMLInputElement;
const barState = () => screen.getByRole("status").textContent;
const endBar = () => screen.getByText("เพิ่มบล็อกท้ายหน้า").parentElement as HTMLElement;
const startPanel = () => screen.getByRole("heading", { name: "เริ่มสร้างหน้านี้" }).parentElement as HTMLElement;
const pills = () => screen.getAllByRole("button", { name: "+ เพิ่มตรงนี้" });
const inserter = () => screen.getByRole("group", { name: "เพิ่มบล็อกตรงนี้" });
const publishButton = () => screen.getByRole("button", { name: "เผยแพร่เนื้อหา" });
const contents = () => screen.getAllByTestId(BLOCK).map((editor) => (editor as HTMLInputElement).value);

async function addText(text?: string) {
  fireEvent.click(screen.getByRole("button", { name: /เพิ่มบล็อกข้อความ/ }));
  const editors = await screen.findAllByTestId(BLOCK);
  const editor = editors[editors.length - 1] as HTMLInputElement;
  if (text !== undefined) type(editor, text);
}

/** A page with a title and ONE spec table (from the start panel), its id. */
function pageWithTable() {
  render(<CreateContent />);
  type(screen.getByTestId(TITLE), "หัวข้อ");
  fireEvent.click(within(startPanel()).getByRole("button", { name: /เพิ่มตารางสเปก/ }));
  expect(blockIds()).toHaveLength(1);
  return blockIds()[0];
}

async function publish() {
  fireEvent.click(publishButton());
  await waitFor(() => expect(posts).toHaveLength(1));
  return posts[0];
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  posts = [];
  nav.router.push.mockReset();
  window.history.replaceState(null, "", "/create-content");
  vi.stubGlobal("createImageBitmap", undefined);
  stubFetch();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

describe("create-content — adding a spec table", () => {
  it("the start panel has the button, with its icon and its one line", () => {
    render(<CreateContent />);
    const button = within(startPanel()).getByRole("button", { name: /เพิ่มตารางสเปก/ });
    expect(within(button).getByText("📋")).toBeInTheDocument();
    expect(within(button).getByText("หัวข้อกับค่า 2 ช่อง วางจาก Excel ได้")).toBeInTheDocument();
  });

  it("from the start panel: a block with three empty rows, and the panel gives way to the bar", () => {
    render(<CreateContent />);
    fireEvent.click(within(startPanel()).getByRole("button", { name: /เพิ่มตารางสเปก/ }));
    const [id] = blockIds();
    expect(within(block(id)).getByText("📋 ตารางสเปก")).toBeInTheDocument();
    expect(within(block(id)).getAllByRole("textbox")).toHaveLength(6);
    expect(screen.queryByRole("heading", { name: "เริ่มสร้างหน้านี้" })).toBeNull();
    expect(screen.getByRole("button", { name: "📋 เพิ่มตารางสเปก" })).toBeInTheDocument();
    expect(barState()).toBe(DIRTY);
  });

  it("from the bar under the blocks: it goes at the END", async () => {
    render(<CreateContent />);
    await addText("หนึ่ง");
    await addText("สอง");
    const [first, second] = blockIds();
    fireEvent.click(within(endBar()).getByRole("button", { name: "📋 เพิ่มตารางสเปก" }));
    const ids = blockIds();
    expect(ids).toHaveLength(3);
    expect(ids.slice(0, 2)).toEqual([first, second]);
    expect(within(block(ids[2])).getByText("📋 ตารางสเปก")).toBeInTheDocument();
  });

  it("from '+ เพิ่มตรงนี้' above the 2nd of 3 blocks: it goes right before it", async () => {
    render(<CreateContent />);
    await addText("หนึ่ง");
    await addText("สอง");
    await addText("สาม");
    const [one, two, three] = blockIds();
    fireEvent.click(pills()[1]);
    fireEvent.click(within(inserter()).getByRole("button", { name: "📋 เพิ่มตารางสเปก" }));
    const ids = blockIds();
    expect(ids).toHaveLength(4);
    expect([ids[0], ids[2], ids[3]]).toEqual([one, two, three]);
    expect(within(block(ids[1])).getByText("📋 ตารางสเปก")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "เพิ่มบล็อกตรงนี้" })).toBeNull(); // closed by the choice
    expect(contents()).toEqual(["หนึ่ง", "สอง", "สาม"]);
  });

  it("from the row above the FIRST block: it is the very first", async () => {
    render(<CreateContent />);
    await addText("หนึ่ง");
    const [one] = blockIds();
    fireEvent.click(pills()[0]);
    fireEvent.click(within(inserter()).getByRole("button", { name: "📋 เพิ่มตารางสเปก" }));
    expect(blockIds()[1]).toBe(one);
    expect(within(block(blockIds()[0])).getByText("📋 ตารางสเปก")).toBeInTheDocument();
  });

  it("the page scrolls to the new block", async () => {
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this);
    });
    pageWithTable();
    await waitFor(() => expect(scrolled.map((el) => el.id)).toContain(`block-${blockIds()[0]}`));
  });
});

describe("create-content — typing in a spec table", () => {
  it("a table that is only added is an edit (the page was empty): the bar says so", () => {
    pageWithTable();
    expect(barState()).toBe(DIRTY);
  });

  it("typing keeps it an edit, and nothing is posted until เผยแพร่เนื้อหา", async () => {
    const id = pageWithTable();
    type(labelOf(id, 1), "พิกัดน้ำหนัก");
    type(valueOf(id, 1), "220 g");
    expect(barState()).toBe(DIRTY);
    expect(labelOf(id, 1).value).toBe("พิกัดน้ำหนัก");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(posts).toHaveLength(0);
  });

  it("เผยแพร่เนื้อหา posts the rows as typed, in the block, with the three starting rows kept", async () => {
    const id = pageWithTable();
    type(labelOf(id, 1), "พิกัดน้ำหนัก");
    type(valueOf(id, 1), "220 g");
    type(labelOf(id, 2), "ความละเอียด");
    type(valueOf(id, 2), "0.001 g");
    const body = await publish();
    expect(body.blocks).toHaveLength(1);
    expect(body.blocks[0]).toEqual({
      id,
      type: "spec-table",
      specRows: [
        { label: "พิกัดน้ำหนัก", value: "220 g" },
        { label: "ความละเอียด", value: "0.001 g" },
        { label: "", value: "" },
      ],
    });
  });

  it("the buttons of a table are edits too: ▼, + เพิ่มหัวข้อกลุ่ม and ✕ are in what is posted", async () => {
    const id = pageWithTable();
    type(labelOf(id, 1), "A");
    type(labelOf(id, 2), "B");
    fireEvent.click(within(block(id)).getByRole("button", { name: "เลื่อนแถวที่ 1 ลง" })); // [B, A, ""]
    fireEvent.click(within(block(id)).getByRole("button", { name: "ลบแถวที่ 3" })); // [B, A]
    fireEvent.click(within(block(id)).getByRole("button", { name: "+ เพิ่มหัวข้อกลุ่ม" }));
    type(within(block(id)).getByLabelText("หัวข้อกลุ่มแถวที่ 3"), "ข้อมูลทั่วไป");
    const body = await publish();
    expect(body.blocks[0].specRows).toEqual([
      { label: "B", value: "" },
      { label: "A", value: "" },
      { label: "ข้อมูลทั่วไป", value: "", heading: true },
    ]);
  });

  it("several rows pasted from Excel are posted as rows", async () => {
    const id = pageWithTable();
    // The first row is empty, so the paste replaces it; the two empty rows after it stay.
    expect(paste(labelOf(id, 1), "รุ่น\tPR224\r\nพิกัด\t220 g\r\n")).toBe(false);
    expect(labelOf(id, 2).value).toBe("พิกัด");
    const body = await publish();
    expect((body.blocks[0].specRows as SpecRow[]).slice(0, 2)).toEqual([
      { label: "รุ่น", value: "PR224" },
      { label: "พิกัด", value: "220 g" },
    ]);
    expect(body.blocks[0].specRows).toHaveLength(4);
  });

  it("a one-cell paste is the browser's, and writes nothing", () => {
    const id = pageWithTable();
    expect(paste(valueOf(id, 1), "220 g")).toBe(true);
    expect(valueOf(id, 1).value).toBe("");
  });
});

describe("create-content — deleting a spec table", () => {
  it("a table with rows in it asks first, saying how many, with no 'takes effect on save' (nothing is saved yet)", async () => {
    const id = pageWithTable();
    type(labelOf(id, 1), "รุ่น");
    type(valueOf(id, 2), "ค่า");
    fireEvent.click(within(block(id)).getByTitle("ลบบล็อกนี้"));
    expect(await screen.findByText("ต้องการลบตารางสเปกนี้ (2 แถว) ใช่ไหม?")).toBeInTheDocument();
    expect(screen.queryByText(/การลบจะมีผลเมื่อกดบันทึก/)).toBeNull();
    expect(blockIds()).toEqual([id]);
  });

  it("an empty one goes at once, and the start panel is back", () => {
    const id = pageWithTable();
    fireEvent.click(within(block(id)).getByTitle("ลบบล็อกนี้"));
    expect(screen.queryByText(/^ต้องการลบ/)).toBeNull();
    expect(blockIds()).toEqual([]);
    expect(screen.getByRole("heading", { name: "เริ่มสร้างหน้านี้" })).toBeInTheDocument();
  });
});

describe("create-content — ดูตัวอย่าง shows the table", () => {
  it("as a visitor will see it, from what is typed now, and posts nothing", async () => {
    const id = pageWithTable();
    type(labelOf(id, 1), "<b>รุ่น</b>");
    type(valueOf(id, 1), "A&D <5 g>");
    type(labelOf(id, 2), "พิกัด");
    fireEvent.click(screen.getByRole("button", { name: "ดูตัวอย่าง" }));
    const preview = document.getElementById(`preview-block-${id}`) as HTMLElement;
    expect(preview).not.toBeNull();
    const table = preview.querySelector("table") as HTMLElement;
    // the empty third row is not drawn, and the text is TEXT
    expect(Array.from(table.querySelectorAll("tr")).map((tr) => tr.textContent)).toEqual(["<b>รุ่น</b>A&D <5 g>", "พิกัด"]);
    expect(table.querySelector("b")).toBeNull();
    expect(preview.querySelector("input")).toBeNull();
    // The editors are still mounted, hidden, with what was typed.
    expect(block(id).closest("[hidden]")).not.toBeNull();
    expect(labelOf(id, 1).value).toBe("<b>รุ่น</b>");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(posts).toHaveLength(0);
  });

  it("a table with nothing typed in it is not drawn in the preview at all (no table, no empty wrapper)", () => {
    const id = pageWithTable();
    fireEvent.click(screen.getByRole("button", { name: "ดูตัวอย่าง" }));
    expect(document.getElementById(`preview-block-${id}`)).toBeNull();
    expect(screen.getByTestId("editor-preview").querySelector("table")).toBeNull();
  });
});

describe("create-content — a fresh page stays clean", () => {
  it("with no block there is nothing to save", () => {
    render(<CreateContent />);
    expect(barState()).toBe(CLEAN);
  });
});
