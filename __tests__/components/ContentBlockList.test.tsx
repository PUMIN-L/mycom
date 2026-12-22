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
import { BLOCK_TYPE_LABELS } from "@/app/components/contentBlocks/addBlockButtons";
import { columnSizes } from "@/app/components/contentBlocks/columnSizes";
import { richTextBlockHtml } from "@/app/lib/richTextDisplay";
import type { ContentBlock, SpecRow } from "@/app/lib/types";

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

/** The six "add a block" handlers a page hands to the list for its "+ เพิ่มตรงนี้" rows. */
function addHandlers(addingImage = false) {
  return {
    onAddText: vi.fn(),
    onAddImage: vi.fn(),
    addingImage,
    onAddTextImage: vi.fn(),
    onAddGallery: vi.fn(),
    onAddYoutube: vi.fn(),
    onAddSpecTable: vi.fn(),
  };
}

function renderList(
  blocks: ContentBlock[],
  opts: { editing?: boolean; uploadingBlockId?: string | null; addBlockHandlers?: ReturnType<typeof addHandlers> } = {}
) {
  const h = handlers();
  const view = render(
    <ContentBlockList
      blocks={blocks}
      editing={opts.editing ?? false}
      imageAlt={ALT}
      uploadingBlockId={opts.uploadingBlockId ?? null}
      addBlockHandlers={opts.addBlockHandlers}
      {...h}
    />
  );
  return { ...view, ...h };
}

/** The edit controls of the frame: every block's ⚙ is there. (The editor and the range
 *  controls come from dynamic imports — wait for them with findBy…; the range controls
 *  only load once ⚙ is opened: openSettings.) */
const editControlsLoaded = async () => {
  await waitFor(() => expect(screen.getAllByTitle("ตั้งค่าบล็อกนี้").length).toBeGreaterThan(0));
};

