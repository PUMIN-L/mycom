/**
 * /showcase/[id] in edit mode — "เริ่มจากแม่แบบหน้าสินค้า" (editor step 4.2).
 *
 * A page with no block shows the start panel; with the template card on it ("เริ่มสร้างหน้านี้"). Pressing the card
 * puts the product-page template in as the page's blocks — five of them, in order — as ONE change: the page is
 * unsaved, ยกเลิก asks, บันทึก sends the five blocks. A visitor, and the editors' preview, never see the empty
 * picture box, gallery, video or table of the blocks the admin has not filled in.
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
// The editor (Quill) is not what is tested: an input.
vi.mock("@/app/components/RichTextEditor", () => ({
  default: ({ value, onChange, placeholder }: { value: string; onChange: (html: string) => void; placeholder?: string }) => (
    <input data-testid={`rich:${placeholder}`} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
// The embed watches the screen with an IntersectionObserver, which jsdom does not have.
vi.mock("@/app/components/YoutubeEmbed", () => ({
  default: ({ url }: { url: string }) => <div data-testid="youtube" data-url={url} />,
}));

import { BLOCK_TYPE_LABELS } from "@/app/components/contentBlocks/addBlockButtons";
import { productPageTemplate } from "@/app/components/contentBlocks/newBlocks";
import { BLOCK_EDITOR, barState, blockOrder, cancelButton, renderShowcaseEditor, saveButton, settle, toastText, upload } from "../helpers/showcaseEditorPage";

const START = "เริ่มสร้างหน้านี้";
const OLD_START = "เริ่มจากเลือกบล็อกแรก";
const CARD = /เริ่มจากแม่แบบหน้าสินค้า/;
const DIRTY = "มีการแก้ไขที่ยังไม่ได้บันทึก";
const CLEAN = "ยังไม่มีการแก้ไข";
const FIRST_HTML = "<h2>จุดเด่นของสินค้า</h2><p><br></p>";
const SECOND_HTML = "<h2>ข้อมูลทางเทคนิค</h2>";

const labelOf = (type: keyof typeof BLOCK_TYPE_LABELS) => `${BLOCK_TYPE_LABELS[type].icon} ${BLOCK_TYPE_LABELS[type].name}`;
const startPanel = () => screen.queryByRole("heading", { name: START })?.parentElement ?? null;
const card = () => screen.queryByRole("button", { name: CARD }) as HTMLButtonElement | null;
const previewButton = () => screen.getByRole("button", { name: /ดูตัวอย่าง/ });

/** Edit mode of a page that has no block: there is no ▲ ▼ to wait for. */
async function enterEmptyEditMode() {
  fireEvent.click(await screen.findByRole("button", { name: /แก้ไข$/ }));
  await screen.findByRole("status");
}

/** An empty page, in edit mode, with the template just put in. */
async function pageWithTemplate() {
  const page = renderShowcaseEditor({ blocks: [] });
  await enterEmptyEditMode();
  fireEvent.click(card()!);
  expect(blockOrder()).toHaveLength(5);
  return page;
}

/** The label in the header of each block's frame, top to bottom. */
const typeLabels = () => blockOrder().map((id) => (document.getElementById(`block-${id}`)!.querySelector(".rounded-full")?.textContent ?? "").trim());

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the template card on an empty page", () => {
  it("a visitor's empty page has no card (and still says ไม่มีบล็อกใดแล้ว)", async () => {
    renderShowcaseEditor({ blocks: [] });
    await screen.findByRole("button", { name: /แก้ไข$/ });
    expect(card()).toBeNull();
    expect(screen.getByText("ไม่มีบล็อกใดแล้ว")).toBeInTheDocument();
  });

  it("the editor's panel says เริ่มสร้างหน้านี้ and has the card first, then หรือเลือกบล็อกแรกเอง and the six buttons", async () => {
    renderShowcaseEditor({ blocks: [] });
    await enterEmptyEditMode();
    const panel = startPanel()!;
    expect(panel).not.toBeNull();
    expect(screen.queryByRole("heading", { name: OLD_START })).toBeNull();
    const buttons = within(panel).getAllByRole("button");
    expect(buttons).toHaveLength(7);
    expect(buttons[0]).toBe(card());
    expect(within(panel).getByText("หรือเลือกบล็อกแรกเอง")).toBeInTheDocument();
    expect(within(panel).getByText("จุดเด่น · รูปสินค้า · ข้อมูลทางเทคนิค (ตารางสเปก) · วิดีโอ — แก้หรือลบส่วนที่ไม่ใช้ได้ทีหลัง")).toBeInTheDocument();
    expect(barState()).toBe(CLEAN);
  });

  it("a page with a block has no panel and so no card", async () => {
    renderShowcaseEditor();
    fireEvent.click(await screen.findByRole("button", { name: /แก้ไข$/ }));
    await screen.findByRole("status");
    expect(card()).toBeNull();
    expect(startPanel()).toBeNull();
  });

  it("while a picture uploads the card is off (and the page keeps no template waiting)", async () => {
    const page = renderShowcaseEditor({ blocks: [] });
    await enterEmptyEditMode();
    page.holdUploads.current = true;
    upload(1);
    await waitFor(() => expect(card()!.disabled).toBe(true));
    fireEvent.click(card()!);
    expect(blockOrder()).toEqual([]);
    page.holdUploads.release();
    await waitFor(() => expect(blockOrder()).toHaveLength(1));
    expect(card()).toBeNull();
    await settle();
  });
});

