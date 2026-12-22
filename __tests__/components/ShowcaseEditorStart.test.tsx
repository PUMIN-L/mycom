/**
 * /showcase/[id] in edit mode — the start panel, the delete question, the starting
 * values of a new block and the shorter title box.
 *
 *  - A page with no block shows the start panel (six large buttons that say what each
 *    kind of block is for) in place of the row of small buttons over "ไม่มีบล็อกใดแล้ว".
 *  - ✕ on a block with nothing in it removes it at once; a block with something asks,
 *    in words that say WHAT goes, and that the delete takes effect when the admin saves.
 *  - A new block starts from newBlocks (nothing in the text, not "Edit this text").
 *  - The title's editor is `compact`; the editors of the blocks are not.
 */
import { screen, fireEvent, waitFor, cleanup, configure, within } from "@testing-library/react";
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
// The editor (Quill) is not what is tested: an input that says which props it got.
vi.mock("@/app/components/RichTextEditor", () => ({
  default: ({
    value,
    onChange,
    placeholder,
    contentTools,
    compact,
  }: {
    value: string;
    onChange: (html: string) => void;
    placeholder?: string;
    contentTools?: boolean;
    compact?: boolean;
  }) => (
    <input
      data-testid={`rich:${placeholder}`}
      data-content-tools={contentTools ? "yes" : "no"}
      data-compact={compact ? "yes" : "no"}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));
// The embed watches the screen with an IntersectionObserver, which jsdom does not have.
vi.mock("@/app/components/YoutubeEmbed", () => ({
  default: ({ url }: { url: string }) => <div data-testid="youtube" data-url={url} />,
}));

import {
  BLOCK_EDITOR,
  TITLE_EDITOR,
  blockOrder,
  enterEditMode,
  renderShowcaseEditor,
  toastText,
  settle,
} from "../helpers/showcaseEditorPage";
import { newSpecTableBlock, newTextBlock, newTextImageBlock } from "@/app/components/contentBlocks/newBlocks";
import type { ContentBlock } from "@/app/lib/types";

const START = "เริ่มสร้างหน้านี้";
const TAIL = " การลบจะมีผลเมื่อกดบันทึก";
const PHOTO = "https://res.cloudinary.com/demo/image/upload/v1/mycom/a.jpg";

const startPanel = () => screen.queryByRole("heading", { name: START })?.parentElement ?? null;
const bar = () => screen.queryByRole("button", { name: "📝 เพิ่มบล็อกข้อความ" });
const question = () => screen.queryByText(/^ต้องการลบ/);
const pickPanel = (name: RegExp) => fireEvent.click(within(startPanel()!).getByRole("button", { name }));

/** Edit mode of a page that has no block: there is no ▲ ▼ to wait for. */
async function enterEmptyEditMode() {
  fireEvent.click(await screen.findByRole("button", { name: /แก้ไข$/ }));
  await screen.findByRole("status");
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("edit mode with no block — the start panel", () => {
  it("a visitor's page with no block still says ไม่มีบล็อกใดแล้ว", async () => {
    renderShowcaseEditor({ blocks: [] });
    await screen.findByRole("button", { name: /แก้ไข$/ });
    expect(screen.getByText("ไม่มีบล็อกใดแล้ว")).toBeInTheDocument();
    expect(startPanel()).toBeNull();
  });

  it("the editor shows the panel (the template card and the six buttons) and neither the add bar nor the old empty sentence; the banner stays", async () => {
    renderShowcaseEditor({ blocks: [] });
    await enterEmptyEditMode();
    const panel = startPanel()!;
    expect(panel).not.toBeNull();
    expect(within(panel).getAllByRole("button")).toHaveLength(7);
    expect(bar()).toBeNull();
    expect(screen.queryByText("ไม่มีบล็อกใดแล้ว")).toBeNull();
    expect(screen.getByText(/โหมดแก้ไข — แก้ไขข้อความในแต่ละบล็อกได้โดยตรง/)).toBeInTheDocument();
  });

  it("a panel button adds its block, and the add bar takes the panel's place", async () => {
    renderShowcaseEditor({ blocks: [] });
    await enterEmptyEditMode();
    pickPanel(/เพิ่มบล็อกข้อความ/);
    expect(blockOrder()).toHaveLength(1);
    expect(startPanel()).toBeNull();
    expect(bar()).not.toBeNull();
    expect(screen.getByRole("status").textContent).toBe("มีการแก้ไขที่ยังไม่ได้บันทึก");
  });

  it("deleting the last block (an empty one: at once) brings the panel back", async () => {
    renderShowcaseEditor({ blocks: [] });
    await enterEmptyEditMode();
    pickPanel(/เพิ่มบล็อกข้อความ/);
    fireEvent.click(screen.getByTitle("ลบบล็อกนี้"));
    expect(blockOrder()).toEqual([]);
    expect(startPanel()).not.toBeNull();
    expect(bar()).toBeNull();
  });

  it("deleting the last block after its question brings it back too", async () => {
    renderShowcaseEditor({ blocks: [{ id: "t1", type: "text", content: "<p>ข้อความ</p>" } as ContentBlock] });
    await enterEditMode();
    expect(startPanel()).toBeNull();
    expect(bar()).not.toBeNull();
    fireEvent.click(screen.getByTitle("ลบบล็อกนี้"));
    const asked = await screen.findByText(/^ต้องการลบ/);
    fireEvent.click(within(asked.parentElement!).getByRole("button", { name: "ลบ" }));
    await waitFor(() => expect(blockOrder()).toEqual([]));
    expect(startPanel()).not.toBeNull();
    expect(bar()).toBeNull();
  });

  it("with a block the editor is as it was: the add bar, no panel", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    expect(startPanel()).toBeNull();
    expect(bar()).not.toBeNull();
  });
});

describe("edit mode — the question before a delete", () => {
  /** Press ✕ on the block with this id and read the question; ยกเลิก closes it. */
  async function askedAbout(id: string): Promise<string> {
    fireEvent.click(within(document.getElementById(`block-${id}`) as HTMLElement).getByTitle("ลบบล็อกนี้"));
    const asked = await screen.findByText(/^ต้องการลบ/);
    const text = asked.textContent ?? "";
    fireEvent.click(within(asked.parentElement!).getByRole("button", { name: "ยกเลิก" }));
    expect(question()).toBeNull();
    return text;
  }

  it("says what goes, for every kind of block, and that the delete takes effect on save", async () => {
    renderShowcaseEditor({
      blocks: [
        { id: "t1", type: "text", content: "<p>ข้อความ</p>" },
        { id: "i1", type: "image", imageUrl: PHOTO },
        { id: "ti1", type: "text-image", content: "<p>ข้อความ</p>", imageUrl: "", imagePosition: "right" },
        { id: "g1", type: "gallery", imageUrls: [PHOTO, PHOTO, PHOTO], selectedImageIndex: 0 },
        { id: "y1", type: "youtube", youtubeUrl: "https://youtu.be/dQw4w9WgXcQ" },
        {
          id: "sp1",
          type: "spec-table",
          specRows: [
            { label: "รุ่น", value: "PR224" },
            { label: "", value: "" },
            { label: "พิกัด", value: "220 g" },
          ],
        },
      ] as ContentBlock[],
    });
    await enterEditMode();

    expect(await askedAbout("t1")).toBe("ต้องการลบบล็อกข้อความนี้ใช่ไหม?" + TAIL);
    expect(await askedAbout("i1")).toBe("ต้องการลบรูปภาพนี้ใช่ไหม?" + TAIL);
    expect(await askedAbout("ti1")).toBe("ต้องการลบบล็อกข้อความและรูปภาพนี้ใช่ไหม?" + TAIL);
    expect(await askedAbout("g1")).toBe("ต้องการลบแกลเลอรีนี้ (3 รูป) ใช่ไหม?" + TAIL);
    expect(await askedAbout("y1")).toBe("ต้องการลบวิดีโอ YouTube นี้ใช่ไหม?" + TAIL);
    expect(await askedAbout("sp1")).toBe("ต้องการลบตารางสเปกนี้ (2 แถว) ใช่ไหม?" + TAIL);
    // ยกเลิก in every one of them deleted nothing.
    expect(blockOrder()).toEqual(["t1", "i1", "ti1", "g1", "y1", "sp1"]);
  });

  it("ลบ in the question still removes the block, and the toast says it is not saved yet", async () => {
    renderShowcaseEditor({ blocks: [{ id: "t1", type: "text", content: "<p>ข้อความ</p>" } as ContentBlock, { id: "t2", type: "text", content: "<p>สอง</p>" } as ContentBlock] });
    await enterEditMode();
    fireEvent.click(screen.getAllByTitle("ลบบล็อกนี้")[0]);
    const asked = await screen.findByText(/^ต้องการลบ/);
    fireEvent.click(within(asked.parentElement!).getByRole("button", { name: "ลบ" }));
    await waitFor(() => expect(blockOrder()).toEqual(["t2"]));
    expect(toastText()).toContain("ลบบล็อกแล้ว — กดบันทึกเพื่อยืนยัน");
  });

  it("a block with nothing in it goes at once: no question (the toast still says it is not saved)", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    fireEvent.click(screen.getByRole("button", { name: "📝 เพิ่มบล็อกข้อความ" }));
    await waitFor(() => expect(blockOrder()).toHaveLength(6));
    const added = blockOrder()[5];
    fireEvent.click(within(document.getElementById(`block-${added}`) as HTMLElement).getByTitle("ลบบล็อกนี้"));
    expect(question()).toBeNull();
    expect(blockOrder()).toHaveLength(5);
    expect(blockOrder()).not.toContain(added);
    expect(toastText()).toContain("ลบบล็อกแล้ว — กดบันทึกเพื่อยืนยัน");
  });

  it("an editor holding only an empty paragraph, an empty gallery, an empty YouTube block and an empty spec table go at once too", async () => {
    renderShowcaseEditor({
      blocks: [
        { id: "t1", type: "text", content: "<p><br></p>" },
        { id: "g1", type: "gallery", imageUrls: [], selectedImageIndex: 0 },
        { id: "y1", type: "youtube", youtubeUrl: "" },
        { id: "ti1", type: "text-image", content: "&nbsp;", imageUrl: "", imagePosition: "right" },
        { id: "sp1", type: "spec-table", specRows: [{ label: "", value: "" }, { label: "", value: "" }, { label: "", value: "" }] },
      ] as ContentBlock[],
    });
    await enterEditMode();
    for (let left = 5; left > 0; left -= 1) {
      fireEvent.click(screen.getAllByTitle("ลบบล็อกนี้")[0]);
      expect(question()).toBeNull();
      expect(blockOrder()).toHaveLength(left - 1);
    }
  });

  it("a picture alone keeps a text-and-picture block from going at once", async () => {
    renderShowcaseEditor({
      blocks: [{ id: "ti1", type: "text-image", content: "", imageUrl: PHOTO, imagePosition: "right" } as ContentBlock],
    });
    await enterEditMode();
    fireEvent.click(screen.getByTitle("ลบบล็อกนี้"));
    expect(await screen.findByText("ต้องการลบบล็อกข้อความและรูปภาพนี้ใช่ไหม?" + TAIL)).toBeInTheDocument();
  });
});

describe("edit mode — a new block starts from newBlocks", () => {
  it("a text-and-picture block starts with nothing in its text", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    fireEvent.click(screen.getByRole("button", { name: "📝🖼️ เพิ่มข้อความและรูปภาพ" }));
    const editors = await screen.findAllByTestId(BLOCK_EDITOR);
    // t1 and ti1 of the saved page, and the new one at the end.
    expect(editors).toHaveLength(3);
    expect((editors[2] as HTMLInputElement).value).toBe("");
    expect(screen.queryByDisplayValue("Edit this text")).toBeNull();
  });

  it("what is saved for a new text block, a text-and-picture block, a gallery, a YouTube block and a spec table is what newBlocks makes", async () => {
    const page = renderShowcaseEditor({ blocks: [{ id: "i1", type: "image", imageUrl: PHOTO } as ContentBlock] });
    await enterEditMode();
    fireEvent.click(screen.getByRole("button", { name: "📝 เพิ่มบล็อกข้อความ" }));
    fireEvent.click(screen.getByRole("button", { name: "📝🖼️ เพิ่มข้อความและรูปภาพ" }));
    fireEvent.click(screen.getByRole("button", { name: "🖼️🖼️ เพิ่มแกลลอรี่ (Gallery)" }));
    fireEvent.click(screen.getByRole("button", { name: "▶️ เพิ่มลิงก์ YouTube" }));
    fireEvent.click(screen.getByRole("button", { name: "📋 เพิ่มตารางสเปก" }));
    await waitFor(() => expect(blockOrder()).toHaveLength(6));

    fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    const [, text, textImage, gallery, youtube, specTable] = page.calls.puts[0].blocks;
    expect(text).toEqual({ ...newTextBlock(), id: expect.any(String) });
    expect(textImage).toEqual({ ...newTextImageBlock(), id: expect.any(String) });
    expect(gallery).toEqual({ id: expect.any(String), type: "gallery", imageUrls: [], selectedImageIndex: 0 });
    expect(youtube).toEqual({ id: expect.any(String), type: "youtube", youtubeUrl: "" });
    expect(specTable).toEqual({ ...newSpecTableBlock(), id: expect.any(String) });
    await settle();
  });
});

describe("edit mode — a shorter title box", () => {
  it("the title's editor is compact; the editors of the blocks are not", async () => {
    renderShowcaseEditor();
    await enterEditMode();
    expect(screen.getByTestId(TITLE_EDITOR).getAttribute("data-compact")).toBe("yes");
    const editors = await screen.findAllByTestId(BLOCK_EDITOR);
    expect(editors.length).toBeGreaterThan(0);
    for (const editor of editors) expect(editor.getAttribute("data-compact")).toBe("no");
  });
});