const block = (id: string) => document.getElementById(`block-${id}`) as HTMLElement;
const blockIds = () => Array.from(document.querySelectorAll('[id^="block-"]')).map((el) => el.id.slice("block-".length));
/** A block's ⚙ button, and its settings panel (null while closed). */
const gear = (id: string) => within(block(id)).getByTitle("ตั้งค่าบล็อกนี้");
const panelOf = (id: string) => {
  const target = gear(id).getAttribute("aria-controls");
  return target ? document.getElementById(target) : null;
};
/** Press ⚙ and wait for the settings panel's range controls (loaded on demand). */
async function openSettings(id: string) {
  fireEvent.click(gear(id));
  await within(block(id)).findByText("↕ ระยะห่างล่าง");
  return panelOf(id) as HTMLElement;
}
/** The "+ เพิ่มตรงนี้" rows' buttons, top to bottom. */
const pills = () => screen.queryAllByRole("button", { name: "+ เพิ่มตรงนี้" });
const ADD_NAMES = [
  "📝 เพิ่มบล็อกข้อความ",
  "🖼️ เพิ่มรูปภาพ",
  "📝🖼️ เพิ่มข้อความและรูปภาพ",
  "🖼️🖼️ เพิ่มแกลลอรี่ (Gallery)",
  "▶️ เพิ่มลิงก์ YouTube",
  "📋 เพิ่มตารางสเปก",
];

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

  it("a text-image block with no picture yet is its text alone: no empty box (a visitor never sees one)", () => {
    renderList([{ ...textImage, imageUrl: "" }]);
    expect(within(block("ti1")).queryByText("ยังไม่มีรูปภาพ")).toBeNull();
    expect(within(block("ti1")).queryByText("+ เพิ่มรูปภาพ")).toBeNull();
    expect(block("ti1").querySelector("img")).toBeNull();
    expect(block("ti1").querySelector(".content-body")!.innerHTML).toBe(richTextBlockHtml(textImage.content));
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

  it("a YouTube block: the embed for its link, and no block at all when the link is empty", () => {
    renderList([youtube, { id: "y2", type: "youtube", youtubeUrl: "" }]);
    expect(within(block("y1")).getByTestId("youtube").getAttribute("data-url")).toBe(YOUTUBE);
    // Not drawn: no wrapper, no id (it used to leave an empty wrapper and its gap).
    expect(document.getElementById("block-y2")).toBeNull();
    expect(blockIds()).toEqual(["y1"]);
    expect(screen.getAllByTestId("youtube")).toHaveLength(1);
    expect(document.querySelector("input")).toBeNull();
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

  it("has no type label, no ⚙, no position buttons and no '+ เพิ่มตรงนี้' — even when the page hands the add handlers over", () => {
    const { container } = renderList(ALL, { addBlockHandlers: addHandlers() });
    expect(screen.queryByTitle("ตั้งค่าบล็อกนี้")).toBeNull();
    expect(screen.queryByText(/ตั้งค่า/)).toBeNull();
    expect(screen.queryByText("รูปอยู่ซ้าย")).toBeNull();
    expect(screen.queryByText("รูปอยู่ขวา")).toBeNull();
    expect(screen.queryByText("ตำแหน่งรูป")).toBeNull();
    expect(pills()).toHaveLength(0);
    expect(screen.queryByText(/เพิ่มตรงนี้/)).toBeNull();
    for (const { icon, name } of Object.values(BLOCK_TYPE_LABELS)) {
      expect(container.innerHTML).not.toContain(`${icon} ${name}`);
    }
    // No attribute of the new controls either.
    expect(container.innerHTML).not.toContain("aria-expanded");
    expect(container.innerHTML).not.toContain("aria-controls");
    expect(container.innerHTML).not.toContain("aria-pressed");
    // The only buttons a visitor has are the enlarge buttons of the pictures.
    const buttons = Array.from(container.querySelectorAll("button"));
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) expect(button.getAttribute("data-testid")).toBe("enlarge-picture");
  });

  it("is the same HTML whether or not the page hands the add handlers over (the visitor's page is not touched)", () => {
    const without = renderList(ALL);
    const htmlWithout = without.container.innerHTML;
    without.unmount();
    const withHandlers = renderList(ALL, { addBlockHandlers: addHandlers() });
    expect(withHandlers.container.innerHTML).toBe(htmlWithout);
  });

  it("the wrappers keep the classes they always had: py-2, the gap below, nothing of the edit frame", () => {
    renderList(ALL);
    for (const id of blockIds()) {
      expect(block(id).className).toBe("relative group transition-all duration-300 py-2");
      expect(block(id).firstElementChild?.tagName).not.toBe("BUTTON");
    }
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

describe("ContentBlockList — edit mode: the frame's header", () => {
  const LABELS_BY_ID: Array<[string, string]> = [
    ["t1", "📝 ข้อความ"],
    ["i1", "🖼️ รูปภาพ"],
    ["ti1", "📝🖼️ ข้อความและรูปภาพ"],
    ["g1", "🖼️🖼️ แกลลอรี่"],
    ["y1", "▶️ วิดีโอ YouTube"],
  ];
  const header = (id: string) => block(id).firstElementChild as HTMLElement;

  it("every block is a dashed card with ▲ ▼ ⚙ ✕, and no visitor padding", async () => {
    renderList(ALL, { editing: true });
    await editControlsLoaded();
    for (const id of blockIds()) {
      expect(block(id).className).toContain("border-dashed");
      expect(block(id).className).not.toContain("py-2");
      expect(within(block(id)).getByTitle("เลื่อนบล็อกขึ้น")).toBeInTheDocument();
      expect(within(block(id)).getByTitle("เลื่อนบล็อกลง")).toBeInTheDocument();
      expect(within(block(id)).getByTitle("ตั้งค่าบล็อกนี้")).toBeInTheDocument();
      expect(within(block(id)).getByTitle("ลบบล็อกนี้")).toBeInTheDocument();
    }
  });

  it("the frame is p-4 on a phone and p-6 from sm (edit mode only)", async () => {
    renderList(ALL, { editing: true });
    await editControlsLoaded();
    for (const id of blockIds()) {
      expect(block(id).className).toContain("p-4 sm:p-6");
      expect(block(id).className).not.toMatch(/(?:^|\s)p-6(?:\s|$)/);
    }
  });

  it("the type names live in ONE constant, in Thai, with the icons the add buttons use", () => {
    expect(BLOCK_TYPE_LABELS).toEqual({
      text: { icon: "📝", name: "ข้อความ" },
      image: { icon: "🖼️", name: "รูปภาพ" },
      "text-image": { icon: "📝🖼️", name: "ข้อความและรูปภาพ" },
      gallery: { icon: "🖼️🖼️", name: "แกลลอรี่" },
      youtube: { icon: "▶️", name: "วิดีโอ YouTube" },
      "spec-table": { icon: "📋", name: "ตารางสเปก" },
    });
  });

  it.each(LABELS_BY_ID)("block %s says what it is: %s, at the left of its header", async (id, label) => {
    renderList(ALL, { editing: true });
    await editControlsLoaded();
    const text = within(header(id)).getByText(label);
    expect(text).toBeInTheDocument();
    // The label comes before the buttons.
    const firstButton = header(id).querySelector("button") as HTMLElement;
    expect(text.compareDocumentPosition(firstButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // …and only the block's own type: no other block's label inside this frame.
    for (const [otherId, other] of LABELS_BY_ID) {
      if (otherId !== id) expect(within(block(id)).queryByText(other)).toBeNull();
    }
  });

  it("the header is the first thing in the frame: the label, then ▲ ▼ ⚙ ✕ in that order", async () => {
    renderList(ALL, { editing: true });
    await editControlsLoaded();
    for (const id of blockIds()) {
      const buttons = Array.from(header(id).querySelectorAll("button"));
      expect(buttons.map((b) => b.getAttribute("title"))).toEqual([
        "เลื่อนบล็อกขึ้น",
        "เลื่อนบล็อกลง",
        "ตั้งค่าบล็อกนี้",
        "ลบบล็อกนี้",
      ]);
      expect(buttons.map((b) => b.textContent?.replace(/\s+/g, ""))).toEqual(["▲", "▼", "⚙ตั้งค่า", "✕"]);
    }
  });

  it("each header button says what it does to a screen reader too (aria-label = title), and is a type=button", async () => {
    renderList(ALL, { editing: true });
    await editControlsLoaded();
    for (const id of blockIds()) {
      for (const button of Array.from(header(id).querySelectorAll("button"))) {
        expect(button.getAttribute("type")).toBe("button");
        expect(button.getAttribute("aria-label")).toBe(button.getAttribute("title"));
        expect(button.getAttribute("aria-label")).toBeTruthy();
      }
    }
    expect(within(block("t1")).getByRole("button", { name: "ตั้งค่าบล็อกนี้" })).toBeInTheDocument();
    expect(within(block("t1")).getByRole("button", { name: "ลบบล็อกนี้" })).toBeInTheDocument();
  });

  it("the buttons are 32×32 and never shrink; the label is the one that gives way (truncates)", async () => {
    renderList(ALL, { editing: true });
    await editControlsLoaded();
    for (const id of blockIds()) {
      for (const button of Array.from(header(id).querySelectorAll("button"))) {
        expect(button.className).toContain("w-8");
        expect(button.className).toContain("h-8");
        expect(button.className).toContain("shrink-0");
      }
      const label = within(header(id)).getByText(LABELS_BY_ID.find(([x]) => x === id)![1]);
      expect(label.className).toContain("truncate");
      expect(label.parentElement!.className).toContain("min-w-0");
      const buttons = (header(id).querySelector("button") as HTMLElement).parentElement as HTMLElement;
      expect(buttons.className).toContain("shrink-0");
      expect(buttons.className).not.toContain("flex-wrap");
    }
  });

  it("✕ stays red; ▲ ▼ stay grey, and nothing floats on the frame's corners any more", async () => {
    renderList(ALL, { editing: true });
    await editControlsLoaded();
    const id = "i1";
    expect(within(block(id)).getByTitle("ลบบล็อกนี้").className).toContain("bg-red-100");
    expect(within(block(id)).getByTitle("ลบบล็อกนี้").className).toContain("text-red-500");
    expect(within(block(id)).getByTitle("เลื่อนบล็อกขึ้น").className).toContain("text-gray-500");
    expect(block(id).querySelector('[class*="-top-3"]')).toBeNull();
    expect(block(id).querySelector('[class*="-right-3"]')).toBeNull();
  });

  it("⚙ shows ⚙ ตั้งค่า from sm up and only ⚙ below", async () => {
    renderList([text], { editing: true });
    await editControlsLoaded();
    const button = gear("t1");
    expect(button.className).toContain("sm:w-auto");
    const word = within(button).getByText("ตั้งค่า");
    expect(word.className).toContain("hidden");
    expect(word.className).toContain("sm:inline");
    expect(within(button).getByText("⚙").className).not.toContain("hidden");
  });

});

describe("ContentBlockList — edit mode", () => {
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

  it("an image block: the size control (in ⚙) changes imageWidth in steps of 5, between 25 and 100", async () => {
    const { onUpdateBlock } = renderList([image], { editing: true });
    await editControlsLoaded();
    const panel = await openSettings("i1");
    const size = within(within(panel).getByText("🔍 ขนาดรูป").parentElement as HTMLElement);
    expect(size.getByText("50%")).toBeInTheDocument();
    fireEvent.click(size.getByLabelText("เพิ่มขนาด"));
    expect(onUpdateBlock).toHaveBeenLastCalledWith("i1", { imageWidth: 55 });
    fireEvent.click(size.getByLabelText("ลดขนาด"));
    expect(onUpdateBlock).toHaveBeenLastCalledWith("i1", { imageWidth: 45 });
    const range = within(panel).getByText("🔍 ขนาดรูป").parentElement!.querySelector<HTMLInputElement>('input[type="range"]')!;
    expect([range.min, range.max, range.step]).toEqual(["25", "100", "5"]);
  });

  it("a text-image block: the picture's side is two buttons (not a dropdown); the chosen one is pressed and orange", async () => {
    const { onUpdateBlock } = renderList([textImage], { editing: true });
    await editControlsLoaded();
    const panel = await openSettings("ti1");
    const group = within(panel).getByRole("group", { name: "ตำแหน่งรูป" });
    const buttons = within(group).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["รูปอยู่ซ้าย", "รูปอยู่ขวา"]);
    for (const button of buttons) expect(button.getAttribute("type")).toBe("button");
    const [left, right] = buttons;
    expect(left.getAttribute("aria-pressed")).toBe("true"); // textImage.imagePosition is "left"
    expect(right.getAttribute("aria-pressed")).toBe("false");
    expect(left.className).toContain("bg-orange-500");
    expect(right.className).toContain("bg-white");
    expect(right.className).not.toContain("bg-orange-500");
    // Nothing of the old dropdown: no portal, no list box, no search.
    expect(document.querySelector('[role="listbox"]')).toBeNull();
    expect(within(block("ti1")).queryByRole("combobox")).toBeNull();
    fireEvent.click(right);
    expect(onUpdateBlock).toHaveBeenLastCalledWith("ti1", { imagePosition: "right" });
    fireEvent.click(left);
    expect(onUpdateBlock).toHaveBeenLastCalledWith("ti1", { imagePosition: "left" });
    expect(onUpdateBlock).toHaveBeenCalledTimes(2);
  });

  it("a text-image block with no imagePosition counts as 'right' (as the page always has)", async () => {
    const { onUpdateBlock } = renderList([{ ...textImage, imagePosition: undefined }], { editing: true });
    await editControlsLoaded();
    const panel = await openSettings("ti1");
    expect(within(panel).getByRole("button", { name: "รูปอยู่ขวา" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(panel).getByRole("button", { name: "รูปอยู่ซ้าย" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(within(panel).getByRole("button", { name: "รูปอยู่ซ้าย" }));
    expect(onUpdateBlock).toHaveBeenLastCalledWith("ti1", { imagePosition: "left" });
  });

  it("the position buttons follow the block: after the page sets it to right, right is the pressed one", async () => {
    const { rerender, ...h } = renderList([textImage], { editing: true });
    await editControlsLoaded();
    const panel = await openSettings("ti1");
    const pressed = () => within(panel).getAllByRole("button", { pressed: true }).map((b) => b.textContent);
    expect(pressed()).toEqual(["รูปอยู่ซ้าย"]);
    rerender(
      <ContentBlockList
        blocks={[{ ...textImage, imagePosition: "right" }]}
        editing
        imageAlt={ALT}
        uploadingBlockId={null}
        onUpdateBlock={h.onUpdateBlock}
        onBlockText={h.onBlockText}
        onMoveBlock={h.onMoveBlock}
        onDeleteBlock={h.onDeleteBlock}
        onPickPicture={h.onPickPicture}
        onPickGalleryPictures={h.onPickGalleryPictures}
        onOpenPicture={h.onOpenPicture}
      />
    );
    expect(pressed()).toEqual(["รูปอยู่ขวา"]);
  });

  it("a text-image block with a picture: เปลี่ยนรูป (outside ⚙) and the size control (inside); with none: + เพิ่มรูปภาพ", async () => {
    const { onPickPicture, rerender, ...h } = renderList([textImage], { editing: true });
    await editControlsLoaded();
    // เปลี่ยนรูป is an action, not a setting: there with ⚙ closed.
    expect(gear("ti1").getAttribute("aria-expanded")).toBe("false");
    expect(within(block("ti1")).queryByText("🔍 ขนาดรูป")).toBeNull();
    fireEvent.click(within(block("ti1")).getByText("🔄 เปลี่ยนรูป"));
    expect(onPickPicture).toHaveBeenLastCalledWith("ti1");
    expect(within(block("ti1")).queryByText("+ เพิ่มรูปภาพ")).toBeNull();
    const panel = await openSettings("ti1");
    expect(within(panel).getByText("🔍 ขนาดรูป")).toBeInTheDocument();
    expect(within(panel).queryByText("🔄 เปลี่ยนรูป")).toBeNull();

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
    // No picture: no size control — the position and the gap stay.
    expect(within(block("ti1")).queryByText("🔍 ขนาดรูป")).toBeNull();
    expect(within(block("ti1")).getByRole("button", { name: "รูปอยู่ซ้าย" })).toBeInTheDocument();
    expect(within(block("ti1")).getByText("↕ ระยะห่างล่าง")).toBeInTheDocument();
    fireEvent.click(within(block("ti1")).getByText("+ เพิ่มรูปภาพ"));
    expect(onPickPicture).toHaveBeenLastCalledWith("ti1");
  });

  it("a text-image block still uploading says กำลังอัปโหลด... in place of the picture", async () => {
    renderList([textImage], { editing: true, uploadingBlockId: "ti1" });
    await editControlsLoaded();
    expect(block("ti1").querySelector("img")).toBeNull();
    expect(within(block("ti1")).getByText("กำลังอัปโหลด...")).toBeInTheDocument();
  });

  it("every block has the gap-below control (in ⚙): it changes spacingBelow in steps of 4, from 16 when unset", async () => {
    const { onUpdateBlock } = renderList([text, textImage], { editing: true });
    await editControlsLoaded();
    const gap = (id: string) => within(within(block(id)).getByText("↕ ระยะห่างล่าง").parentElement as HTMLElement);
    await openSettings("t1");
    await openSettings("ti1"); // one panel at a time: t1's closes
    expect(gap("ti1").getByText("32px")).toBeInTheDocument();
    fireEvent.click(gap("ti1").getByLabelText("ลดขนาด"));
    expect(onUpdateBlock).toHaveBeenLastCalledWith("ti1", { spacingBelow: 28 });
    await openSettings("t1");
    expect(gap("t1").getByText("16px")).toBeInTheDocument();
    fireEvent.click(gap("t1").getByLabelText("เพิ่มขนาด"));
    expect(onUpdateBlock).toHaveBeenLastCalledWith("t1", { spacingBelow: 20 });
    const range = within(block("t1")).getByText("↕ ระยะห่างล่าง").parentElement!.querySelector<HTMLInputElement>('input[type="range"]')!;
    expect([range.min, range.max, range.step]).toEqual(["0", "100", "4"]);
  });

  it("every type of block has the gap in ⚙ (image, gallery and YouTube too)", async () => {
    renderList([image, gallery, youtube], { editing: true });
    await editControlsLoaded();
    for (const id of ["i1", "g1", "y1"]) {
      const panel = await openSettings(id);
      expect(within(panel).getByText("↕ ระยะห่างล่าง")).toBeInTheDocument();
    }
  });

  it("a gallery and a YouTube block have the gap only: no size, no position", async () => {
    renderList([gallery, youtube], { editing: true });
    await editControlsLoaded();
    for (const id of ["g1", "y1"]) {
      const panel = await openSettings(id);
      expect(within(panel).queryByText("🔍 ขนาดรูป")).toBeNull();
      expect(within(panel).queryByText("ตำแหน่งรูป")).toBeNull();
      expect(within(panel).queryByRole("button", { name: /รูปอยู่/ })).toBeNull();
    }
  });

  it("a text block has the gap only too", async () => {
    renderList([text], { editing: true });
    await editControlsLoaded();
    const panel = await openSettings("t1");
    expect(within(panel).queryByText("🔍 ขนาดรูป")).toBeNull();
    expect(within(panel).queryByText("ตำแหน่งรูป")).toBeNull();
  });

  it("the gap below is not at the foot of the block any more: no dashed row of its own", async () => {
    renderList([text, image, textImage, gallery, youtube], { editing: true });
    await editControlsLoaded();
    for (const id of blockIds()) {
      expect(block(id).querySelector(".border-t.border-dashed")).toBeNull();
      expect(within(block(id)).queryByText("↕ ระยะห่างล่าง")).toBeNull();
    }
  });

  it("the gap below shows live: the wrapper's margin follows spacingBelow in edit mode too", async () => {
    renderList([text, textImage], { editing: true });
    await editControlsLoaded();
    expect(block("t1").style.marginBottom).toBe("16px");
    expect(block("ti1").style.marginBottom).toBe("32px");
  });

  // Editor step 3.4 changed these two. The ✕ on a thumbnail is now one of three always-visible buttons under
  // it (named "ลบรูปที่ N"), and a click on a thumbnail only previews it: the picture a visitor sees first
  // (selectedImageIndex) is set with "ตั้งเป็นรูปแรก". The tiles themselves are pinned in GalleryViewerEdit.test.
  it("a gallery: ✕ on a thumbnail takes that picture off the list and keeps a valid selection", async () => {
    const { onUpdateBlock } = renderList([{ ...gallery, selectedImageIndex: 1 }], { editing: true });
    await editControlsLoaded();
    const crosses = within(block("g1")).getAllByRole("button", { name: /^ลบรูปที่ \d+$/ });
    expect(crosses).toHaveLength(2);
    // The picture a visitor sees first (SPEC, 2nd) is the one that goes: the front one is first again.
    fireEvent.click(crosses[1]);
    expect(onUpdateBlock).toHaveBeenLastCalledWith("g1", { imageUrls: [FRONT], selectedImageIndex: 0 });
    // A picture BEFORE it goes: the first picture is still SPEC, now at 0.
    fireEvent.click(crosses[0]);
    expect(onUpdateBlock).toHaveBeenLastCalledWith("g1", { imageUrls: [SPEC], selectedImageIndex: 0 });
  });

  it("a gallery: a thumbnail only previews its picture — onUpdateBlock is called for nothing, selectedImageIndex stays", async () => {
    const { onUpdateBlock } = renderList([gallery], { editing: true });
    await editControlsLoaded();
    const thumbs = Array.from(block("g1").querySelectorAll("img")).filter((i) => i.getAttribute("sizes") === "96px");
    fireEvent.click(thumbs[1].closest("div[class*='cursor-pointer']")!);
    expect(onUpdateBlock).not.toHaveBeenCalled();
    const shown = Array.from(block("g1").querySelectorAll("img")).filter(
      (i) => i.getAttribute("sizes") !== "96px" && !i.className.includes("opacity-0")
    );
    expect(shown).toHaveLength(1);
    expect(shown[0].getAttribute("src")).toContain("spec");
  });

  it("a gallery: ตั้งเป็นรูปแรก is how selectedImageIndex is changed, through onUpdateBlock", async () => {
    const { onUpdateBlock } = renderList([gallery], { editing: true });
    await editControlsLoaded();
    fireEvent.click(within(block("g1")).getByRole("button", { name: "ตั้งเป็นรูปแรก" }));
    expect(onUpdateBlock).toHaveBeenLastCalledWith("g1", { imageUrls: [SPEC, FRONT], selectedImageIndex: 0 });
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

// ─── ⚙ ตั้งค่า ───────────────────────────────────────────────────────────────

describe("ContentBlockList — edit mode: ⚙ ตั้งค่า (the block's settings)", () => {
  it("is closed to start with: the three controls are nowhere on the page", async () => {
    renderList(ALL, { editing: true });
    await editControlsLoaded();
    expect(screen.queryByText("↕ ระยะห่างล่าง")).toBeNull();
    expect(screen.queryByText("🔍 ขนาดรูป")).toBeNull();
    expect(screen.queryByText("ตำแหน่งรูป")).toBeNull();
    expect(screen.queryByText("รูปอยู่ซ้าย")).toBeNull();
    expect(screen.queryByText("รูปอยู่ขวา")).toBeNull();
    for (const id of blockIds()) {
      expect(gear(id).getAttribute("aria-expanded")).toBe("false");
      expect(panelOf(id)).toBeNull();
    }
  });

  it("opening ⚙ shows the panel right under the header, INSIDE the frame (no portal)", async () => {
    renderList(ALL, { editing: true });
    await editControlsLoaded();
    const panel = await openSettings("i1");
    expect(panel).not.toBeNull();
    expect(panel.parentElement).toBe(block("i1"));
    expect(panel.previousElementSibling).toBe(block("i1").firstElementChild); // the header
    expect(block("i1").firstElementChild!.contains(gear("i1"))).toBe(true);
    expect(document.body.querySelectorAll('[role="dialog"], [role="menu"], [role="listbox"]')).toHaveLength(0);
  });

  it("⚙ has aria-expanded and aria-controls pointing at the panel's id; it looks pressed (orange) only while open", async () => {
    renderList([text, image], { editing: true });
    await editControlsLoaded();
    const closedClass = gear("i1").className;
    expect(closedClass).not.toContain("bg-orange-500");
    const panel = await openSettings("i1");
    expect(gear("i1").getAttribute("aria-expanded")).toBe("true");
    expect(gear("i1").getAttribute("aria-controls")).toBe(panel.id);
    expect(panel.id).toBeTruthy();
    expect(document.getElementById(panel.id)).toBe(panel);
    // the id never starts with "block-" (that is the frames' own prefix: scripts look for [id^="block-"])
    expect(panel.id.startsWith("block-")).toBe(false);
    expect(blockIds()).toEqual(["t1", "i1"]);
    expect(gear("i1").className).toContain("bg-orange-500");
    // the other block's ⚙ is untouched
    expect(gear("t1").getAttribute("aria-expanded")).toBe("false");
    expect(gear("t1").className).not.toContain("bg-orange-500");
  });

  it("two blocks never share a panel id", async () => {
    renderList([image, textImage], { editing: true });
    await editControlsLoaded();
    const first = gear("i1").getAttribute("aria-controls");
    const second = gear("ti1").getAttribute("aria-controls");
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    expect(first).not.toBe(second);
  });

  it("pressing ⚙ again closes it", async () => {
    renderList([image], { editing: true });
    await editControlsLoaded();
    await openSettings("i1");
    fireEvent.click(gear("i1"));
    expect(screen.queryByText("↕ ระยะห่างล่าง")).toBeNull();
    expect(screen.queryByText("🔍 ขนาดรูป")).toBeNull();
    expect(gear("i1").getAttribute("aria-expanded")).toBe("false");
    expect(panelOf("i1")).toBeNull();
    expect(gear("i1").className).not.toContain("bg-orange-500");
  });

  it("opening another block's ⚙ closes the first: one panel open at a time", async () => {
    renderList([text, image, textImage], { editing: true });
    await editControlsLoaded();
    await openSettings("t1");
    expect(gear("t1").getAttribute("aria-expanded")).toBe("true");
    await openSettings("i1");
    expect(gear("t1").getAttribute("aria-expanded")).toBe("false");
    expect(panelOf("t1")).toBeNull();
    expect(gear("i1").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getAllByText("↕ ระยะห่างล่าง")).toHaveLength(1);
    await openSettings("ti1");
    expect(gear("i1").getAttribute("aria-expanded")).toBe("false");
    expect(screen.getAllByText("↕ ระยะห่างล่าง")).toHaveLength(1);
    expect(within(block("ti1")).getByText("↕ ระยะห่างล่าง")).toBeInTheDocument();
  });

  it("the panel fits a narrow phone: its controls take a full line each below sm, and the position group may wrap", async () => {
    renderList([textImage], { editing: true });
    await editControlsLoaded();
    const panel = await openSettings("ti1");
    expect(panel.className).toContain("flex-wrap");
    // The two range controls fill the panel's width on a phone (BlockRangeControl is `w-full … sm:w-auto`).
    for (const label of ["🔍 ขนาดรูป", "↕ ระยะห่างล่าง"]) {
      const root = within(panel).getByText(label).parentElement as HTMLElement;
      expect(root.className).toContain("w-full");
      expect(root.className).toContain("sm:w-auto");
    }
    // The position group: label and two buttons; the label may go on its own line, the buttons stay together.
    const group = within(panel).getByRole("group", { name: "ตำแหน่งรูป" });
    expect(group.className).toContain("flex-wrap");
    const buttons = within(group).getAllByRole("button");
    expect(buttons).toHaveLength(2);
    // The two buttons share ONE inner row that does not wrap, so they never part, and neither breaks its own words.
    const row = buttons[0].parentElement as HTMLElement;
    expect(buttons[1].parentElement).toBe(row);
    expect(row).not.toBe(group);
    expect(row.className).toContain("flex");
    expect(row.className).not.toContain("flex-wrap");
    for (const button of buttons) expect(button.className).toContain("whitespace-nowrap");
  });

  it("an image block's panel: the size, then the gap", async () => {
    renderList([image], { editing: true });
    await editControlsLoaded();
    const panel = await openSettings("i1");
    const text = panel.textContent ?? "";
    expect(text.indexOf("🔍 ขนาดรูป")).toBeGreaterThanOrEqual(0);
    expect(text.indexOf("🔍 ขนาดรูป")).toBeLessThan(text.indexOf("↕ ระยะห่างล่าง"));
    expect(within(panel).queryByText("ตำแหน่งรูป")).toBeNull();
  });

  it("a text-image block with a picture: the size, the position (two buttons), then the gap — in that order", async () => {
    renderList([textImage], { editing: true });
    await editControlsLoaded();
    const panel = await openSettings("ti1");
    const text = panel.textContent ?? "";
    const size = text.indexOf("🔍 ขนาดรูป");
    const position = text.indexOf("ตำแหน่งรูป");
    const gap = text.indexOf("↕ ระยะห่างล่าง");
    expect(size).toBeGreaterThanOrEqual(0);
    expect(position).toBeGreaterThan(size);
    expect(gap).toBeGreaterThan(position);
    expect(within(panel).getByRole("button", { name: "รูปอยู่ซ้าย" })).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "รูปอยู่ขวา" })).toBeInTheDocument();
  });

  it("a text-image block without a picture: the position and the gap, no size", async () => {
    renderList([{ ...textImage, imageUrl: "" }], { editing: true });
    await editControlsLoaded();
    const panel = await openSettings("ti1");
    expect(within(panel).queryByText("🔍 ขนาดรูป")).toBeNull();
    expect(within(panel).getByText("ตำแหน่งรูป")).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "รูปอยู่ซ้าย" })).toBeInTheDocument();
    expect(within(panel).getByText("↕ ระยะห่างล่าง")).toBeInTheDocument();
  });

  it("เปลี่ยนรูป is an action, not a setting: visible with ⚙ closed, and it asks the page to pick a picture", async () => {
    const { onPickPicture } = renderList([image, textImage], { editing: true });
    await editControlsLoaded();
    const images = screen.getAllByText("🔄 เปลี่ยนรูป");
    expect(images).toHaveLength(2);
    expect(gear("i1").getAttribute("aria-expanded")).toBe("false");
    expect(gear("ti1").getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(within(block("i1")).getByText("🔄 เปลี่ยนรูป"));
    expect(onPickPicture).toHaveBeenLastCalledWith("i1");
    fireEvent.click(within(block("ti1")).getByText("🔄 เปลี่ยนรูป"));
    expect(onPickPicture).toHaveBeenLastCalledWith("ti1");
    expect(onPickPicture).toHaveBeenCalledTimes(2);
  });

  it("the settings stay open while the block's text is edited and while the block moves", async () => {
    const { rerender, ...h } = renderList([text, image], { editing: true });
    await editControlsLoaded();
    await openSettings("i1");
    rerender(
      <ContentBlockList
        blocks={[image, text]}
        editing
        imageAlt={ALT}
        uploadingBlockId={null}
        onUpdateBlock={h.onUpdateBlock}
        onBlockText={h.onBlockText}
        onMoveBlock={h.onMoveBlock}
        onDeleteBlock={h.onDeleteBlock}
        onPickPicture={h.onPickPicture}
        onPickGalleryPictures={h.onPickGalleryPictures}
        onOpenPicture={h.onOpenPicture}
      />
    );
    expect(blockIds()).toEqual(["i1", "t1"]);
    expect(gear("i1").getAttribute("aria-expanded")).toBe("true");
    expect(within(block("i1")).getByText("↕ ระยะห่างล่าง")).toBeInTheDocument();
  });

  it("every ⚙ is a type=button that sends nothing to the page by itself", async () => {
    const h = renderList(ALL, { editing: true });
    await editControlsLoaded();
    await openSettings("ti1");
    for (const id of blockIds()) expect(gear(id).getAttribute("type")).toBe("button");
    expect(h.onUpdateBlock).not.toHaveBeenCalled();
    expect(h.onMoveBlock).not.toHaveBeenCalled();
    expect(h.onDeleteBlock).not.toHaveBeenCalled();
  });
});

// ─── + เพิ่มตรงนี้ ────────────────────────────────────────────────────────────

describe("ContentBlockList — edit mode: + เพิ่มตรงนี้ (add a block at a place)", () => {
  const pillBefore = (index: number) => pills()[index];
  const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING;

  it("is one row above every block (the first one too), each before its own block in the DOM", async () => {
    renderList(ALL, { editing: true, addBlockHandlers: addHandlers() });
    await editControlsLoaded();
    expect(pills()).toHaveLength(ALL.length);
    ALL.forEach((b, i) => {
      // the pill is before its block…
      expect(pillBefore(i).compareDocumentPosition(block(b.id)) & FOLLOWING).toBeTruthy();
      // …and after the block above it.
      if (i > 0) expect(block(ALL[i - 1].id).compareDocumentPosition(pillBefore(i)) & FOLLOWING).toBeTruthy();
    });
  });

  it("is outside every block's own frame (the block-<id> element), a sibling of it", async () => {
    renderList(ALL, { editing: true, addBlockHandlers: addHandlers() });
    await editControlsLoaded();
    for (const pill of pills()) {
      expect(pill.closest('[id^="block-"]')).toBeNull();
    }
    for (const id of blockIds()) {
      expect(within(block(id)).queryByText("+ เพิ่มตรงนี้")).toBeNull();
    }
  });

  it("is a type=button pill with aria-expanded, between two dashed lines", async () => {
    renderList([text], { editing: true, addBlockHandlers: addHandlers() });
    await editControlsLoaded();
    const pill = pills()[0];
    expect(pill.getAttribute("type")).toBe("button");
    expect(pill.getAttribute("aria-expanded")).toBe("false");
    expect(pill.className).toContain("rounded-full");
    const row = pill.parentElement as HTMLElement;
    expect(row.querySelectorAll(".border-dashed").length).toBeGreaterThanOrEqual(2);
  });

  it("shows nothing but the pill to start with: no add button anywhere, no ยกเลิก", async () => {
    renderList(ALL, { editing: true, addBlockHandlers: addHandlers() });
    await editControlsLoaded();
    for (const name of ADD_NAMES) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.queryByRole("button", { name: "ยกเลิก" })).toBeNull();
  });

  it("pressing a pill swaps it for the six add buttons and ยกเลิก, right above THAT block", async () => {
    renderList(ALL, { editing: true, addBlockHandlers: addHandlers() });
    await editControlsLoaded();
    fireEvent.click(pillBefore(1)); // above the 2nd block, i1
    expect(pills()).toHaveLength(ALL.length - 1);
    const buttons = ADD_NAMES.map((name) => screen.getByRole("button", { name }));
    expect(screen.getByRole("button", { name: "ยกเลิก" })).toBeInTheDocument();
    // The open row is one named group with the six buttons and ยกเลิก in it.
    const group = screen.getByRole("group", { name: "เพิ่มบล็อกตรงนี้" });
    expect(within(group).getAllByRole("button")).toHaveLength(7);
    for (const button of buttons) {
      expect(group.contains(button)).toBe(true);
      expect(button.getAttribute("type")).toBe("button");
      expect(button.closest('[id^="block-"]')).toBeNull();
      expect(button.compareDocumentPosition(block("i1")) & FOLLOWING).toBeTruthy(); // before i1
      expect(block("t1").compareDocumentPosition(button) & FOLLOWING).toBeTruthy(); // after t1
    }
  });

  it.each([
    ["onAddText", ADD_NAMES[0]],
    ["onAddImage", ADD_NAMES[1]],
    ["onAddTextImage", ADD_NAMES[2]],
    ["onAddGallery", ADD_NAMES[3]],
    ["onAddYoutube", ADD_NAMES[4]],
    ["onAddSpecTable", ADD_NAMES[5]],
  ] as const)("%s from the row above the 2nd block is called once with THAT block's id, and the row closes", async (handler, name) => {
    const add = addHandlers();
    renderList(ALL, { editing: true, addBlockHandlers: add });
    await editControlsLoaded();
    fireEvent.click(pillBefore(1));
    fireEvent.click(screen.getByRole("button", { name }));
    expect(add[handler]).toHaveBeenCalledTimes(1);
    expect(add[handler]).toHaveBeenCalledWith("i1"); // the id, not a click event
    expect(typeof add[handler].mock.calls[0][0]).toBe("string");
    for (const other of ["onAddText", "onAddImage", "onAddTextImage", "onAddGallery", "onAddYoutube", "onAddSpecTable"] as const) {
      if (other !== handler) expect(add[other]).not.toHaveBeenCalled();
    }
    // closed: the pill is back, the buttons are gone
    expect(pills()).toHaveLength(ALL.length);
    expect(screen.queryByRole("button", { name: "ยกเลิก" })).toBeNull();
    for (const n of ADD_NAMES) expect(screen.queryByRole("button", { name: n })).toBeNull();
  });

  it("the row above the FIRST block asks for the first block's id, and the one above the last for the last's", async () => {
    const add = addHandlers();
    renderList(ALL, { editing: true, addBlockHandlers: add });
    await editControlsLoaded();
    fireEvent.click(pillBefore(0));
    fireEvent.click(screen.getByRole("button", { name: ADD_NAMES[0] }));
    expect(add.onAddText).toHaveBeenLastCalledWith("t1");
    fireEvent.click(pillBefore(4));
    fireEvent.click(screen.getByRole("button", { name: ADD_NAMES[4] }));
    expect(add.onAddYoutube).toHaveBeenLastCalledWith("y1");
  });

  it("ยกเลิก closes the row and adds nothing", async () => {
    const add = addHandlers();
    renderList(ALL, { editing: true, addBlockHandlers: add });
    await editControlsLoaded();
    fireEvent.click(pillBefore(2));
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
    expect(pills()).toHaveLength(ALL.length);
    expect(screen.queryByRole("button", { name: ADD_NAMES[0] })).toBeNull();
    for (const key of ["onAddText", "onAddImage", "onAddTextImage", "onAddGallery", "onAddYoutube", "onAddSpecTable"] as const) {
      expect(add[key]).not.toHaveBeenCalled();
    }
  });

  it("Escape inside the row closes it, and adds nothing", async () => {
    const add = addHandlers();
    renderList(ALL, { editing: true, addBlockHandlers: add });
    await editControlsLoaded();
    fireEvent.click(pillBefore(2));
    fireEvent.keyDown(screen.getByRole("button", { name: ADD_NAMES[2] }), { key: "Escape" });
    expect(pills()).toHaveLength(ALL.length);
    expect(screen.queryByRole("button", { name: "ยกเลิก" })).toBeNull();
    expect(add.onAddTextImage).not.toHaveBeenCalled();
  });

  it("another key does not close it", async () => {
    renderList(ALL, { editing: true, addBlockHandlers: addHandlers() });
    await editControlsLoaded();
    fireEvent.click(pillBefore(2));
    fireEvent.keyDown(screen.getByRole("button", { name: ADD_NAMES[2] }), { key: "Tab" });
    expect(screen.getByRole("button", { name: "ยกเลิก" })).toBeInTheDocument();
  });

  it("one row open at a time: opening a second pill closes the first", async () => {
    renderList(ALL, { editing: true, addBlockHandlers: addHandlers() });
    await editControlsLoaded();
    fireEvent.click(pillBefore(0));
    expect(screen.getAllByRole("button", { name: "ยกเลิก" })).toHaveLength(1);
    // The first row is open, so pills() is now the other four: index 0 is the one above the 2nd block.
    expect(pills()).toHaveLength(ALL.length - 1);
    fireEvent.click(pillBefore(0));
    expect(screen.getAllByRole("button", { name: "ยกเลิก" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: ADD_NAMES[0] })).toHaveLength(1);
    expect(pills()).toHaveLength(ALL.length - 1);
    // the open one is the one above block 2 (i1), not the one above block 1 (t1)
    const open = screen.getByRole("button", { name: ADD_NAMES[0] });
    expect(open.compareDocumentPosition(block("i1")) & FOLLOWING).toBeTruthy();
    expect(block("t1").compareDocumentPosition(open) & FOLLOWING).toBeTruthy();
  });

  it("is separate from ⚙: a settings panel and a row can both be open", async () => {
    renderList(ALL, { editing: true, addBlockHandlers: addHandlers() });
    await editControlsLoaded();
    await openSettings("i1");
    fireEvent.click(pillBefore(3));
    expect(gear("i1").getAttribute("aria-expanded")).toBe("true");
    expect(within(block("i1")).getByText("↕ ระยะห่างล่าง")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ยกเลิก" })).toBeInTheDocument();
    // …and opening another block's ⚙ does not close the row
    await openSettings("ti1");
    expect(screen.getByRole("button", { name: "ยกเลิก" })).toBeInTheDocument();
    expect(gear("i1").getAttribute("aria-expanded")).toBe("false");
  });

  it("while a picture uploads, the row's picture button shows the spinner and is off; the other five are on", async () => {
    const add = addHandlers(true);
    renderList(ALL, { editing: true, addBlockHandlers: add });
    await editControlsLoaded();
    fireEvent.click(pillBefore(1));
    const busy = screen.getByRole("button", { name: "กำลังอัปโหลด..." }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect(busy.querySelector("svg.animate-spin")).not.toBeNull();
    fireEvent.click(busy);
    expect(add.onAddImage).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: ADD_NAMES[0] })).not.toBeDisabled();
    // an off button does not close the row either
    expect(screen.getByRole("button", { name: "ยกเลิก" })).toBeInTheDocument();
  });

  it("moves focus to the first add button when it opens, and back to its pill on ยกเลิก", async () => {
    renderList(ALL, { editing: true, addBlockHandlers: addHandlers() });
    await editControlsLoaded();
    fireEvent.click(pillBefore(1));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: ADD_NAMES[0] })));
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
    await waitFor(() => expect(document.activeElement).toBe(pillBefore(1)));
  });

  it("a page that does not hand the add handlers over has no row at all", async () => {
    renderList(ALL, { editing: true });
    await editControlsLoaded();
    expect(pills()).toHaveLength(0);
    expect(screen.queryByText(/เพิ่มตรงนี้/)).toBeNull();
  });

  it("when edit mode ends and starts again, a ⚙ panel and a row left open do not come back open", async () => {
    const add = addHandlers();
    const { rerender, ...h } = renderList([text, image, textImage], { editing: true, addBlockHandlers: add });
    await editControlsLoaded();
    await openSettings("i1");
    fireEvent.click(pillBefore(2)); // the row above the 3rd block, ti1
    expect(gear("i1").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("group", { name: "เพิ่มบล็อกตรงนี้" })).toBeInTheDocument();

    const list = (editing: boolean) => (
      <ContentBlockList
        blocks={[text, image, textImage]}
        editing={editing}
        imageAlt={ALT}
        uploadingBlockId={null}
        addBlockHandlers={add}
        onUpdateBlock={h.onUpdateBlock}
        onBlockText={h.onBlockText}
        onMoveBlock={h.onMoveBlock}
        onDeleteBlock={h.onDeleteBlock}
        onPickPicture={h.onPickPicture}
        onPickGalleryPictures={h.onPickGalleryPictures}
        onOpenPicture={h.onOpenPicture}
      />
    );
    // บันทึก / ยกเลิก: the page turns edit mode off but keeps the list mounted.
    rerender(list(false));
    expect(screen.queryByTitle("ตั้งค่าบล็อกนี้")).toBeNull();
    // แก้ไข again.
    rerender(list(true));
    await editControlsLoaded();
    for (const id of ["t1", "i1", "ti1"]) {
      expect(gear(id).getAttribute("aria-expanded")).toBe("false");
      expect(panelOf(id)).toBeNull();
    }
    expect(screen.queryByText("↕ ระยะห่างล่าง")).toBeNull();
    expect(screen.queryByRole("group", { name: "เพิ่มบล็อกตรงนี้" })).toBeNull();
    expect(screen.queryByRole("button", { name: "ยกเลิก" })).toBeNull();
    expect(pills()).toHaveLength(3);
  });

  it("an empty list has no row (the page's start panel is the way in)", () => {
    renderList([], { editing: true, addBlockHandlers: addHandlers() });
    expect(pills()).toHaveLength(0);
  });

  it("the blocks' order and ids are the same with the rows in", async () => {
    renderList(ALL, { editing: true, addBlockHandlers: addHandlers() });
    await editControlsLoaded();
    expect(blockIds()).toEqual(["t1", "i1", "ti1", "g1", "y1"]);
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

// ─── a description for every picture (editor step 3.4) ──────────────────────

describe("ContentBlockList — a picture's description (imageAlt / imageAlts)", () => {
  const HINT = "ไม่บังคับ — ช่วยให้ Google และคนที่ใช้โปรแกรมอ่านหน้าจอรู้ว่าเป็นรูปอะไร ถ้าเว้นว่างจะใช้ชื่อหน้าแทน";
  const fieldIn = (id: string) => within(block(id)).queryByLabelText("คำอธิบายรูป") as HTMLInputElement | null;

  it("an image block with a picture: a field under เปลี่ยนรูป, with its label, hint and placeholder", async () => {
    renderList([image], { editing: true });
    await editControlsLoaded();
    const input = fieldIn("i1")!;
    expect(input).not.toBeNull();
    expect(input.getAttribute("type")).toBe("text");
    expect(input.getAttribute("maxlength")).toBe("200");
    expect(input.getAttribute("placeholder")).toBe("เช่น เครื่องชั่งรุ่นนี้ มองจากด้านหน้า");
    expect(input.value).toBe("");
    expect(within(block("i1")).getByText(HINT)).toBeInTheDocument();
    // Under the picture's controls.
    const change = within(block("i1")).getByText("🔄 เปลี่ยนรูป");
    expect(change.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("the field fits a 320 px phone: the full width, allowed to shrink", async () => {
    renderList([image, textImage], { editing: true });
    await editControlsLoaded();
    for (const id of ["i1", "ti1"]) {
      expect(fieldIn(id)!.className).toContain("w-full");
      expect(fieldIn(id)!.className).toContain("min-w-0");
    }
  });

  it("a text-image block with a picture has it too, under เปลี่ยนรูป", async () => {
    renderList([textImage], { editing: true });
    await editControlsLoaded();
    const input = fieldIn("ti1")!;
    expect(input).not.toBeNull();
    expect(within(block("ti1")).getByText(HINT)).toBeInTheDocument();
    const change = within(block("ti1")).getByText("🔄 เปลี่ยนรูป");
    expect(change.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("no picture yet, no field (image and text-image alike)", async () => {
    renderList([{ ...image, imageUrl: "" }, { ...textImage, imageUrl: "" }], { editing: true });
    await editControlsLoaded();
    expect(fieldIn("i1")).toBeNull();
    expect(fieldIn("ti1")).toBeNull();
    expect(screen.queryByText(HINT)).toBeNull();
  });

  it("no field on a text block or a YouTube block", async () => {
    renderList([text, youtube], { editing: true });
    await editControlsLoaded();
    expect(screen.queryByLabelText("คำอธิบายรูป")).toBeNull();
    expect(screen.queryByText(HINT)).toBeNull();
  });

  it("the field shows the block's imageAlt, and typing goes to onUpdateBlock as { imageAlt }", async () => {
    const { onUpdateBlock } = renderList([{ ...image, imageAlt: "เครื่องชั่งตั้งโต๊ะ" }, textImage], { editing: true });
    await editControlsLoaded();
    expect(fieldIn("i1")!.value).toBe("เครื่องชั่งตั้งโต๊ะ");
    fireEvent.change(fieldIn("i1")!, { target: { value: "เครื่องชั่งตั้งโต๊ะ มองจากด้านข้าง" } });
    expect(onUpdateBlock).toHaveBeenLastCalledWith("i1", { imageAlt: "เครื่องชั่งตั้งโต๊ะ มองจากด้านข้าง" });
    fireEvent.change(fieldIn("ti1")!, { target: { value: "ปุ่มกด" } });
    expect(onUpdateBlock).toHaveBeenLastCalledWith("ti1", { imageAlt: "ปุ่มกด" });
    expect(onUpdateBlock).toHaveBeenCalledTimes(2);
  });

  it("typing is kept as it is typed: a space at the end is not cut (the server trims)", async () => {
    const { onUpdateBlock } = renderList([image], { editing: true });
    await editControlsLoaded();
    fireEvent.change(fieldIn("i1")!, { target: { value: "เครื่องชั่ง " } });
    expect(onUpdateBlock).toHaveBeenLastCalledWith("i1", { imageAlt: "เครื่องชั่ง " });
  });

  it("deleting the whole text sends imageAlt: undefined, so the page is as it was (JSON drops the key); spaces stay as typed", async () => {
    const { onUpdateBlock } = renderList([{ ...image, imageAlt: "x" }, { ...textImage, imageAlt: "y" }], { editing: true });
    await editControlsLoaded();
    for (const id of ["i1", "ti1"]) {
      fireEvent.change(fieldIn(id)!, { target: { value: "" } });
      const [calledId, updates] = onUpdateBlock.mock.lastCall as [string, Partial<ContentBlock>];
      expect(calledId).toBe(id);
      expect(Object.keys(updates)).toEqual(["imageAlt"]);
      expect(updates.imageAlt).toBeUndefined();
    }
    // Only the exactly-empty string clears: spaces are text until the server trims them.
    fireEvent.change(fieldIn("i1")!, { target: { value: "  " } });
    expect(onUpdateBlock).toHaveBeenLastCalledWith("i1", { imageAlt: "  " });
  });

  it("a gallery: ONE field for the picture being previewed, named with its number", async () => {
    const { onUpdateBlock } = renderList([gallery], { editing: true });
    await editControlsLoaded();
    expect(within(block("g1")).getAllByRole("textbox")).toHaveLength(1);
    fireEvent.change(within(block("g1")).getByLabelText("คำอธิบายรูปที่ 1"), { target: { value: "ด้านหน้า" } });
    expect(onUpdateBlock).toHaveBeenLastCalledWith("g1", { imageAlts: ["ด้านหน้า", ""] });
  });

  it("view mode: no field and no hint on any block", () => {
    renderList([{ ...image, imageAlt: "x" }, { ...textImage, imageAlt: "y" }, { ...gallery, imageAlts: ["z"] }]);
    expect(screen.queryByLabelText(/คำอธิบายรูป/)).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText(HINT)).toBeNull();
  });

  it("view mode: a picture's alt is its description; with none (or only spaces) it is the page's title, as before", () => {
    renderList([
      { ...image, imageAlt: "  เครื่องชั่งตั้งโต๊ะ  " },
      { ...textImage, imageAlt: "ปุ่มกด" },
      { id: "i2", type: "image", imageUrl: PHOTO, imageAlt: "   " },
      { id: "i3", type: "image", imageUrl: PHOTO },
    ]);
    expect(block("i1").querySelector("img")!.getAttribute("alt")).toBe("เครื่องชั่งตั้งโต๊ะ");
    expect(block("ti1").querySelector("img")!.getAttribute("alt")).toBe("ปุ่มกด");
    expect(block("i2").querySelector("img")!.getAttribute("alt")).toBe(ALT);
    expect(block("i3").querySelector("img")!.getAttribute("alt")).toBe(ALT);
  });

  it("view mode: a gallery's pictures use imageAlts[i] where there is one, else the old text", () => {
    renderList([{ ...gallery, imageAlts: ["", "ด้านข้าง"], selectedImageIndex: 1 }]);
    const imgs = Array.from(block("g1").querySelectorAll("img"));
    const thumbs = imgs.filter((i) => i.getAttribute("sizes") === "96px");
    expect(thumbs.map((i) => i.getAttribute("alt"))).toEqual([`${ALT} – รูปที่ 1`, "ด้านข้าง"]);
    const big = imgs.filter((i) => i.getAttribute("sizes") !== "96px" && !i.className.includes("opacity-0"));
    expect(big[0].getAttribute("alt")).toBe("ด้านข้าง");
  });

  it("view mode: a page with no descriptions at all is the same HTML as one whose descriptions are empty or missing", () => {
    const plain = renderList([image, textImage, gallery]);
    const html = plain.container.innerHTML;
    cleanup();
    const empty = renderList([
      { ...image, imageAlt: "" },
      { ...textImage, imageAlt: "  " },
      { ...gallery, imageAlts: ["", " "] },
    ]);
    expect(empty.container.innerHTML).toBe(html);
  });
});

// ─── the spec table (editor step 4.1) ────────────────────────────────────────

describe("ContentBlockList — a spec table block (ตารางสเปก)", () => {
  const rows: SpecRow[] = [
    { label: "ข้อมูลทั่วไป", value: "", heading: true },
    { label: "พิกัดน้ำหนัก", value: "220 g" },
    { label: "ความละเอียด", value: "0.001 g" },
  ];
  const spec: ContentBlock = { id: "sp1", type: "spec-table", specRows: rows };

  it("view mode: the table of its rows, in the visitor's wrapper — no header, no controls", () => {
    const { container } = renderList([text, spec]);
    expect(blockIds()).toEqual(["t1", "sp1"]);
    expect(block("sp1").className).toBe("relative group transition-all duration-300 py-2");
    expect(block("sp1").style.marginBottom).toBe("16px");
    const trs = Array.from(block("sp1").querySelectorAll("tbody > tr"));
    expect(trs.map((tr) => tr.textContent)).toEqual(["ข้อมูลทั่วไป", "พิกัดน้ำหนัก220 g", "ความละเอียด0.001 g"]);
    expect(block("sp1").querySelector("input, button")).toBeNull();
    expect(container.innerHTML).not.toContain("📋 ตารางสเปก");
    expect(screen.queryByTitle("ลบบล็อกนี้")).toBeNull();
  });

  it("view mode: a table with nothing filled in is not drawn at all — no table, no wrapper (it used to leave an empty wrapper)", () => {
    renderList([{ id: "sp2", type: "spec-table", specRows: [{ label: "", value: "" }] }]);
    expect(document.getElementById("block-sp2")).toBeNull();
    expect(document.querySelector("table")).toBeNull();
    expect(blockIds()).toEqual([]);
  });

  it("view mode: the spacing below still applies", () => {
    renderList([{ ...spec, spacingBelow: 40 }]);
    expect(block("sp1").style.marginBottom).toBe("40px");
  });

  it("view mode: the same HTML whether or not the page hands the add handlers over", () => {
    const without = renderList([spec]);
    const html = without.container.innerHTML;
    without.unmount();
    expect(renderList([spec], { addBlockHandlers: addHandlers() }).container.innerHTML).toBe(html);
  });

  it("edit mode: the frame says 📋 ตารางสเปก and has ▲ ▼ ⚙ ✕ like every block", async () => {
    renderList([text, spec], { editing: true });
    await editControlsLoaded();
    const header = block("sp1").firstElementChild as HTMLElement;
    expect(within(header).getByText("📋 ตารางสเปก")).toBeInTheDocument();
    expect(Array.from(header.querySelectorAll("button")).map((b) => b.getAttribute("title"))).toEqual([
      "เลื่อนบล็อกขึ้น",
      "เลื่อนบล็อกลง",
      "ตั้งค่าบล็อกนี้",
      "ลบบล็อกนี้",
    ]);
    expect(block("sp1").className).toContain("border-dashed");
  });

  it("edit mode: the rows are inputs (two per row, a heading has one), and the table is not drawn", async () => {
    renderList([spec], { editing: true });
    await editControlsLoaded();
    expect(within(block("sp1")).getByLabelText("หัวข้อกลุ่มแถวที่ 1")).toHaveValue("ข้อมูลทั่วไป");
    expect(within(block("sp1")).getByLabelText("หัวข้อแถวที่ 2")).toHaveValue("พิกัดน้ำหนัก");
    expect(within(block("sp1")).getByLabelText("ค่าแถวที่ 2")).toHaveValue("220 g");
    expect(within(block("sp1")).getByLabelText("ค่าแถวที่ 3")).toHaveValue("0.001 g");
    expect(block("sp1").querySelector("table")).toBeNull();
  });

  it("edit mode: typing in a row goes to onUpdateBlock under THIS block's id, as the whole list", async () => {
    const { onUpdateBlock } = renderList([text, spec], { editing: true });
    await editControlsLoaded();
    fireEvent.change(within(block("sp1")).getByLabelText("ค่าแถวที่ 2"), { target: { value: "300 g" } });
    expect(onUpdateBlock).toHaveBeenCalledTimes(1);
    expect(onUpdateBlock).toHaveBeenCalledWith("sp1", {
      specRows: [rows[0], { label: "พิกัดน้ำหนัก", value: "300 g" }, rows[2]],
    });
  });

  it("edit mode: the row buttons and the block's own buttons are told apart", async () => {
    const { onMoveBlock, onDeleteBlock, onUpdateBlock } = renderList([text, spec], { editing: true });
    await editControlsLoaded();
    fireEvent.click(within(block("sp1")).getByRole("button", { name: "เลื่อนแถวที่ 3 ขึ้น" }));
    expect(onMoveBlock).not.toHaveBeenCalled();
    expect(onUpdateBlock).toHaveBeenCalledWith("sp1", { specRows: [rows[0], rows[2], rows[1]] });
    fireEvent.click(within(block("sp1")).getByRole("button", { name: "ลบแถวที่ 1" }));
    expect(onDeleteBlock).not.toHaveBeenCalled();
    fireEvent.click(within(block("sp1")).getByTitle("ลบบล็อกนี้"));
    expect(onDeleteBlock).toHaveBeenCalledWith(spec);
  });

  it("edit mode: ⚙ holds the gap below only — no picture size, no picture side", async () => {
    renderList([spec], { editing: true });
    await editControlsLoaded();
    const panel = await openSettings("sp1");
    expect(within(panel).getByText("↕ ระยะห่างล่าง")).toBeInTheDocument();
    expect(within(panel).queryByText("🔍 ขนาดรูป")).toBeNull();
    expect(within(panel).queryByText("ตำแหน่งรูป")).toBeNull();
    expect(within(panel).queryByRole("button", { name: /รูปอยู่/ })).toBeNull();
  });

  it("edit mode: a block with no rows at all shows one empty row and writes nothing", async () => {
    const { onUpdateBlock } = renderList([{ id: "sp3", type: "spec-table" }], { editing: true });
    await editControlsLoaded();
    expect(within(block("sp3")).getByLabelText("หัวข้อแถวที่ 1")).toHaveValue("");
    expect(within(block("sp3")).getByLabelText("ค่าแถวที่ 1")).toHaveValue("");
    expect(onUpdateBlock).not.toHaveBeenCalled();
  });

  it("edit mode: its '+ เพิ่มตรงนี้' row offers the spec table, and chooses it with THIS block's id", async () => {
    const add = addHandlers();
    renderList([text, spec], { editing: true, addBlockHandlers: add });
    await editControlsLoaded();
    fireEvent.click(pills()[1]);
    fireEvent.click(screen.getByRole("button", { name: "📋 เพิ่มตารางสเปก" }));
    expect(add.onAddSpecTable).toHaveBeenCalledTimes(1);
    expect(add.onAddSpecTable).toHaveBeenCalledWith("sp1");
  });

  it("the editors' preview (a second list with blockIdPrefix) draws the table too", () => {
    const h = handlers();
    render(
      <>
        <ContentBlockList blocks={[spec]} editing={false} imageAlt={ALT} uploadingBlockId={null} {...h} />
        <ContentBlockList blocks={[spec]} editing={false} imageAlt={ALT} uploadingBlockId={null} blockIdPrefix="preview-block-" {...h} />
      </>
    );
    expect(document.querySelectorAll("table")).toHaveLength(2);
    expect(document.getElementById("preview-block-sp1")?.querySelector("table")).not.toBeNull();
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

  it("ContentBlockList imports the editor and the range control with next/dynamic and ssr: false", () => {
    const src = read("ContentBlockList.tsx");
    for (const name of ["RichTextEditor", "BlockRangeControl"]) {
      expect(src).toMatch(new RegExp(`dynamic\\(\\(\\) => import\\("\\.\\./${name}"\\), \\{ ssr: false \\}\\)`));
      expect(src).not.toMatch(new RegExp(`^import (?!type ).* from "\\.\\./${name}"`, "m"));
    }
  });

  it("ContentBlockList has no dropdown any more: the picture's side is two buttons", () => {
    const src = read("ContentBlockList.tsx");
    expect(src).not.toContain("SearchableDropdown");
    expect(src).not.toContain("IMAGE_POSITION_OPTIONS");
    expect(src).not.toMatch(/<select[\s>]/);
  });

  it("GalleryViewer imports the full-screen viewer with next/dynamic and ssr: false, never statically", () => {
    const src = read("GalleryViewer.tsx");
    expect(src).toMatch(/dynamic\(\(\) => import\("\.\.\/PictureViewer"\), \{ ssr: false \}\)/);
    expect(src).not.toMatch(/^import (?!type ).* from "\.\.\/PictureViewer"/m);
  });
});

// ─── blockIdPrefix: a second list on the same page (the editors' preview) ────

describe("ContentBlockList — blockIdPrefix", () => {
  const PREFIX = "preview-block-";
  const idsStartingWith = (start: string) =>
    Array.from(document.querySelectorAll(`[id^="${start}"]`)).map((el) => el.id.slice(start.length));
  const renderWith = (opts: { prefix?: string; editing?: boolean }) =>
    render(
      <ContentBlockList
        blocks={ALL}
        editing={opts.editing ?? false}
        imageAlt={ALT}
        uploadingBlockId={null}
        blockIdPrefix={opts.prefix}
        {...handlers()}
      />
    );

  it("left out, a block's id is block-<id>, as it always was", () => {
    renderWith({});
    expect(idsStartingWith("block-")).toEqual(["t1", "i1", "ti1", "g1", "y1"]);
  });

  it("given, every block's id starts with it and none starts with block- any more", () => {
    renderWith({ prefix: PREFIX });
    expect(idsStartingWith(PREFIX)).toEqual(["t1", "i1", "ti1", "g1", "y1"]);
    expect(idsStartingWith("block-")).toEqual([]);
    expect(document.getElementById("preview-block-i1")).not.toBeNull();
  });

  it("only the ids differ: a visitor's HTML with a prefix is the HTML without it, the ids renamed", () => {
    const plain = renderWith({}).container.innerHTML;
    cleanup();
    const prefixed = renderWith({ prefix: PREFIX }).container.innerHTML;
    expect(prefixed).not.toBe(plain);
    expect(prefixed).toBe(plain.split('id="block-').join(`id="${PREFIX}`));
  });

  it("in edit mode too (the ⚙ panel's id is still settings-<id>, never starting with the prefix)", async () => {
    renderWith({ prefix: PREFIX, editing: true });
    await editControlsLoaded();
    expect(idsStartingWith(PREFIX)).toEqual(["t1", "i1", "ti1", "g1", "y1"]);
    expect(idsStartingWith("block-")).toEqual([]);
    const gear = within(document.getElementById(`${PREFIX}t1`) as HTMLElement).getByTitle("ตั้งค่าบล็อกนี้");
    fireEvent.click(gear);
    expect(document.getElementById("settings-t1")).not.toBeNull();
  });

  it("two lists on one page (the editor and its preview) share no id", () => {
    const h = handlers();
    render(
      <>
        <ContentBlockList blocks={ALL} editing={false} imageAlt={ALT} uploadingBlockId={null} {...h} />
        <ContentBlockList blocks={ALL} editing={false} imageAlt={ALT} uploadingBlockId={null} blockIdPrefix={PREFIX} {...h} />
      </>
    );
    const ids = Array.from(document.querySelectorAll("[id]")).map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(idsStartingWith("block-")).toHaveLength(5);
    expect(idsStartingWith(PREFIX)).toHaveLength(5);
  });
});