describe("pressing the template card", () => {
  it("puts five blocks in, in this order: จุดเด่น, the pictures, ข้อมูลทางเทคนิค, the spec table, the video", async () => {
    renderShowcaseEditor({ blocks: [] });
    await enterEmptyEditMode();
    fireEvent.click(card()!);
    expect(typeLabels()).toEqual([labelOf("text"), labelOf("gallery"), labelOf("text"), labelOf("spec-table"), labelOf("youtube")]);
  });

  it("the two text blocks hold the two headings, as the editor writes them", async () => {
    renderShowcaseEditor({ blocks: [] });
    await enterEmptyEditMode();
    fireEvent.click(card()!);
    const editors = (await screen.findAllByTestId(BLOCK_EDITOR)) as HTMLInputElement[];
    expect(editors.map((e) => e.value)).toEqual([FIRST_HTML, SECOND_HTML]);
  });

  it("the gallery is empty, the table has three empty rows, the video has no link", async () => {
    renderShowcaseEditor({ blocks: [] });
    await enterEmptyEditMode();
    fireEvent.click(card()!);
    const [, gallery, , table, youtube] = blockOrder().map((id) => document.getElementById(`block-${id}`) as HTMLElement);
    expect(within(gallery).getByRole("button", { name: /เพิ่มรูปภาพ \(0\/10\)/ })).toBeInTheDocument();
    expect(within(table).getAllByRole("textbox")).toHaveLength(6);
    expect((youtube.querySelector('input[type="url"]') as HTMLInputElement).value).toBe("");
  });

  it("the panel gives way to the add bar, and the card is gone", async () => {
    renderShowcaseEditor({ blocks: [] });
    await enterEmptyEditMode();
    fireEvent.click(card()!);
    expect(startPanel()).toBeNull();
    expect(card()).toBeNull();
    expect(screen.getByRole("button", { name: "📝 เพิ่มบล็อกข้อความ" })).toBeInTheDocument();
    expect(screen.getByText("เพิ่มบล็อกท้ายหน้า")).toBeInTheDocument();
  });

  it("the page scrolls to the FIRST block, as it does for a block that was added", async () => {
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this.id);
    });
    renderShowcaseEditor({ blocks: [] });
    await enterEmptyEditMode();
    fireEvent.click(card()!);
    const first = blockOrder()[0];
    await waitFor(() => expect(scrolled).toEqual([`block-${first}`]));
  });

  it("the template is ONE change: the page is unsaved, with nothing typed", async () => {
    renderShowcaseEditor({ blocks: [] });
    await enterEmptyEditMode();
    expect(barState()).toBe(CLEAN);
    fireEvent.click(card()!);
    expect(barState()).toBe(DIRTY);
    expect(saveButton().disabled).toBe(false);
  });

  it("each press makes new blocks: after deleting them all the panel is back, and the card makes five more (new ids)", async () => {
    renderShowcaseEditor({ blocks: [] });
    await enterEmptyEditMode();
    fireEvent.click(card()!);
    const firstIds = blockOrder();
    // Top to bottom: the two heading blocks have text in them, so ✕ asks first; the gallery, table and video are empty and go at once.
    for (const [left, asks] of [[5, true], [4, false], [3, true], [2, false], [1, false]] as const) {
      fireEvent.click(screen.getAllByTitle("ลบบล็อกนี้")[0]);
      if (asks) {
        const asked = await screen.findByText(/^ต้องการลบ/);
        fireEvent.click(within(asked.parentElement!).getByRole("button", { name: "ลบ" }));
      }
      await waitFor(() => expect(blockOrder()).toHaveLength(left - 1));
    }
    expect(startPanel()).not.toBeNull();
    fireEvent.click(card()!);
    expect(blockOrder()).toHaveLength(5);
    expect(blockOrder().filter((id) => firstIds.includes(id))).toEqual([]);
  });
});

