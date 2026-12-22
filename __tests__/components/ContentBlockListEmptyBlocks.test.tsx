/**
 * ContentBlockList in VIEW mode — a visitor never sees an empty picture box (editor step 4.2).
 *
 * In view mode (a visitor, the admin's view mode and the editors' preview) a block with nothing a visitor
 * would see is not drawn at all — no wrapper, no id, no gap: a picture block without a picture, a gallery
 * without pictures, a YouTube block without a link, a spec table without a row, a text-and-picture block
 * with neither text nor picture. A text block is drawn as it always was, even when empty. A text-and-picture
 * block with text but no picture is its text only, full width. The rule is `blockShownToVisitor`.
 *
 * Edit mode is not touched: the empty boxes there are the "+ เพิ่มรูปภาพ" targets.
 */
import { render, screen, cleanup, within, waitFor, configure } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "fs";
import path from "path";

configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: "th", setLang: vi.fn() }),
  useT: () => (o: { th: string } | undefined) => o?.th ?? "",
}));
vi.mock("@/app/components/RichTextEditor", () => ({
  default: ({ value, placeholder }: { value: string; placeholder?: string }) => (
    <input data-testid={`rich:${placeholder}`} defaultValue={value} />
  ),
}));
vi.mock("@/app/components/YoutubeEmbed", () => ({
  default: ({ url }: { url: string }) => <div data-testid="youtube" data-url={url} />,
}));

import ContentBlockList from "@/app/components/contentBlocks/ContentBlockList";
import { richTextBlockHtml } from "@/app/lib/richTextDisplay";
import type { ContentBlock } from "@/app/lib/types";

const BASE = "https://res.cloudinary.com/demo/image/upload/v1/mycom";
const PHOTO = `${BASE}/photo.jpg`;
const SIDE = `${BASE}/side.jpg`;
const ALT = "เครื่องชั่ง PR224";
const YOUTUBE = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const NO_PICTURE = "ยังไม่มีรูปภาพ";

function renderList(blocks: ContentBlock[], opts: { editing?: boolean; uploadingBlockId?: string | null } = {}) {
  const handlers = {
    onUpdateBlock: vi.fn(),
    onBlockText: vi.fn(),
    onMoveBlock: vi.fn(),
    onDeleteBlock: vi.fn(),
    onPickPicture: vi.fn(),
    onPickGalleryPictures: vi.fn(),
    onOpenPicture: vi.fn(),
  };
  const view = render(
    <ContentBlockList
      blocks={blocks}
      editing={opts.editing ?? false}
      imageAlt={ALT}
      uploadingBlockId={opts.uploadingBlockId ?? null}
      {...handlers}
    />
  );
  return { ...view, ...handlers };
}

const block = (id: string) => document.getElementById(`block-${id}`) as HTMLElement | null;
const blockIds = () => Array.from(document.querySelectorAll('[id^="block-"]')).map((el) => el.id.slice("block-".length));

afterEach(() => cleanup());

// ─── a list of full blocks is what it was ────────────────────────────────────

/** Every kind of block, each with something in it, and an EMPTY text block (drawn as ever). */
const FULL: ContentBlock[] = [
  { id: "t1", type: "text", content: "<p>ข้อความแรก</p>", fontSize: "18", fontWeight: "700", textAlign: "center", textColor: "#123456" },
  { id: "i1", type: "image", imageUrl: PHOTO, imageWidth: 50, imageAlt: "รูปเดียว" },
  {
    id: "ti1",
    type: "text-image",
    content: "<p>ข้อความคู่รูป</p>",
    imageUrl: SIDE,
    imagePosition: "left",
    spacingBelow: 32,
    fontSize: "16",
    fontWeight: "400",
    textAlign: "left",
    textColor: "#111827",
  },
  { id: "ti2", type: "text-image", content: "<p>ข้อความอีกอัน</p>", imageUrl: `${BASE}/side2.jpg`, imagePosition: "right", imageWidth: 80 },
  { id: "g1", type: "gallery", imageUrls: [`${BASE}/front.jpg`, `${BASE}/spec.jpg`], selectedImageIndex: 1 },
  { id: "y1", type: "youtube", youtubeUrl: YOUTUBE },
  {
    id: "sp1",
    type: "spec-table",
    specRows: [
      { label: "ข้อมูลทั่วไป", value: "", heading: true },
      { label: "พิกัดน้ำหนัก", value: "220 g" },
      { label: "", value: "ค่าเดียว" },
      { label: "ความละเอียด", value: "0.001 g" },
    ],
  },
  { id: "t2", type: "text", content: "" },
];

