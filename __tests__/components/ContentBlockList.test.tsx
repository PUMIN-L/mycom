/**
 * ContentBlockList — the blocks of a content page (text, image, text-image, gallery,
 * YouTube), shared by the page a visitor reads and the page the admin edits.
 *
 * It is rendered here on its own, with no page around it: every change the admin
 * makes goes out through a callback, and nothing is kept inside except what a
 * gallery remembers of the picture last looked at. The page's own HTML (what the
 * list renders in view mode and in edit mode) is pinned by the Showcase* tests that
 * render the whole page; these tests pin the list's own contract.
 */
import { render, screen, fireEvent, cleanup, within, waitFor, configure } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "fs";
import path from "path";

configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: "th", setLang: vi.fn() }),
  useT: () => (o: { th: string } | undefined) => o?.th ?? "",
}));
// The editor (Quill) is not what is tested: an input that can also say "the editor
// rewrote the text it was given" (source "api"), as Quill does when it opens stored HTML.
vi.mock("@/app/components/RichTextEditor", () => ({
  default: ({
    value,
    onChange,
    placeholder,
    contentTools,
  }: {
    value: string;
    onChange: (html: string, source?: string) => void;
    placeholder?: string;
    contentTools?: boolean;
  }) => (
    <>
      <input
        data-testid={`rich:${placeholder}`}
        data-content-tools={contentTools ? "yes" : "no"}
        value={value}
        onChange={(e) => onChange(e.target.value, "user")}
      />
      <button type="button" data-testid="rewrite" onClick={() => onChange(`<p>${value}</p>`, "api")}>
        rewrite
      </button>
    </>
  ),
}));
// The embed watches the screen with an IntersectionObserver, which jsdom does not have.
vi.mock("@/app/components/YoutubeEmbed", () => ({
  default: ({ url }: { url: string }) => <div data-testid="youtube" data-url={url} />,
}));

import ContentBlockList from "@/app/components/contentBlocks/ContentBlockList";
import { columnSizes } from "@/app/components/contentBlocks/columnSizes";
import { richTextBlockHtml } from "@/app/lib/richTextDisplay";
import type { ContentBlock } from "@/app/lib/types";

const BASE = "https://res.cloudinary.com/demo/image/upload/v1/mycom";
const PHOTO = `${BASE}/photo.jpg`;
const SIDE = `${BASE}/side.jpg`;
const FRONT = `${BASE}/front.jpg`;
const SPEC = `${BASE}/spec.jpg`;
const ALT = "เครื่องชั่ง PR224";
const YOUTUBE = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

/** One block of each type, in a fixed order. */
const text: ContentBlock = {
  id: "t1",
  type: "text",
  content: "<p>ข้อความแรก</p>",
  fontSize: "18",
  fontWeight: "700",
  textAlign: "center",
  textColor: "#123456",
};
const image: ContentBlock = { id: "i1", type: "image", imageUrl: PHOTO, imageWidth: 50 };
const textImage: ContentBlock = {
  id: "ti1",
  type: "text-image",
  content: "<p>ข้อความคู่รูป</p>",
  imageUrl: SIDE,
  imagePosition: "left",
  spacingBelow: 32,
};
const gallery: ContentBlock = { id: "g1", type: "gallery", imageUrls: [FRONT, SPEC], selectedImageIndex: 0 };
const youtube: ContentBlock = { id: "y1", type: "youtube", youtubeUrl: YOUTUBE };
const ALL: ContentBlock[] = [text, image, textImage, gallery, youtube];

function handlers() {
  return {
    onUpdateBlock: vi.fn(),
    onBlockText: vi.fn(),
    onMoveBlock: vi.fn(),
    onDeleteBlock: vi.fn(),
    onPickPicture: vi.fn(),
    onPickGalleryPictures: vi.fn(),
    onOpenPicture: vi.fn(),
  };
}

function renderList(blocks: ContentBlock[], opts: { editing?: boolean; uploadingBlockId?: string | null } = {}) {
  const h = handlers();
  const view = render(
    <ContentBlockList
      blocks={blocks}
      editing={opts.editing ?? false}
      imageAlt={ALT}
      uploadingBlockId={opts.uploadingBlockId ?? null}
      {...h}
    />
  );
  return { ...view, ...h };
}