describe("the template and ยกเลิก", () => {
  it("ยกเลิก after the template asks first, and ทิ้งการแก้ไข leaves a page with no block and nothing sent", async () => {
    const page = await pageWithTemplate();
    fireEvent.click(cancelButton());
    expect(await screen.findByText("ทิ้งการแก้ไขที่ยังไม่ได้บันทึก?")).toBeInTheDocument();
    expect(blockOrder()).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: "ทิ้งการแก้ไข" }));
    await waitFor(() => expect(screen.getByText("ไม่มีบล็อกใดแล้ว")).toBeInTheDocument());
    expect(blockOrder()).toEqual([]);
    expect(page.calls.puts).toHaveLength(0);
  });

  it("แก้ต่อ keeps the five blocks", async () => {
    await pageWithTemplate();
    fireEvent.click(cancelButton());
    fireEvent.click(await screen.findByRole("button", { name: "แก้ต่อ" }));
    expect(blockOrder()).toHaveLength(5);
    expect(barState()).toBe(DIRTY);
  });
});

describe("the template and บันทึก", () => {
  it("sends the five blocks, in order, and nothing before", async () => {
    const page = await pageWithTemplate();
    await settle();
    expect(page.calls.puts).toHaveLength(0);

    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    const sent = page.calls.puts[0].blocks;
    expect(sent.map((b) => b.type)).toEqual(["text", "gallery", "text", "spec-table", "youtube"]);
    expect(sent).toEqual(productPageTemplate().map((b) => ({ ...b, id: expect.any(String) })));
    expect(new Set(sent.map((b) => b.id)).size).toBe(5);
    await settle();
  });

  it("the ids that were on the screen are the ids that were sent", async () => {
    const page = await pageWithTemplate();
    const onScreen = blockOrder();
    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    expect(page.calls.puts[0].blocks.map((b) => b.id)).toEqual(onScreen);
    await settle();
  });

  it("after the save a visitor sees the two headings only: no empty picture box, gallery, table or video", async () => {
    const page = await pageWithTemplate();
    fireEvent.click(saveButton());
    await waitFor(() => expect(page.calls.puts).toHaveLength(1));
    await waitFor(() => expect(toastText()).toContain("บันทึกสำเร็จ"));
    expect(blockOrder()).toHaveLength(2);
    expect(Array.from(document.querySelectorAll("h2")).map((h) => h.textContent)).toEqual(["จุดเด่นของสินค้า", "ข้อมูลทางเทคนิค"]);
    expect(screen.queryByText("ยังไม่มีรูปภาพ")).toBeNull();
    expect(document.querySelector("table")).toBeNull();
    expect(screen.queryByTestId("youtube")).toBeNull();
    await settle();
  });
});

describe("the preview of the untouched template", () => {
  it("shows the two headings and NO empty box, gallery, table or video", async () => {
    await pageWithTemplate();
    fireEvent.click(previewButton());
    const preview = within(screen.getByTestId("editor-preview"));
    const previewIds = Array.from(document.querySelectorAll('[id^="preview-block-"]'));
    expect(previewIds).toHaveLength(2);
    expect(Array.from(document.querySelectorAll('[data-testid="editor-preview"] h2')).map((h) => h.textContent)).toEqual([
      "จุดเด่นของสินค้า",
      "ข้อมูลทางเทคนิค",
    ]);
    expect(preview.queryByText("ยังไม่มีรูปภาพ")).toBeNull();
    expect(screen.getByTestId("editor-preview").querySelector("table")).toBeNull();
    expect(preview.queryByTestId("youtube")).toBeNull();
    expect(screen.getByTestId("editor-preview").querySelector("img")).toBeNull();
    expect(screen.getByTestId("editor-preview").querySelector("input")).toBeNull();
  });

  it("is still a preview with five blocks behind it: nothing was changed or sent by looking", async () => {
    const page = await pageWithTemplate();
    fireEvent.click(previewButton());
    expect(barState()).toBe(DIRTY);
    expect(blockOrder()).toHaveLength(5);
    await settle();
    expect(page.calls.puts).toHaveLength(0);
  });

  it("a block that is filled in comes into the preview at its place: the video once it has a link", async () => {
    await pageWithTemplate();
    const youtubeId = blockOrder()[4];
    fireEvent.change(document.getElementById(`block-${youtubeId}`)!.querySelector('input[type="url"]') as HTMLInputElement, {
      target: { value: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
    });
    fireEvent.click(previewButton());
    expect(Array.from(document.querySelectorAll('[id^="preview-block-"]')).map((el) => el.id)).toHaveLength(3);
    expect(within(screen.getByTestId("editor-preview")).getByTestId("youtube")).toBeInTheDocument();
  });
});