describe("ContentBlockList (view) — every block that is drawn keeps its exact HTML", () => {
  it("a list of full blocks is byte for byte what the list drew before this step", () => {
    // The fixture was made by rendering this very list with the list as it was before step 4.2.
    const before = fs.readFileSync(path.join(__dirname, "fixtures", "contentBlockListView.html"), "utf8");
    const { container } = renderList(FULL);
    expect(container.innerHTML).toBe(before);
  });

  it("an EMPTY text block is still drawn, with its wrapper and its (empty) text body", () => {
    renderList([{ id: "t2", type: "text", content: "" }, { id: "t3", type: "text" }]);
    expect(blockIds()).toEqual(["t2", "t3"]);
    expect(block("t2")!.querySelector(".content-body")!.innerHTML).toBe(richTextBlockHtml(""));
    expect(block("t3")!.className).toBe("relative group transition-all duration-300 py-2");
  });

  it("a block with only a picture is still drawn as before: a text-and-picture block with no text, beside its picture", () => {
    renderList([{ id: "ti1", type: "text-image", content: "", imageUrl: SIDE, imagePosition: "right" }]);
    const row = block("ti1")!.firstElementChild as HTMLElement;
    expect(row.className).toBe("flex flex-col-reverse md:flex-row gap-8 items-center ");
    expect(row.children).toHaveLength(2);
    expect(row.querySelector("img")!.getAttribute("alt")).toBe(ALT);
  });
});

// ─── an empty block is not drawn ─────────────────────────────────────────────

describe("ContentBlockList (view) — a block with nothing to see is not drawn at all", () => {
  const empty: Array<[string, ContentBlock]> = [
    ["a picture block with an empty address", { id: "e", type: "image", imageUrl: "" }],
    ["a picture block with no address", { id: "e", type: "image" }],
    ["a gallery with no pictures", { id: "e", type: "gallery", imageUrls: [], selectedImageIndex: 0 }],
    ["a gallery with no list of pictures", { id: "e", type: "gallery" }],
    ["a YouTube block with an empty link", { id: "e", type: "youtube", youtubeUrl: "" }],
    ["a YouTube block with no link", { id: "e", type: "youtube" }],
    ["a spec table with only blank rows", { id: "e", type: "spec-table", specRows: [{ label: "", value: "" }, { label: " ", value: "" }] }],
    ["a spec table with no rows", { id: "e", type: "spec-table" }],
    ["a text-and-picture block with neither text nor picture", { id: "e", type: "text-image", content: "", imageUrl: "", imagePosition: "right" }],
    ["a text-and-picture block with an empty paragraph and no picture", { id: "e", type: "text-image", content: "<p><br></p>" }],
  ];

  it.each(empty)("%s: no wrapper, no id, nothing", (_name, emptyBlock) => {
    const { container } = renderList([{ ...emptyBlock, spacingBelow: 40 }]);
    expect(block("e")).toBeNull();
    expect(blockIds()).toEqual([]);
    expect(container.innerHTML).toBe("<div></div>");
    expect(screen.queryByText(NO_PICTURE)).toBeNull();
  });

  it("an empty block between full ones leaves no gap: the others are drawn as they would be alone", () => {
    const text: ContentBlock = { id: "t1", type: "text", content: "<p>หนึ่ง</p>" };
    const youtube: ContentBlock = { id: "y1", type: "youtube", youtubeUrl: YOUTUBE };
    const alone = renderList([text, youtube]);
    const htmlAlone = alone.container.innerHTML;
    alone.unmount();

    const mixed = renderList([
      { id: "e1", type: "image", imageUrl: "" },
      text,
      { id: "e2", type: "gallery", imageUrls: [] },
      { id: "e3", type: "spec-table", specRows: [{ label: "", value: "" }] },
      youtube,
      { id: "e4", type: "youtube", youtubeUrl: "" },
      { id: "e5", type: "text-image", content: "", imageUrl: "" },
    ]);
    expect(blockIds()).toEqual(["t1", "y1"]);
    expect(mixed.container.innerHTML).toBe(htmlAlone);
  });

  it("every one of the six kinds, when empty, is skipped in one list", () => {
    renderList([
      { id: "a", type: "image", imageUrl: "" },
      { id: "b", type: "gallery", imageUrls: [] },
      { id: "c", type: "youtube", youtubeUrl: "" },
      { id: "d", type: "spec-table", specRows: [] },
      { id: "e", type: "text-image", content: "", imageUrl: "" },
    ]);
    expect(blockIds()).toEqual([]);
    expect(document.body.textContent).toBe("");
  });

  it("the empty state still depends only on there being NO block: a list of only empty blocks shows nothing, not ไม่มีบล็อกใดแล้ว", () => {
    renderList([{ id: "a", type: "image", imageUrl: "" }, { id: "b", type: "gallery", imageUrls: [] }]);
    expect(screen.queryByText("ไม่มีบล็อกใดแล้ว")).toBeNull();
  });

  it("and a list with no block at all still says ไม่มีบล็อกใดแล้ว", () => {
    renderList([]);
    expect(screen.getByText("ไม่มีบล็อกใดแล้ว")).toBeInTheDocument();
  });

  it("the placeholder is gone from every empty picture block, in every shape", () => {
    renderList([
      { id: "a", type: "image", imageUrl: "" },
      { id: "b", type: "gallery", imageUrls: [] },
      { id: "c", type: "text-image", content: "<p>มีข้อความ</p>", imageUrl: "" },
    ]);
    expect(screen.queryByText(NO_PICTURE)).toBeNull();
  });

  it("a block that has something is drawn even when its neighbours are empty", () => {
    renderList([
      { id: "a", type: "image", imageUrl: "" },
      { id: "b", type: "image", imageUrl: PHOTO },
      { id: "c", type: "gallery", imageUrls: [] },
      { id: "d", type: "gallery", imageUrls: [PHOTO] },
      { id: "e", type: "spec-table", specRows: [{ label: "รุ่น", value: "PR224" }] },
    ]);
    expect(blockIds()).toEqual(["b", "d", "e"]);
  });
});