/** The edit controls come from dynamic imports (loaded on demand): wait for the last one. */
const editControlsLoaded = async () => {
  await waitFor(() => expect(screen.getAllByText("↕ ระยะห่างล่าง").length).toBeGreaterThan(0));
};

const block = (id: string) => document.getElementById(`block-${id}`) as HTMLElement;
const blockIds = () => Array.from(document.querySelectorAll('[id^="block-"]')).map((el) => el.id.slice("block-".length));

afterEach(() => {
  cleanup();
});

// ─── what a visitor sees ─────────────────────────────────────────────────────

describe("ContentBlockList — view mode", () => {
  it("renders every block in order, each in its own wrapper with the visitor's padding", () => {
    renderList(ALL);
    expect(blockIds()).toEqual(["t1", "i1", "ti1", "g1", "y1"]);
    for (const id of blockIds()) {
      expect(block(id).className).toContain("py-2");
      expect(block(id).className).not.toContain("border-dashed");
    }
  });

  it("gives each block its own gap below: spacingBelow, or 16px for a legacy block", () => {
    renderList(ALL);
    expect(block("t1").style.marginBottom).toBe("16px");
    expect(block("ti1").style.marginBottom).toBe("32px");
  });

  it("a text block: the sanitised HTML inside rich-text content-body, with the block's own style", () => {
    renderList([text]);
    const body = block("t1").querySelector<HTMLElement>(".rich-text.content-body")!;
    expect(body.innerHTML).toBe(richTextBlockHtml(text.content));
    expect(body.style.fontSize).toBe("18px");
    expect(body.style.fontWeight).toBe("700");
    expect(body.style.textAlign).toBe("center");
    expect(body.style.color).toBe("rgb(18, 52, 86)");
    expect(body.style.lineHeight).toBe("1.6");
  });

  it("an image block: the picture with the page's alt text, at its width", () => {
    renderList([image]);
    const img = block("i1").querySelector("img")!;
    expect(img.getAttribute("alt")).toBe(ALT);
    expect(img.getAttribute("sizes")).toContain("(max-width: 1023px) 50vw");
    expect((img.parentElement as HTMLElement).style.width).toBe("50%");
    expect((img.parentElement as HTMLElement).className).toContain("cursor-zoom-in");
  });

  it("a text-image block: the text, the picture, and the picture on the side it was set to", () => {
    renderList([textImage]);
    const row = block("ti1").firstElementChild as HTMLElement;
    expect(row.className).toContain("md:flex-row-reverse"); // imagePosition: "left"
    expect(row.querySelector(".content-body")!.innerHTML).toBe(richTextBlockHtml(textImage.content));
    expect(row.querySelector("img")!.getAttribute("alt")).toBe(ALT);
  });

  it("a text-image block set to the right does not reverse its row", () => {
    renderList([{ ...textImage, imagePosition: "right" }]);
    expect((block("ti1").firstElementChild as HTMLElement).className).not.toContain("md:flex-row-reverse");
  });

  it("a text-image block with no picture yet says so", () => {
    renderList([{ ...textImage, imageUrl: "" }]);
    expect(within(block("ti1")).getByText("ยังไม่มีรูปภาพ")).toBeInTheDocument();
    expect(within(block("ti1")).queryByText("+ เพิ่มรูปภาพ")).toBeNull();
  });

  it("a gallery: the chosen picture big, a thumbnail for each", () => {
    renderList([gallery]);
    const imgs = Array.from(block("g1").querySelectorAll("img"));
    const thumbs = imgs.filter((i) => i.getAttribute("sizes") === "96px");
    expect(thumbs).toHaveLength(2);
    expect(thumbs.map((i) => i.getAttribute("alt"))).toEqual([`${ALT} – รูปที่ 1`, `${ALT} – รูปที่ 2`]);
    const big = imgs.filter((i) => i.getAttribute("sizes") !== "96px" && !i.className.includes("opacity-0"));
    expect(big).toHaveLength(1);
    expect(big[0].getAttribute("alt")).toBe(`${ALT} – รูปที่ 1`);
  });

  it("a YouTube block: the embed for its link, nothing when the link is empty", () => {
    renderList([youtube, { id: "y2", type: "youtube", youtubeUrl: "" }]);
    expect(within(block("y1")).getByTestId("youtube").getAttribute("data-url")).toBe(YOUTUBE);
    expect(within(block("y2")).queryByTestId("youtube")).toBeNull();
    expect(block("y2").querySelector("input")).toBeNull();
    expect(block("y2").textContent).toBe("");
  });

  it("has none of the edit controls", () => {
    renderList(ALL);
    expect(screen.queryByTitle("เลื่อนบล็อกขึ้น")).toBeNull();
    expect(screen.queryByTitle("เลื่อนบล็อกลง")).toBeNull();
    expect(screen.queryByTitle("ลบบล็อกนี้")).toBeNull();
    expect(screen.queryByText("↕ ระยะห่างล่าง")).toBeNull();
    expect(screen.queryByText("🔍 ขนาดรูป")).toBeNull();
    expect(screen.queryByText("🔄 เปลี่ยนรูป")).toBeNull();
    expect(screen.queryByText(/เพิ่มรูปภาพ \(/)).toBeNull();
    expect(screen.queryByTestId("rich:พิมพ์ข้อความของคุณที่นี่...")).toBeNull();
    expect(document.querySelector('input[type="url"]')).toBeNull();
  });

  it("the enlarge button of an image block opens ITS picture through onOpenPicture, once", () => {
    const { onOpenPicture } = renderList([image]);
    const button = within(block("i1")).getByTestId("enlarge-picture");
    expect(button.getAttribute("aria-label")).toBe("ขยายภาพ");
    expect(button.getAttribute("title")).toBe("ขยายภาพ");
    fireEvent.click(button);
    expect(onOpenPicture).toHaveBeenCalledTimes(1);
    expect(onOpenPicture).toHaveBeenCalledWith(PHOTO);
  });

  it("the picture itself opens it too, and so does a text-image block's", () => {
    const { onOpenPicture } = renderList([image, textImage]);
    fireEvent.click(block("i1").querySelector("img")!);
    expect(onOpenPicture).toHaveBeenLastCalledWith(PHOTO);
    fireEvent.click(within(block("ti1")).getByTestId("enlarge-picture"));
    expect(onOpenPicture).toHaveBeenLastCalledWith(SIDE);
    expect(onOpenPicture).toHaveBeenCalledTimes(2);
  });

  it("a gallery opens its OWN viewer: onOpenPicture is not called", async () => {
    const { onOpenPicture } = renderList([gallery]);
    fireEvent.click(within(block("g1")).getByTestId("enlarge-picture"));
    expect(await screen.findByTestId("picture-viewer")).toBeInTheDocument();
    expect(onOpenPicture).not.toHaveBeenCalled();
  });

  it("an image block still uploading shows a spinner, not the picture", () => {
    renderList([image], { uploadingBlockId: "i1" });
    expect(block("i1").querySelector("img")).toBeNull();
    expect(block("i1").querySelector(".animate-spin")).not.toBeNull();
  });
});

// ─── what the admin edits ────────────────────────────────────────────────────

describe("ContentBlockList — edit mode", () => {
  it("every block is a dashed card with ▲ ▼ ✕, and no visitor padding", async () => {
    renderList(ALL, { editing: true });
    await editControlsLoaded();
    for (const id of blockIds()) {
      expect(block(id).className).toContain("border-dashed");
      expect(block(id).className).not.toContain("py-2");
      expect(within(block(id)).getByTitle("เลื่อนบล็อกขึ้น")).toBeInTheDocument();
      expect(within(block(id)).getByTitle("เลื่อนบล็อกลง")).toBeInTheDocument();
      expect(within(block(id)).getByTitle("ลบบล็อกนี้")).toBeInTheDocument();
    }
  });

  it("▲ is off on the first block and ▼ on the last, both on in between", async () => {
    renderList(ALL, { editing: true });
    await editControlsLoaded();
    const up = (id: string) => within(block(id)).getByTitle("เลื่อนบล็อกขึ้น") as HTMLButtonElement;
    const down = (id: string) => within(block(id)).getByTitle("เลื่อนบล็อกลง") as HTMLButtonElement;
    expect(up("t1").disabled).toBe(true);
    expect(down("t1").disabled).toBe(false);
    expect(up("ti1").disabled).toBe(false);
    expect(down("ti1").disabled).toBe(false);
    expect(up("y1").disabled).toBe(false);
    expect(down("y1").disabled).toBe(true);
  });

  it("a single block can be moved neither way", async () => {
    renderList([text], { editing: true });
    await editControlsLoaded();
    expect((screen.getByTitle("เลื่อนบล็อกขึ้น") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTitle("เลื่อนบล็อกลง") as HTMLButtonElement).disabled).toBe(true);
  });

  it("▲ and ▼ say which block to move which way; they never change the list themselves", async () => {
    const { onMoveBlock } = renderList(ALL, { editing: true });
    await editControlsLoaded();
    fireEvent.click(within(block("ti1")).getByTitle("เลื่อนบล็อกขึ้น"));
    expect(onMoveBlock).toHaveBeenLastCalledWith("ti1", "up");
    fireEvent.click(within(block("ti1")).getByTitle("เลื่อนบล็อกลง"));
    expect(onMoveBlock).toHaveBeenLastCalledWith("ti1", "down");
    expect(onMoveBlock).toHaveBeenCalledTimes(2);
    expect(blockIds()).toEqual(["t1", "i1", "ti1", "g1", "y1"]);
  });

  it("✕ hands the whole block to onDeleteBlock (the page asks before deleting)", async () => {
    const { onDeleteBlock } = renderList(ALL, { editing: true });
    await editControlsLoaded();
    fireEvent.click(within(block("i1")).getByTitle("ลบบล็อกนี้"));
    expect(onDeleteBlock).toHaveBeenCalledTimes(1);
    expect(onDeleteBlock).toHaveBeenCalledWith(image);
    expect(blockIds()).toContain("i1");
  });

  it("a text block: the editor with the content tools, and its text and source go to onBlockText", async () => {
    const { onBlockText } = renderList([text], { editing: true });
    const editor = await screen.findByTestId("rich:พิมพ์ข้อความของคุณที่นี่...");
    expect(editor.getAttribute("data-content-tools")).toBe("yes");
    expect((editor as HTMLInputElement).value).toBe(text.content);
    expect(block("t1").querySelector(".content-body")).toBeNull();
    fireEvent.change(editor, { target: { value: "พิมพ์ใหม่" } });
    expect(onBlockText).toHaveBeenLastCalledWith("t1", "พิมพ์ใหม่", "user");
    fireEvent.click(within(block("t1")).getByTestId("rewrite"));
    expect(onBlockText).toHaveBeenLastCalledWith("t1", `<p>${text.content}</p>`, "api");
    expect(onBlockText).toHaveBeenCalledTimes(2);
  });

  it("a text-image block: its editor reports under ITS id", async () => {
    const { onBlockText } = renderList([text, textImage], { editing: true });
    await screen.findAllByTestId("rich:พิมพ์ข้อความของคุณที่นี่...");
    const editor = within(block("ti1")).getByTestId("rich:พิมพ์ข้อความของคุณที่นี่...");
    expect(editor.getAttribute("data-content-tools")).toBe("yes");
    fireEvent.change(editor, { target: { value: "ใหม่" } });
    expect(onBlockText).toHaveBeenCalledWith("ti1", "ใหม่", "user");
  });

  it("an image block: เปลี่ยนรูป asks the page to pick a picture for THIS block", async () => {
    const { onPickPicture } = renderList([text, image], { editing: true });
    await editControlsLoaded();
    fireEvent.click(within(block("i1")).getByText("🔄 เปลี่ยนรูป"));
    expect(onPickPicture).toHaveBeenCalledTimes(1);
    expect(onPickPicture).toHaveBeenCalledWith("i1");
  });

  it("an image block: no enlarge button, no zoom cursor, and a click on the picture opens nothing", async () => {
    const { onOpenPicture } = renderList([image], { editing: true });
    await editControlsLoaded();
    expect(screen.queryByTestId("enlarge-picture")).toBeNull();
    const img = block("i1").querySelector("img")!;
    expect((img.parentElement as HTMLElement).className).not.toContain("cursor-zoom-in");
    expect((img.parentElement as HTMLElement).style.width).toBe("50%");
    fireEvent.click(img);
    expect(onOpenPicture).not.toHaveBeenCalled();
  });

  it("an image block: the size control changes imageWidth in steps of 5, between 25 and 100", async () => {
    const { onUpdateBlock } = renderList([image], { editing: true });
    await editControlsLoaded();
    const size = within(within(block("i1")).getByText("🔍 ขนาดรูป").parentElement as HTMLElement);
    expect(size.getByText("50%")).toBeInTheDocument();
    fireEvent.click(size.getByLabelText("เพิ่มขนาด"));
    expect(onUpdateBlock).toHaveBeenLastCalledWith("i1", { imageWidth: 55 });
    fireEvent.click(size.getByLabelText("ลดขนาด"));
    expect(onUpdateBlock).toHaveBeenLastCalledWith("i1", { imageWidth: 45 });
  });

  it("a text-image block: the side dropdown changes imagePosition (the stored words, left / right)", async () => {
    const { onUpdateBlock } = renderList([textImage], { editing: true });
    await editControlsLoaded();
    const trigger = await within(block("ti1")).findByRole("button", { name: "รูปอยู่ซ้าย" });
    fireEvent.click(trigger);
    // The panel is portalled to <body>, outside the block.
    fireEvent.click(await screen.findByRole("button", { name: "รูปอยู่ขวา" }));
    expect(onUpdateBlock).toHaveBeenLastCalledWith("ti1", { imagePosition: "right" });
  });

  it("a text-image block with a picture: เปลี่ยนรูป and the size control; with none: + เพิ่มรูปภาพ", async () => {
    const { onPickPicture, rerender, ...h } = renderList([textImage], { editing: true });
    await editControlsLoaded();
    expect(within(block("ti1")).getByText("🔍 ขนาดรูป")).toBeInTheDocument();
    fireEvent.click(within(block("ti1")).getByText("🔄 เปลี่ยนรูป"));
    expect(onPickPicture).toHaveBeenLastCalledWith("ti1");
    expect(within(block("ti1")).queryByText("+ เพิ่มรูปภาพ")).toBeNull();

    rerender(
      <ContentBlockList
        blocks={[{ ...textImage, imageUrl: "" }]}
        editing
        imageAlt={ALT}
        uploadingBlockId={null}
        onUpdateBlock={h.onUpdateBlock}
        onBlockText={h.onBlockText}
        onMoveBlock={h.onMoveBlock}
        onDeleteBlock={h.onDeleteBlock}
        onPickPicture={onPickPicture}
        onPickGalleryPictures={h.onPickGalleryPictures}
        onOpenPicture={h.onOpenPicture}
      />
    );
    expect(within(block("ti1")).queryByText("🔄 เปลี่ยนรูป")).toBeNull();
    expect(within(block("ti1")).queryByText("🔍 ขนาดรูป")).toBeNull();
    fireEvent.click(within(block("ti1")).getByText("+ เพิ่มรูปภาพ"));
    expect(onPickPicture).toHaveBeenLastCalledWith("ti1");
  });

  it("a text-image block still uploading says กำลังอัปโหลด... in place of the picture", async () => {
    renderList([textImage], { editing: true, uploadingBlockId: "ti1" });
    await editControlsLoaded();
    expect(block("ti1").querySelector("img")).toBeNull();
    expect(within(block("ti1")).getByText("กำลังอัปโหลด...")).toBeInTheDocument();
  });

  it("every block has the gap-below control: it changes spacingBelow in steps of 4, from 16 when unset", async () => {
    const { onUpdateBlock } = renderList([text, textImage], { editing: true });
    await editControlsLoaded();
    const gap = (id: string) => within(within(block(id)).getByText("↕ ระยะห่างล่าง").parentElement as HTMLElement);
    expect(gap("t1").getByText("16px")).toBeInTheDocument();
    expect(gap("ti1").getByText("32px")).toBeInTheDocument();
    fireEvent.click(gap("t1").getByLabelText("เพิ่มขนาด"));
    expect(onUpdateBlock).toHaveBeenLastCalledWith("t1", { spacingBelow: 20 });
    fireEvent.click(gap("ti1").getByLabelText("ลดขนาด"));
    expect(onUpdateBlock).toHaveBeenLastCalledWith("ti1", { spacingBelow: 28 });
  });

  it("the gap below shows live: the wrapper's margin follows spacingBelow in edit mode too", async () => {
    renderList([text, textImage], { editing: true });
    await editControlsLoaded();
    expect(block("t1").style.marginBottom).toBe("16px");
    expect(block("ti1").style.marginBottom).toBe("32px");
  });

  it("a gallery: ✕ on a thumbnail takes that picture off the list and keeps a valid selection", async () => {
    const { onUpdateBlock } = renderList([{ ...gallery, selectedImageIndex: 1 }], { editing: true });
    await editControlsLoaded();
    const crosses = within(block("g1")).getAllByText("✕").filter((b) => !b.getAttribute("title"));
    expect(crosses).toHaveLength(2);
    fireEvent.click(crosses[1]);
    expect(onUpdateBlock).toHaveBeenLastCalledWith("g1", { imageUrls: [FRONT], selectedImageIndex: 0 });
    fireEvent.click(crosses[0]);
    expect(onUpdateBlock).toHaveBeenLastCalledWith("g1", { imageUrls: [SPEC], selectedImageIndex: 0 });
  });

  it("a gallery: a thumbnail picks the shown picture through onUpdateBlock (nothing is kept inside)", async () => {
    const { onUpdateBlock } = renderList([gallery], { editing: true });
    await editControlsLoaded();
    const thumbs = Array.from(block("g1").querySelectorAll("img")).filter((i) => i.getAttribute("sizes") === "96px");
    fireEvent.click(thumbs[1].closest("div[class*='cursor-pointer']")!);
    expect(onUpdateBlock).toHaveBeenLastCalledWith("g1", { selectedImageIndex: 1 });
  });

  it("a gallery: the add button shows the count and asks the page to pick pictures for THIS gallery", async () => {
    const { onPickGalleryPictures } = renderList([text, gallery], { editing: true });
    await editControlsLoaded();
    const add = within(block("g1")).getByRole("button", { name: "➕ เพิ่มรูปภาพ (2/10)" });
    fireEvent.click(add);
    expect(onPickGalleryPictures).toHaveBeenCalledTimes(1);
    expect(onPickGalleryPictures).toHaveBeenCalledWith("g1");
  });

  it("a gallery of ten has no add button, and a gallery being uploaded to has it off with a spinner", async () => {
    const ten = Array.from({ length: 10 }, (_, i) => `${BASE}/p${i}.jpg`);
    const { rerender, ...h } = renderList([{ ...gallery, imageUrls: ten }], { editing: true });
    await editControlsLoaded();
    expect(screen.queryByText(/เพิ่มรูปภาพ \(/)).toBeNull();

    rerender(
      <ContentBlockList
        blocks={[gallery]}
        editing
        imageAlt={ALT}
        uploadingBlockId="g1"
        onUpdateBlock={h.onUpdateBlock}
        onBlockText={h.onBlockText}
        onMoveBlock={h.onMoveBlock}
        onDeleteBlock={h.onDeleteBlock}
        onPickPicture={h.onPickPicture}
        onPickGalleryPictures={h.onPickGalleryPictures}
        onOpenPicture={h.onOpenPicture}
      />
    );
    const busy = within(block("g1")).getByRole("button", { name: "กำลังอัปโหลด..." }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
  });

  it("a gallery: no enlarge button while editing", async () => {
    renderList([gallery], { editing: true });
    await editControlsLoaded();
    expect(screen.queryByTestId("enlarge-picture")).toBeNull();
  });

  it("a YouTube block: the link box shows the link, typing in it goes to onUpdateBlock", async () => {
    const { onUpdateBlock } = renderList([youtube], { editing: true });
    await editControlsLoaded();
    const box = block("y1").querySelector<HTMLInputElement>('input[type="url"]')!;
    expect(box.value).toBe(YOUTUBE);
    expect(within(block("y1")).getByTestId("youtube")).toBeInTheDocument();
    fireEvent.change(box, { target: { value: "https://youtu.be/abc" } });
    expect(onUpdateBlock).toHaveBeenLastCalledWith("y1", { youtubeUrl: "https://youtu.be/abc" });
  });

  it("a YouTube block with no link yet: the box, and a note where the preview will be", async () => {
    renderList([{ id: "y2", type: "youtube" }], { editing: true });
    await editControlsLoaded();
    expect(block("y2").querySelector<HTMLInputElement>('input[type="url"]')!.value).toBe("");
    expect(within(block("y2")).getByText("วางลิงก์ YouTube ด้านบนเพื่อดูตัวอย่าง")).toBeInTheDocument();
    expect(within(block("y2")).queryByTestId("youtube")).toBeNull();
  });
});

// ─── the empty list ──────────────────────────────────────────────────────────

describe("ContentBlockList — no blocks", () => {
  it.each([false, true])("says ไม่มีบล็อกใดแล้ว (editing: %s)", (editing) => {
    renderList([], { editing });
    expect(screen.getByText("ไม่มีบล็อกใดแล้ว")).toBeInTheDocument();
    expect(blockIds()).toEqual([]);
  });

  it("does not say it when there is a block", () => {
    renderList([text]);
    expect(screen.queryByText("ไม่มีบล็อกใดแล้ว")).toBeNull();
  });
});

describe("ContentBlockList — emptyEditing: what an editor shows while the page has no block", () => {
  const start = <div data-testid="start-here">เริ่มที่นี่</div>;

  function renderEmpty(opts: { editing: boolean; blocks?: ContentBlock[]; emptyEditing?: React.ReactNode }) {
    return render(
      <ContentBlockList
        blocks={opts.blocks ?? []}
        editing={opts.editing}
        imageAlt={ALT}
        uploadingBlockId={null}
        emptyEditing={opts.emptyEditing}
        {...handlers()}
      />
    );
  }

  it("editing with no blocks: it replaces the old empty state", () => {
    renderEmpty({ editing: true, emptyEditing: start });
    expect(screen.getByTestId("start-here")).toBeInTheDocument();
    expect(screen.queryByText("ไม่มีบล็อกใดแล้ว")).toBeNull();
  });

  it("editing with no blocks and nothing given: the old empty state, as before", () => {
    renderEmpty({ editing: true });
    expect(screen.getByText("ไม่มีบล็อกใดแล้ว")).toBeInTheDocument();
  });

  it("not editing: the visitor's empty state does not change, whatever is given", () => {
    renderEmpty({ editing: false, emptyEditing: start });
    expect(screen.getByText("ไม่มีบล็อกใดแล้ว")).toBeInTheDocument();
    expect(screen.queryByTestId("start-here")).toBeNull();
  });

  it("editing with a block: not shown", async () => {
    renderEmpty({ editing: true, blocks: [text], emptyEditing: start });
    await editControlsLoaded();
    expect(screen.queryByTestId("start-here")).toBeNull();
    expect(screen.queryByText("ไม่มีบล็อกใดแล้ว")).toBeNull();
  });
});

// ─── the parts the page keeps using ──────────────────────────────────────────

describe("columnSizes — the `sizes` of a picture, worked from the content column", () => {
  it("lists the column at each width the page widens to (896 / 1024 / 1152 px of content)", () => {
    expect(columnSizes("(max-width: 1023px) 100vw", (column) => column - 32)).toBe(
      "(max-width: 1023px) 100vw, (max-width: 1279px) 864px, (max-width: 1535px) 992px, 1120px"
    );
  });

  it("rounds to whole pixels", () => {
    expect(columnSizes("100vw", (column) => column / 3)).toBe("100vw, (max-width: 1279px) 299px, (max-width: 1535px) 341px, 384px");
  });
});

describe("the heavy parts are loaded on demand", () => {
  const read = (file: string) => fs.readFileSync(path.resolve(__dirname, "../../app/components/contentBlocks", file), "utf8");

  it("ContentBlockList imports the editor, the range control and the dropdown with next/dynamic and ssr: false", () => {
    const src = read("ContentBlockList.tsx");
    for (const name of ["RichTextEditor", "BlockRangeControl", "SearchableDropdown"]) {
      expect(src).toMatch(new RegExp(`dynamic\\(\\(\\) => import\\("\\.\\./${name}"\\), \\{ ssr: false \\}\\)`));
      expect(src).not.toMatch(new RegExp(`^import (?!type ).* from "\\.\\./${name}"`, "m"));
    }
  });

  it("GalleryViewer imports the full-screen viewer with next/dynamic and ssr: false, never statically", () => {
    const src = read("GalleryViewer.tsx");
    expect(src).toMatch(/dynamic\(\(\) => import\("\.\.\/PictureViewer"\), \{ ssr: false \}\)/);
    expect(src).not.toMatch(/^import (?!type ).* from "\.\.\/PictureViewer"/m);
  });
});
