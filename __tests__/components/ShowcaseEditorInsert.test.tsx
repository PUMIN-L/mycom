/**
 * /showcase/[id] in edit mode — adding a block at a PLACE, not only at the end.
 *
 *  - Every block has a "+ เพิ่มตรงนี้" row above it. A block chosen there goes right
 *    BEFORE that block (a picture too: the file picker opens as before and the uploaded
 *    picture's block goes to that place). Nothing is saved by it: "บันทึก" sends the
 *    blocks in the order on the screen.
 *  - The bar that adds to the END of the page is under the blocks now (it used to sit
 *    above them, next to an inserter that adds at the start), under the line
 *    เพิ่มบล็อกท้ายหน้า.
 *  - A picture whose place was deleted while it uploaded lands at the end.
 */
import { screen, fireEvent, waitFor, cleanup, configure, within, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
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
// The editor (Quill) is not what is tested: an input holding the text.
vi.mock("@/app/components/RichTextEditor", () => ({
  default: ({ value, onChange, placeholder }: { value: string; onChange: (html: string) => void; placeholder?: string }) => (
    <input data-testid={`rich:${placeholder}`} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
// The embed watches the screen with an IntersectionObserver, which jsdom does not have.
vi.mock("@/app/components/YoutubeEmbed", () => ({
  default: ({ url }: { url: string }) => <div data-testid="youtube" data-url={url} />,
}));

import {
  blockOrder,
  block,
  cld,
  deleteBlock,
  enterEditMode,
  fileInputs,
  renderShowcaseEditor,
  settle,
  barState,
  upload,
} from "../helpers/showcaseEditorPage";
import type { ContentBlock } from "@/app/lib/types";

const END_LABEL = "เพิ่มบล็อกท้ายหน้า";
const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING;
const PRECEDING = Node.DOCUMENT_POSITION_PRECEDING;

const pills = () => screen.queryAllByRole("button", { name: "+ เพิ่มตรงนี้" });
const pill = (n: number) => pills()[n];
/** The row a pill opened: it holds its own five buttons, so a name is looked for in it, not on the page. */
const inserter = () => screen.getByRole("group", { name: "เพิ่มบล็อกตรงนี้" });
const endBar = () => screen.getByText(END_LABEL).parentElement as HTMLElement;
const save = () => fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));

/** Three text blocks: t1, t2, t3. */
const THREE: ContentBlock[] = [
  { id: "t1", type: "text", content: "<p>หนึ่ง</p>" },
  { id: "t2", type: "text", content: "<p>สอง</p>" },
  { id: "t3", type: "text", content: "<p>สาม</p>" },
] as ContentBlock[];

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("edit mode — the bar that adds to the end is under the blocks", () => {
  it("it comes after the last block, under the line เพิ่มบล็อกท้ายหน้า, with the five buttons", async () => {
    renderShowcaseEditor({ blocks: THREE });
    await enterEditMode();
    const label = screen.getByText(END_LABEL);
    expect(label.className).toContain("text-sm");
    expect(label.className).toContain("text-gray-500");
    expect(label.className).toContain("mb-2");
    expect(block("t3").compareDocumentPosition(label) & FOLLOWING).toBeTruthy();
    const bar = within(endBar()).getByRole("button", { name: "📝 เพิ่มบล็อกข้อความ" });
    expect(label.compareDocumentPosition(bar) & FOLLOWING).toBeTruthy();
    expect(within(endBar()).getAllByRole("button")).toHaveLength(5);
    // …and it is no longer above the first block, next to the orange note.
    expect(bar.compareDocumentPosition(block("t1")) & PRECEDING).toBeTruthy();
    expect(screen.getByText(/โหมดแก้ไข — แก้ไขข้อความในแต่ละบล็อกได้โดยตรง/)).toBeInTheDocument();
    expect(
      screen.getByText(/โหมดแก้ไข — แก้ไขข้อความในแต่ละบล็อกได้โดยตรง/).compareDocumentPosition(block("t1")) & FOLLOWING
    ).toBeTruthy();
  });

  it("a block added from it goes at the end", async () => {
    renderShowcaseEditor({ blocks: THREE });
    await enterEditMode();
    fireEvent.click(within(endBar()).getByRole("button", { name: "📝 เพิ่มบล็อกข้อความ" }));
    await waitFor(() => expect(blockOrder()).toHaveLength(4));
    expect(blockOrder().slice(0, 3)).toEqual(["t1", "t2", "t3"]);
  });

  it("a visitor's page has no line and no bar", async () => {
    renderShowcaseEditor({ blocks: THREE });
    await screen.findByRole("button", { name: /แก้ไข$/ });
    expect(screen.queryByText(END_LABEL)).toBeNull();
    expect(screen.queryByRole("button", { name: "📝 เพิ่มบล็อกข้อความ" })).toBeNull();
    expect(pills()).toHaveLength(0);
    expect(screen.queryByTitle("ตั้งค่าบล็อกนี้")).toBeNull();
  });

  it("with no block there is no bar and no line: the start panel only", async () => {
    renderShowcaseEditor({ blocks: [] });
    fireEvent.click(await screen.findByRole("button", { name: /แก้ไข$/ }));
    await screen.findByRole("status");
    expect(screen.queryByText(END_LABEL)).toBeNull();
    expect(screen.queryByRole("heading", { name: "เริ่มจากเลือกบล็อกแรก" })).not.toBeNull();
    expect(pills()).toHaveLength(0);
  });
});

describe("edit mode — + เพิ่มตรงนี้ puts a block where it was asked for", () => {
  it("each block has one above it, in the page's own order", async () => {
    renderShowcaseEditor({ blocks: THREE });
    await enterEditMode();
    expect(pills()).toHaveLength(3);
    ["t1", "t2", "t3"].forEach((id, i) => {
      expect(pill(i).compareDocumentPosition(block(id)) & FOLLOWING).toBeTruthy();
    });
  });

  it("a text block above the 2nd: it is there, and บันทึก sends the blocks in that order", async () => {
    const page = renderShowcaseEditor({ blocks: THREE });
    await enterEditMode();
    fireEvent.click(pill(1));
    fireEvent.click(within(inserter()).getByRole("button", { name: "📝 เพิ่มบล็อกข้อความ" }));
    await waitFor(() => expect(blockOrder()).toHaveLength(4));
    const order = blockOrder();
    expect([order[0], order[2], order[3]]).toEqual(["t1", "t2", "t3"]);
    expect(screen.queryByRole("group", { name: "เพิ่มบล็อกตรงนี้" })).toBeNull(); // closed by the choice
    expect(barState()).toBe("มีการแก้ไขที่ยังไม่ได้บันทึก");

    save();
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    const sent = page.calls.puts[0].blocks;
    expect(sent.map((b) => b.id)).toEqual(order);
    expect(sent[1].type).toBe("text");
    expect(sent[1].content).toBe("");
    await settle();
  });

  it("above the FIRST block it is the first; each other kind goes where it is asked for too", async () => {
    const page = renderShowcaseEditor({ blocks: THREE });
    await enterEditMode();
    fireEvent.click(pill(0));
    fireEvent.click(within(inserter()).getByRole("button", { name: "📝🖼️ เพิ่มข้อความและรูปภาพ" }));
    await waitFor(() => expect(blockOrder()).toHaveLength(4));
    // the row above the last of the original blocks
    fireEvent.click(pill(3));
    fireEvent.click(within(inserter()).getByRole("button", { name: "🖼️🖼️ เพิ่มแกลลอรี่ (Gallery)" }));
    await waitFor(() => expect(blockOrder()).toHaveLength(5));
    fireEvent.click(pill(2));
    fireEvent.click(within(inserter()).getByRole("button", { name: "▶️ เพิ่มลิงก์ YouTube" }));
    await waitFor(() => expect(blockOrder()).toHaveLength(6));

    save();
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    // [text-image] [t1] [youtube] [t2] [gallery] [t3]
    expect(page.calls.puts[0].blocks.map((b) => b.type)).toEqual(["text-image", "text", "youtube", "text", "gallery", "text"]);
    expect(page.calls.puts[0].blocks.filter((b) => b.type === "text").map((b) => b.id)).toEqual(["t1", "t2", "t3"]);
    await settle();
  });

  it("a PICTURE above block 1 lands first: the file picker opens as before, and what is saved has it first", async () => {
    const page = renderShowcaseEditor({ blocks: THREE });
    await enterEditMode();
    const click = vi.spyOn(fileInputs()[1], "click");
    fireEvent.click(pill(0));
    fireEvent.click(within(inserter()).getByRole("button", { name: "🖼️ เพิ่มรูปภาพ" }));
    expect(click).toHaveBeenCalledTimes(1); // the page's own add-picture input
    expect(screen.queryByRole("group", { name: "เพิ่มบล็อกตรงนี้" })).toBeNull();
    await upload(1);
    await waitFor(() => expect(blockOrder()).toHaveLength(4));
    const order = blockOrder();
    expect(order.slice(1)).toEqual(["t1", "t2", "t3"]);
    expect(block(order[0]).querySelector("img")).not.toBeNull();

    save();
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    expect(page.calls.puts[0].blocks.map((b) => b.type)).toEqual(["image", "text", "text", "text"]);
    expect(page.calls.puts[0].blocks[0].imageUrl).toBe(cld("new1"));
    await settle();
  });

  it("a picture above the 2nd of 3 lands between them", async () => {
    renderShowcaseEditor({ blocks: THREE });
    await enterEditMode();
    fireEvent.click(pill(1));
    fireEvent.click(within(inserter()).getByRole("button", { name: "🖼️ เพิ่มรูปภาพ" }));
    await upload(1);
    await waitFor(() => expect(blockOrder()).toHaveLength(4));
    const order = blockOrder();
    expect([order[0], order[2], order[3]]).toEqual(["t1", "t2", "t3"]);
    expect(block(order[1]).querySelector("img")).not.toBeNull();
    await settle();
  });

  it("a place asked for and never used (the file picker closed without a file) is forgotten: the bar's picture goes to the end", async () => {
    renderShowcaseEditor({ blocks: THREE });
    await enterEditMode();
    fireEvent.click(pill(0));
    fireEvent.click(within(inserter()).getByRole("button", { name: "🖼️ เพิ่มรูปภาพ" }));
    // no file chosen; now the picture button of the bar at the end
    fireEvent.click(within(endBar()).getByRole("button", { name: "🖼️ เพิ่มรูปภาพ" }));
    await upload(1);
    await waitFor(() => expect(blockOrder()).toHaveLength(4));
    const order = blockOrder();
    expect(order.slice(0, 3)).toEqual(["t1", "t2", "t3"]);
    expect(block(order[3]).querySelector("img")).not.toBeNull();
    await settle();
  });

  it("while a picture uploads, the inserter's and the bar's picture buttons both spin and are off", async () => {
    const page = renderShowcaseEditor({ blocks: THREE });
    await enterEditMode();
    page.holdUploads.current = true;
    fireEvent.click(pill(0));
    fireEvent.click(within(inserter()).getByRole("button", { name: "🖼️ เพิ่มรูปภาพ" }));
    await upload(1);
    await waitFor(() => expect(barState()).toBe("กำลังอัปโหลดรูป…"));
    expect(within(endBar()).getByRole("button", { name: "กำลังอัปโหลด..." })).toBeDisabled();
    fireEvent.click(pill(1));
    const busy = within(inserter()).getByRole("button", { name: "กำลังอัปโหลด..." });
    expect(busy).toBeDisabled();
    expect(busy.querySelector("svg.animate-spin")).not.toBeNull();

    page.holdUploads.current = false;
    act(() => page.holdUploads.release());
    await waitFor(() => expect(blockOrder()).toHaveLength(4));
    await settle();
  });

  it("the block the picture was going above is deleted while it uploads: the picture lands at the END", async () => {
    const page = renderShowcaseEditor({ blocks: THREE });
    await enterEditMode();
    page.holdUploads.current = true;
    fireEvent.click(pill(1)); // above t2
    fireEvent.click(within(inserter()).getByRole("button", { name: "🖼️ เพิ่มรูปภาพ" }));
    await upload(1);
    await waitFor(() => expect(barState()).toBe("กำลังอัปโหลดรูป…"));

    await deleteBlock(1); // t2, with its question
    await waitFor(() => expect(blockOrder()).toEqual(["t1", "t3"]));

    page.holdUploads.current = false;
    act(() => page.holdUploads.release());
    await waitFor(() => expect(blockOrder()).toHaveLength(3));
    const order = blockOrder();
    expect(order.slice(0, 2)).toEqual(["t1", "t3"]);
    expect(block(order[2]).querySelector("img")).not.toBeNull();
    await settle();
  });

  it("the picture goes before the block it was asked for, even when other blocks are added meanwhile", async () => {
    const page = renderShowcaseEditor({ blocks: THREE });
    await enterEditMode();
    page.holdUploads.current = true;
    fireEvent.click(pill(1)); // above t2
    fireEvent.click(within(inserter()).getByRole("button", { name: "🖼️ เพิ่มรูปภาพ" }));
    await upload(1);
    await waitFor(() => expect(barState()).toBe("กำลังอัปโหลดรูป…"));
    // While it uploads, a text block goes above t3: the picture's own place stays t2's.
    fireEvent.click(pill(2));
    fireEvent.click(within(inserter()).getByRole("button", { name: "📝 เพิ่มบล็อกข้อความ" }));
    await waitFor(() => expect(blockOrder()).toHaveLength(4));

    page.holdUploads.current = false;
    act(() => page.holdUploads.release());
    await waitFor(() => expect(blockOrder()).toHaveLength(5));
    const order = blockOrder();
    // [t1] [picture] [t2] [text] [t3]
    expect(order[0]).toBe("t1");
    expect(order[2]).toBe("t2");
    expect(order[4]).toBe("t3");
    expect(block(order[1]).querySelector("img")).not.toBeNull();
    expect(block(order[3]).querySelector("img")).toBeNull();
    await settle();
  });
});

describe("edit mode — the ⚙ settings of a block", () => {
  it("are closed to start with, open under the header on ⚙, and the position of a text-and-picture block is saved with บันทึก", async () => {
    const page = renderShowcaseEditor();
    await enterEditMode();
    // savedBlocks(): t1, i1, g1, ti1 (picture on the right), i2
    expect(screen.queryByText("↕ ระยะห่างล่าง")).toBeNull();
    fireEvent.click(within(block("ti1")).getByTitle("ตั้งค่าบล็อกนี้"));
    await within(block("ti1")).findByText("↕ ระยะห่างล่าง");
    fireEvent.click(within(block("ti1")).getByRole("button", { name: "รูปอยู่ซ้าย" }));
    expect(within(block("ti1")).getByRole("button", { name: "รูปอยู่ซ้าย" }).getAttribute("aria-pressed")).toBe("true");

    save();
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    expect(page.calls.puts[0].blocks.find((b) => b.id === "ti1")!.imagePosition).toBe("left");
    await settle();
  });

  it("opening another block's ⚙ closes the first", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    fireEvent.click(within(block("i1")).getByTitle("ตั้งค่าบล็อกนี้"));
    await within(block("i1")).findByText("🔍 ขนาดรูป");
    fireEvent.click(within(block("i2")).getByTitle("ตั้งค่าบล็อกนี้"));
    await within(block("i2")).findByText("🔍 ขนาดรูป");
    expect(within(block("i1")).queryByText("🔍 ขนาดรูป")).toBeNull();
    expect(screen.getAllByText("↕ ระยะห่างล่าง")).toHaveLength(1);
  });

  it("เปลี่ยนรูป of a picture block is there with ⚙ closed, and opens the replace-picture file input", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    const click = vi.spyOn(fileInputs()[0], "click");
    expect(within(block("i1")).getByTitle("ตั้งค่าบล็อกนี้").getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(within(block("i1")).getByText("🔄 เปลี่ยนรูป"));
    expect(click).toHaveBeenCalledTimes(1);
    await settle();
  });
});