// ─── text without a picture ──────────────────────────────────────────────────

describe("ContentBlockList (view) — a text-and-picture block with text and no picture is its text, full width", () => {
  const withText = (fields: Partial<ContentBlock> = {}): ContentBlock => ({
    id: "ti1",
    type: "text-image",
    content: "<p>ข้อความอย่างเดียว</p>",
    imageUrl: "",
    imagePosition: "right",
    fontSize: "20",
    fontWeight: "700",
    textAlign: "center",
    textColor: "#123456",
    ...fields,
  });

  it("draws the text, and no picture, no picture column, no placeholder, no row of two", () => {
    renderList([withText()]);
    const wrapper = block("ti1")!;
    expect(wrapper).not.toBeNull();
    expect(wrapper.querySelector(".content-body")!.innerHTML).toBe(richTextBlockHtml("<p>ข้อความอย่างเดียว</p>"));
    expect(wrapper.querySelector("img")).toBeNull();
    expect(wrapper.querySelector("button")).toBeNull();
    expect(within(wrapper).queryByText(NO_PICTURE)).toBeNull();
    // Not the two-column row of the text-and-picture layout, whatever side the picture was set to.
    expect(wrapper.querySelector(".flex-col-reverse")).toBeNull();
    expect(wrapper.querySelector("[class*='md:flex-row']")).toBeNull();
  });

  it("is the text styled exactly as the text side is: the same classes, size, weight, alignment, colour, line height", () => {
    renderList([withText()]);
    const body = block("ti1")!.querySelector<HTMLElement>(".rich-text.content-body")!;
    expect(body.className).toBe("rich-text content-body w-full");
    expect(body.style.fontSize).toBe("20px");
    expect(body.style.fontWeight).toBe("700");
    expect(body.style.textAlign).toBe("center");
    expect(body.style.color).toBe("rgb(18, 52, 86)");
    expect(body.style.lineHeight).toBe("1.6");
  });

  it("is the very markup of the text side beside a picture (so the two cannot drift apart)", () => {
    const withPicture = renderList([withText({ imageUrl: SIDE })]);
    const textSide = block("ti1")!.querySelector(".content-body") as HTMLElement;
    const sideHtml = textSide.outerHTML;
    withPicture.unmount();
    renderList([withText()]);
    expect(block("ti1")!.querySelector(".content-body")!.outerHTML).toBe(sideHtml);
  });

  it("is full width: the text body is w-full and sits straight in the block's wrapper", () => {
    renderList([withText()]);
    const body = block("ti1")!.firstElementChild as HTMLElement;
    expect(body.className).toContain("w-full");
    expect(body.className).toContain("content-body");
  });

  it("does not depend on the side the picture was set to", () => {
    renderList([withText({ imagePosition: "left" })]);
    const left = block("ti1")!.innerHTML;
    cleanup();
    renderList([withText({ imagePosition: "right" })]);
    expect(block("ti1")!.innerHTML).toBe(left);
    cleanup();
    renderList([withText({ imagePosition: undefined })]);
    expect(block("ti1")!.innerHTML).toBe(left);
  });

  it("keeps the block's own wrapper and gap below", () => {
    renderList([withText({ spacingBelow: 48 })]);
    expect(block("ti1")!.className).toBe("relative group transition-all duration-300 py-2");
    expect(block("ti1")!.style.marginBottom).toBe("48px");
  });

  it("also with no imageUrl at all", () => {
    renderList([withText({ imageUrl: undefined })]);
    expect(block("ti1")!.querySelector(".content-body")).not.toBeNull();
    expect(block("ti1")!.querySelector("img")).toBeNull();
  });

  it("with a picture (even without text) the block is the text-and-picture layout, as before", () => {
    renderList([withText({ imageUrl: SIDE })]);
    const row = block("ti1")!.firstElementChild as HTMLElement;
    expect(row.className).toContain("md:flex-row");
    expect(row.querySelector("img")).not.toBeNull();
  });
});

// ─── the first block a visitor sees ──────────────────────────────────────────

describe("ContentBlockList (view) — 'first' means the first block a visitor SEES", () => {
  const eager = (id: string) => block(id)!.querySelector("img")!.getAttribute("loading");
  /** The big picture of a gallery: the one that is not a 96px thumbnail. */
  const galleryBig = (id: string) =>
    Array.from(block(id)!.querySelectorAll("img")).find((img) => img.getAttribute("sizes") !== "96px")!;

  it("a picture block that is the first block is loaded eagerly; behind a text block it is lazy (as it was)", () => {
    renderList([{ id: "i1", type: "image", imageUrl: PHOTO }]);
    expect(eager("i1")).toBe("eager");
    cleanup();
    renderList([{ id: "t1", type: "text", content: "<p>x</p>" }, { id: "i1", type: "image", imageUrl: PHOTO }]);
    expect(eager("i1")).toBe("lazy");
  });

  it("empty blocks in front of it do not push it back: it is the first the visitor sees, so it is eager", () => {
    renderList([
      { id: "e1", type: "gallery", imageUrls: [] },
      { id: "e2", type: "youtube", youtubeUrl: "" },
      { id: "e3", type: "image", imageUrl: "" },
      { id: "i1", type: "image", imageUrl: PHOTO },
    ]);
    expect(blockIds()).toEqual(["i1"]);
    expect(eager("i1")).toBe("eager");
  });

  it("the same for a text-and-picture block", () => {
    renderList([
      { id: "e1", type: "spec-table", specRows: [] },
      { id: "ti1", type: "text-image", content: "<p>x</p>", imageUrl: SIDE },
    ]);
    expect(eager("ti1")).toBe("eager");
  });

  it("a text block that IS drawn stays first: the picture after it is lazy, empty blocks or not", () => {
    renderList([
      { id: "e1", type: "image", imageUrl: "" },
      { id: "t1", type: "text", content: "" },
      { id: "i1", type: "image", imageUrl: PHOTO },
    ]);
    expect(blockIds()).toEqual(["t1", "i1"]);
    expect(eager("i1")).toBe("lazy");
  });

  it("a gallery gets isFirstBlock when it is the first the visitor sees (its big picture is the page's priority image)", () => {
    renderList([{ id: "g1", type: "gallery", imageUrls: [PHOTO, SIDE], selectedImageIndex: 0 }]);
    const first = galleryBig("g1").getAttribute("loading");
    const firstPriority = galleryBig("g1").getAttribute("fetchpriority");
    cleanup();
    renderList([
      { id: "e1", type: "image", imageUrl: "" },
      { id: "g1", type: "gallery", imageUrls: [PHOTO, SIDE], selectedImageIndex: 0 },
    ]);
    expect(galleryBig("g1").getAttribute("loading")).toBe(first);
    expect(galleryBig("g1").getAttribute("fetchpriority")).toBe(firstPriority);
    cleanup();
    // …and behind a block that is drawn, it is not first any more.
    renderList([
      { id: "t1", type: "text", content: "<p>x</p>" },
      { id: "g1", type: "gallery", imageUrls: [PHOTO, SIDE], selectedImageIndex: 0 },
    ]);
    expect(galleryBig("g1").getAttribute("loading")).toBe("lazy");
    expect(first).not.toBe("lazy");
  });

  it("edit mode counts every block, as it always did: an empty block first leaves the picture lazy", async () => {
    renderList(
      [
        { id: "e1", type: "image", imageUrl: "" },
        { id: "i1", type: "image", imageUrl: PHOTO },
      ],
      { editing: true }
    );
    await waitFor(() => expect(block("i1")).not.toBeNull());
    expect(eager("i1")).toBe("lazy");
  });
});

// ─── edit mode is not touched ────────────────────────────────────────────────

describe("ContentBlockList (edit) — the empty boxes are the add buttons, and every block is still there", () => {
  const empties: ContentBlock[] = [
    { id: "i0", type: "image", imageUrl: "" },
    { id: "g0", type: "gallery", imageUrls: [], selectedImageIndex: 0 },
    { id: "y0", type: "youtube", youtubeUrl: "" },
    { id: "sp0", type: "spec-table", specRows: [{ label: "", value: "" }] },
    { id: "ti0", type: "text-image", content: "", imageUrl: "", imagePosition: "right" },
  ];

  it("every empty block has its frame in edit mode, with ▲ ▼ ✕", async () => {
    renderList(empties, { editing: true });
    await waitFor(() => expect(screen.getAllByTitle("ลบบล็อกนี้")).toHaveLength(5));
    expect(blockIds()).toEqual(["i0", "g0", "y0", "sp0", "ti0"]);
    for (const id of blockIds()) expect(block(id)!.className).toContain("border-dashed");
  });

  it("an empty gallery still says ยังไม่มีรูปภาพ and has its '➕ เพิ่มรูปภาพ' button", () => {
    renderList([empties[1]], { editing: true });
    expect(within(block("g0")!).getByText(NO_PICTURE)).toBeInTheDocument();
    expect(within(block("g0")!).getByRole("button", { name: /เพิ่มรูปภาพ \(0\/10\)/ })).toBeInTheDocument();
  });

  it("an empty text-and-picture block still has the '+ เพิ่มรูปภาพ' target beside its editor", async () => {
    renderList([empties[4]], { editing: true });
    expect(within(block("ti0")!).getByRole("button", { name: "+ เพิ่มรูปภาพ" })).toBeInTheDocument();
    await screen.findByTestId("rich:พิมพ์ข้อความของคุณที่นี่...");
  });

  it("an empty YouTube block still has its link box and its hint", () => {
    renderList([empties[2]], { editing: true });
    expect(block("y0")!.querySelector('input[type="url"]')).not.toBeNull();
    expect(within(block("y0")!).getByText("วางลิงก์ YouTube ด้านบนเพื่อดูตัวอย่าง")).toBeInTheDocument();
  });

  it("the empty-picture block is the same HTML whatever the empty blocks around it (nothing is filtered in edit mode)", () => {
    const text: ContentBlock = { id: "t1", type: "text", content: "<p>หนึ่ง</p>" };
    renderList([text, ...empties], { editing: true });
    expect(blockIds()).toEqual(["t1", "i0", "g0", "y0", "sp0", "ti0"]);
  });
});
