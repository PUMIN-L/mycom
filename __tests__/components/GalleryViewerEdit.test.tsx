/**
 * GalleryViewer — the gallery's controls in edit mode, and a description for every picture
 * (editor step 3.4).
 *
 * Edit mode: every thumbnail is a tile — the picture, a badge "รูปแรก" on the one a visitor sees
 * first, and ◀ ▶ ✕ that are always there (no hover, a phone has none) plus "ตั้งเป็นรูปแรก" on the
 * others. A click on a thumbnail only PREVIEWS it in the big box; which picture is "รูปแรก" is
 * `selectedImageIndex`, changed by "ตั้งเป็นรูปแรก" (which also moves it to the front) and
 * followed by moves and deletes. Under the big box, ONE field describes the picture being previewed
 * (it is that picture's alt text for visitors, `imageAlts[i]`).
 *
 * View mode: nothing of that. A visitor's gallery is what it was — except that a picture's alt
 * is its description when it has one.
 *
 * The component is rendered here on its own, inside a small holder that keeps the block the way a
 * page does (every change goes out through onUpdateBlock and comes back in as the block).
 */
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { useState } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: "th", setLang: vi.fn() }),
  useT: () => (o: { th: string } | undefined) => o?.th ?? "",
}));

import GalleryViewer from "@/app/components/contentBlocks/GalleryViewer";
import type { ContentBlock } from "@/app/lib/types";

const cld = (name: string) => `https://res.cloudinary.com/demo/image/upload/v1/mycom/pic${name}.jpg`;
const [A, B, C] = ["a", "b", "c"].map(cld);
const ALT = "เครื่องชั่ง PR224";
const HINT = "ไม่บังคับ — ช่วยให้ Google และคนที่ใช้โปรแกรมอ่านหน้าจอรู้ว่าเป็นรูปอะไร ถ้าเว้นว่างจะใช้ชื่อหน้าแทน";

const gallery = (extra: Partial<ContentBlock> = {}): ContentBlock => ({
  id: "g1",
  type: "gallery",
  imageUrls: [A, B, C],
  selectedImageIndex: 0,
  ...extra,
});

/** Holds the block as a page does: onUpdateBlock is recorded, then merged into the block. */
function Holder({
  initial,
  editing,
  onUpdate,
}: {
  initial: ContentBlock;
  editing: boolean;
  onUpdate: (id: string, updates: Partial<ContentBlock>) => void;
}) {
  const [block, setBlock] = useState(initial);
  return (
    <GalleryViewer
      block={block}
      editing={editing}
      onUpdateBlock={(id, updates) => {
        onUpdate(id, updates);
        setBlock((prev) => ({ ...prev, ...updates }));
      }}
      uploadingBlockId={null}
      onPickGalleryPictures={vi.fn()}
      isFirstBlock
      imageAlt={ALT}
    />
  );
}

function renderGallery(block: ContentBlock = gallery(), opts: { editing?: boolean } = {}) {
  const onUpdate = vi.fn();
  const ui = (editing: boolean) => <Holder initial={block} editing={editing} onUpdate={onUpdate} />;
  const view = render(ui(opts.editing ?? true));
  return { onUpdate, setEditing: (editing: boolean) => view.rerender(ui(editing)) };
}

afterEach(() => {
  cleanup();
});

// ─── what is on the screen ───────────────────────────────────────────────────

const allImgs = () => Array.from(document.querySelectorAll("img"));
const thumbImgs = () => allImgs().filter((i) => i.getAttribute("sizes") === "96px");
const bigImgs = () => allImgs().filter((i) => i.getAttribute("sizes") !== "96px");
/** The picture the big box shows. */
const shownImg = () => {
  const shown = bigImgs().filter((i) => !i.className.includes("opacity-0"));
  expect(shown).toHaveLength(1);
  return shown[0];
};
const nameOf = (img: Element) => /mycom\/pic([a-z])\./.exec(decodeURIComponent(img.getAttribute("src") ?? ""))?.[1];
const shown = () => nameOf(shownImg());

const tiles = () => screen.queryAllByTestId("gallery-tile");
const tile = (n: number) => tiles()[n - 1];
/** The pictures in the row, left to right, by name. */
const order = () => tiles().map((t) => nameOf(t.querySelector("img")!));
const inTile = (n: number, name: string | RegExp) => within(tile(n)).getByRole("button", { name });
/** Press a tile's picture (not its buttons). */
const preview = (n: number) => fireEvent.click(thumbImgs()[n - 1].closest("div[class*='cursor-pointer']")!);
const hasBadge = (n: number) => within(tile(n)).queryByText("รูปแรก") !== null;
const isPreviewed = (n: number) => thumbImgs()[n - 1].closest("div[class*='cursor-pointer']")!.className.includes("border-orange-500");

/** The one description field. */
const field = () => screen.queryByRole("textbox") as HTMLInputElement | null;

// ─── edit mode: the tiles ────────────────────────────────────────────────────

describe("GalleryViewer — edit mode: a tile for every thumbnail", () => {
  it("each tile has ◀ ▶ ✕ that name their picture's number, and they are plain buttons", () => {
    renderGallery();
    expect(tiles()).toHaveLength(3);
    for (const n of [1, 2, 3]) {
      for (const [text, label] of [
        ["◀", `เลื่อนรูปที่ ${n} ไปทางซ้าย`],
        ["▶", `เลื่อนรูปที่ ${n} ไปทางขวา`],
        ["✕", `ลบรูปที่ ${n}`],
      ] as const) {
        const button = inTile(n, label);
        // ◀ and ▶ have an emoji look on Windows and phones (a blue box): they carry U+FE0E, the selector that asks
        // for the plain glyph, as ▲ ▼ in the block's header are. ✕ is plain already.
        expect(button.textContent).toBe(text === "✕" ? text : `${text}\uFE0E`);
        if (text !== "✕") expect(button.textContent!.endsWith("\uFE0E")).toBe(true);
        expect(button.getAttribute("type")).toBe("button");
        expect(button.getAttribute("title")).toBe(label);
      }
    }
  });

  it("they are always there: nothing is hidden until a hover (a phone has none)", () => {
    renderGallery();
    for (const t of tiles()) {
      for (const b of within(t).getAllByRole("button")) {
        expect(b.className).not.toContain("opacity-0");
        expect(b.className).not.toContain("group-hover");
      }
    }
  });

  it("they are about 28 px, and ✕ is red", () => {
    renderGallery();
    for (const label of ["เลื่อนรูปที่ 2 ไปทางซ้าย", "เลื่อนรูปที่ 2 ไปทางขวา", "ลบรูปที่ 2"]) {
      expect(inTile(2, label).className).toMatch(/\bh-7\b/);
      expect(inTile(2, label).className).toMatch(/\bw-7\b/);
    }
    expect(inTile(2, "ลบรูปที่ 2").className).toContain("text-red-500");
    expect(inTile(2, "เลื่อนรูปที่ 2 ไปทางซ้าย").className).not.toContain("text-red-500");
  });

  it("◀ is off on the first picture and ▶ on the last — and nowhere else", () => {
    renderGallery();
    expect(inTile(1, "เลื่อนรูปที่ 1 ไปทางซ้าย")).toBeDisabled();
    expect(inTile(1, "เลื่อนรูปที่ 1 ไปทางขวา")).toBeEnabled();
    expect(inTile(2, "เลื่อนรูปที่ 2 ไปทางซ้าย")).toBeEnabled();
    expect(inTile(2, "เลื่อนรูปที่ 2 ไปทางขวา")).toBeEnabled();
    expect(inTile(3, "เลื่อนรูปที่ 3 ไปทางซ้าย")).toBeEnabled();
    expect(inTile(3, "เลื่อนรูปที่ 3 ไปทางขวา")).toBeDisabled();
    expect(inTile(1, "ลบรูปที่ 1")).toBeEnabled();
    expect(inTile(3, "ลบรูปที่ 3")).toBeEnabled();
  });

  it("a gallery of one picture: both arrows are off, ✕ is not", () => {
    renderGallery(gallery({ imageUrls: [A] }));
    expect(inTile(1, "เลื่อนรูปที่ 1 ไปทางซ้าย")).toBeDisabled();
    expect(inTile(1, "เลื่อนรูปที่ 1 ไปทางขวา")).toBeDisabled();
    expect(inTile(1, "ลบรูปที่ 1")).toBeEnabled();
  });

  it("the picture is 96 px at every width (no smaller one on a phone)", () => {
    renderGallery();
    for (const img of thumbImgs()) {
      const box = img.closest("div[class*='cursor-pointer']")!;
      expect(box.className).toMatch(/\bw-24\b/);
      expect(box.className).toMatch(/\bh-24\b/);
      expect(box.className).not.toContain("w-16");
      expect(box.className).not.toContain("sm:w-24");
    }
  });
});

describe("GalleryViewer — edit mode: รูปแรก", () => {
  it("the badge is on the picture a visitor sees first, and only there", () => {
    renderGallery(gallery({ selectedImageIndex: 1 }));
    expect([1, 2, 3].map(hasBadge)).toEqual([false, true, false]);
    expect(screen.getAllByText("รูปแรก")).toHaveLength(1);
  });

  it("the badge sits in the top-left corner of the picture, orange", () => {
    renderGallery();
    const badge = within(tile(1)).getByText("รูปแรก");
    expect(badge.className).toContain("bg-orange-500");
    expect(badge.className).toContain("absolute");
    expect(badge.className).toMatch(/\btop-/);
    expect(badge.className).toMatch(/\bleft-/);
    // On the picture's own box: the thumbnail's picture is in the same box.
    expect(badge.parentElement).toBe(thumbImgs()[0].closest("div[class*='cursor-pointer']"));
  });

  it("a stored selectedImageIndex past the end means the last picture, as the gallery shows it", () => {
    renderGallery(gallery({ selectedImageIndex: 9 }));
    expect([1, 2, 3].map(hasBadge)).toEqual([false, false, true]);
  });

  it("no selectedImageIndex means the first picture", () => {
    renderGallery(gallery({ selectedImageIndex: undefined }));
    expect([1, 2, 3].map(hasBadge)).toEqual([true, false, false]);
  });

  it("ตั้งเป็นรูปแรก is on every OTHER tile, never on the first one", () => {
    renderGallery(gallery({ selectedImageIndex: 1 }));
    expect(within(tile(1)).getByRole("button", { name: "ตั้งเป็นรูปแรก" }).getAttribute("type")).toBe("button");
    expect(within(tile(2)).queryByRole("button", { name: "ตั้งเป็นรูปแรก" })).toBeNull();
    expect(within(tile(3)).getByRole("button", { name: "ตั้งเป็นรูปแรก" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "ตั้งเป็นรูปแรก" })).toHaveLength(2);
  });

  it("the big box starts on รูปแรก, whichever it is", () => {
    renderGallery(gallery({ selectedImageIndex: 2 }));
    expect(shown()).toBe("c");
    expect(isPreviewed(3)).toBe(true);
  });
});

// ─── edit mode: pressing the buttons ─────────────────────────────────────────

describe("GalleryViewer — edit mode: the buttons hand their result to onUpdateBlock", () => {
  it("◀ swaps with the left neighbour", () => {
    const { onUpdate } = renderGallery();
    fireEvent.click(inTile(2, "เลื่อนรูปที่ 2 ไปทางซ้าย"));
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledWith("g1", { imageUrls: [B, A, C], selectedImageIndex: 1 });
    expect(order()).toEqual(["b", "a", "c"]);
  });

  it("▶ swaps with the right neighbour; รูปแรก follows its picture", () => {
    const { onUpdate } = renderGallery(gallery({ selectedImageIndex: 1 }));
    fireEvent.click(inTile(2, "เลื่อนรูปที่ 2 ไปทางขวา"));
    expect(onUpdate).toHaveBeenCalledWith("g1", { imageUrls: [A, C, B], selectedImageIndex: 2 });
    expect([1, 2, 3].map(hasBadge)).toEqual([false, false, true]);
    expect(within(tile(3)).getByText("รูปแรก")).toBeInTheDocument();
  });

  it("ตั้งเป็นรูปแรก moves the picture to the front and makes it รูปแรก", () => {
    const { onUpdate } = renderGallery();
    fireEvent.click(inTile(3, "ตั้งเป็นรูปแรก"));
    expect(onUpdate).toHaveBeenCalledWith("g1", { imageUrls: [C, A, B], selectedImageIndex: 0 });
    expect(order()).toEqual(["c", "a", "b"]);
    expect([1, 2, 3].map(hasBadge)).toEqual([true, false, false]);
  });

  it("✕ takes the picture off the list: only the screen changes", () => {
    const { onUpdate } = renderGallery(gallery({ selectedImageIndex: 2 }));
    fireEvent.click(inTile(1, "ลบรูปที่ 1"));
    // A picture BEFORE the first-shown one was removed: it is still the same picture (c).
    expect(onUpdate).toHaveBeenCalledWith("g1", { imageUrls: [B, C], selectedImageIndex: 1 });
    expect(order()).toEqual(["b", "c"]);
    expect([1, 2].map(hasBadge)).toEqual([false, true]);
  });

  it("✕ on the first-shown picture itself: the front one is the first again", () => {
    const { onUpdate } = renderGallery(gallery({ selectedImageIndex: 1 }));
    fireEvent.click(inTile(2, "ลบรูปที่ 2"));
    expect(onUpdate).toHaveBeenCalledWith("g1", { imageUrls: [A, C], selectedImageIndex: 0 });
  });

  it("the descriptions go with the pictures through every button", () => {
    const { onUpdate } = renderGallery(gallery({ imageAlts: ["หนึ่ง", "สอง", "สาม"] }));
    fireEvent.click(inTile(2, "เลื่อนรูปที่ 2 ไปทางซ้าย"));
    expect(onUpdate).toHaveBeenLastCalledWith("g1", { imageUrls: [B, A, C], selectedImageIndex: 1, imageAlts: ["สอง", "หนึ่ง", "สาม"] });
    fireEvent.click(inTile(3, "ตั้งเป็นรูปแรก"));
    expect(onUpdate).toHaveBeenLastCalledWith("g1", { imageUrls: [C, B, A], selectedImageIndex: 0, imageAlts: ["สาม", "สอง", "หนึ่ง"] });
    fireEvent.click(inTile(2, "ลบรูปที่ 2"));
    expect(onUpdate).toHaveBeenLastCalledWith("g1", { imageUrls: [C, A], selectedImageIndex: 0, imageAlts: ["สาม", "หนึ่ง"] });
  });
});

// ─── edit mode: preview ──────────────────────────────────────────────────────

describe("GalleryViewer — edit mode: a click on a thumbnail only previews it", () => {
  it("the big box changes and the tile gets the orange border — onUpdateBlock is not called", () => {
    const { onUpdate } = renderGallery();
    expect(isPreviewed(1)).toBe(true);
    preview(3);
    expect(onUpdate).not.toHaveBeenCalled();
    expect(shown()).toBe("c");
    expect([1, 2, 3].map(isPreviewed)).toEqual([false, false, true]);
  });

  it("รูปแรก does not change with the preview", () => {
    renderGallery();
    preview(2);
    expect([1, 2, 3].map(hasBadge)).toEqual([true, false, false]);
    expect(shown()).toBe("b");
  });

  it("after ◀ / ▶ the big box shows the picture that was moved, where it is now", () => {
    renderGallery();
    expect(shown()).toBe("a");
    fireEvent.click(inTile(3, "เลื่อนรูปที่ 3 ไปทางซ้าย")); // c: [a, c, b]
    expect(shown()).toBe("c");
    expect(isPreviewed(2)).toBe(true);
    fireEvent.click(inTile(2, "เลื่อนรูปที่ 2 ไปทางซ้าย")); // c again: [c, a, b]
    expect(shown()).toBe("c");
    expect(isPreviewed(1)).toBe(true);
  });

  it("after ตั้งเป็นรูปแรก the big box shows position 1", () => {
    renderGallery();
    preview(2);
    fireEvent.click(inTile(3, "ตั้งเป็นรูปแรก"));
    expect(shown()).toBe("c");
    expect(isPreviewed(1)).toBe(true);
  });

  it("after ✕ the preview stays on its picture when a picture before it goes, and is kept inside when it is the one that goes", () => {
    renderGallery();
    preview(3); // c
    fireEvent.click(inTile(1, "ลบรูปที่ 1")); // [b, c]
    expect(shown()).toBe("c");
    expect(isPreviewed(2)).toBe(true);
    fireEvent.click(inTile(2, "ลบรูปที่ 2")); // [b]: the previewed one was last
    expect(shown()).toBe("b");
    expect(isPreviewed(1)).toBe(true);
  });

  it("a gallery emptied by ✕ shows no picture, no tile and no field", () => {
    renderGallery(gallery({ imageUrls: [A] }));
    fireEvent.click(inTile(1, "ลบรูปที่ 1"));
    expect(tiles()).toHaveLength(0);
    expect(bigImgs()).toHaveLength(0);
    expect(field()).toBeNull();
    expect(screen.getByText("ยังไม่มีรูปภาพ")).toBeInTheDocument();
  });

  it("leaving edit mode, and entering it again, both start on รูปแรก (a visitor's click or a preview is forgotten)", () => {
    const { setEditing } = renderGallery(gallery({ selectedImageIndex: 1 }));
    preview(3);
    expect(shown()).toBe("c");

    setEditing(false); // บันทึก / ยกเลิก
    expect(shown()).toBe("b");
    preview(3); // no tiles any more, but the thumbnail is still there to press
    expect(shown()).toBe("c");

    setEditing(true); // แก้ไข
    expect(shown()).toBe("b");
  });
});

// ─── edit mode: the description ──────────────────────────────────────────────

describe("GalleryViewer — edit mode: a description for the picture being previewed", () => {
  it("one field, under the big box, for the previewed picture, with its number", () => {
    renderGallery();
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    const input = screen.getByLabelText("คำอธิบายรูปที่ 1") as HTMLInputElement;
    expect(input).toBe(field());
    expect(input.getAttribute("type")).toBe("text");
    expect(input.getAttribute("maxlength")).toBe("200");
    expect(input.getAttribute("placeholder")).toBe("เช่น เครื่องชั่งรุ่นนี้ มองจากด้านหน้า");
    expect(screen.getByText(HINT)).toBeInTheDocument();
    // Under the big picture, above the thumbnails.
    const big = shownImg();
    const thumb = thumbImgs()[0];
    expect(big.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(input.compareDocumentPosition(thumb) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("fits a 320 px phone: the full width, allowed to shrink", () => {
    renderGallery();
    expect(field()!.className).toContain("w-full");
    expect(field()!.className).toContain("min-w-0");
  });

  it("typing writes imageAlts at that picture's place", () => {
    const { onUpdate } = renderGallery();
    fireEvent.change(field()!, { target: { value: "มองจากด้านหน้า" } });
    expect(onUpdate).toHaveBeenCalledWith("g1", { imageAlts: ["มองจากด้านหน้า", "", ""] });
    expect(field()!.value).toBe("มองจากด้านหน้า");
  });

  it("typing something and deleting it again leaves the block with no descriptions at all (imageAlts undefined)", () => {
    const { onUpdate } = renderGallery();
    fireEvent.change(field()!, { target: { value: "ก" } });
    fireEvent.change(field()!, { target: { value: "" } });
    const [id, updates] = onUpdate.mock.lastCall as [string, Partial<ContentBlock>];
    expect(id).toBe("g1");
    expect(Object.keys(updates)).toEqual(["imageAlts"]);
    expect(updates.imageAlts).toBeUndefined();
    expect(field()!.value).toBe("");
  });

  it("previewing another picture moves the field to it: its number, and its own text", () => {
    const { onUpdate } = renderGallery(gallery({ imageAlts: ["หนึ่ง", "", "สาม"] }));
    expect(field()!.value).toBe("หนึ่ง");
    preview(3);
    expect(screen.getByLabelText("คำอธิบายรูปที่ 3")).toBe(field());
    expect(field()!.value).toBe("สาม");
    fireEvent.change(field()!, { target: { value: "สามใหม่" } });
    expect(onUpdate).toHaveBeenLastCalledWith("g1", { imageAlts: ["หนึ่ง", "", "สามใหม่"] });
    preview(2);
    expect(field()!.value).toBe("");
  });

  it("a picture whose description is missing (fewer descriptions than pictures) has an empty field", () => {
    renderGallery(gallery({ imageAlts: ["หนึ่ง"] }));
    preview(3);
    expect(field()!.value).toBe("");
  });

  it("the field follows a moved picture: it describes the picture that is shown", () => {
    renderGallery(gallery({ imageAlts: ["หนึ่ง", "สอง", "สาม"] }));
    fireEvent.click(inTile(3, "เลื่อนรูปที่ 3 ไปทางซ้าย")); // c is now 2nd, and shown
    expect(screen.getByLabelText("คำอธิบายรูปที่ 2")).toBe(field());
    expect(field()!.value).toBe("สาม");
  });

  it("no pictures, no field", () => {
    renderGallery(gallery({ imageUrls: [], selectedImageIndex: 0 }));
    expect(field()).toBeNull();
    expect(screen.queryByText(HINT)).toBeNull();
  });
});

// ─── view mode: a visitor ────────────────────────────────────────────────────

describe("GalleryViewer — view mode: a visitor's gallery is what it was", () => {
  it("no tile, no ◀ ▶ ✕, no รูปแรก, no ตั้งเป็นรูปแรก, no field", () => {
    renderGallery(gallery({ imageAlts: ["หนึ่ง"] }), { editing: false });
    expect(tiles()).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /เลื่อนรูป|ลบรูป|ตั้งเป็นรูปแรก/ })).toBeNull();
    expect(screen.queryByText("รูปแรก")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByLabelText(/คำอธิบายรูป/)).toBeNull();
    expect(screen.queryByText(HINT)).toBeNull();
    expect(screen.queryByText(/เพิ่มรูปภาพ/)).toBeNull();
  });

  it("the thumbnails keep their classes: 64 px on a phone, 96 from sm, and the wrapper's `relative group`", () => {
    renderGallery(gallery(), { editing: false });
    for (const img of thumbImgs()) {
      const box = img.closest("div[class*='cursor-pointer']") as HTMLElement;
      expect(box.className).toBe(
        "relative w-16 h-16 sm:w-24 sm:h-24 rounded-md overflow-hidden border-4 cursor-pointer " +
          (img === thumbImgs()[0] ? "border-orange-500 shadow-md" : "border-transparent") +
          " hover:border-orange-300 transition-all"
      );
      expect((box.parentElement as HTMLElement).className).toBe("relative group");
      expect(box.children).toHaveLength(1); // the picture, nothing else
    }
  });

  it("starts on selectedImageIndex, and a click on a thumbnail shows it", () => {
    renderGallery(gallery({ selectedImageIndex: 1 }), { editing: false });
    expect(shown()).toBe("b");
    preview(3);
    expect(shown()).toBe("c");
  });

  it("a click on a thumbnail never calls onUpdateBlock", () => {
    const { onUpdate } = renderGallery(gallery(), { editing: false });
    preview(2);
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("with no descriptions the alt texts are what they were: the title, and the title with the picture's number", () => {
    renderGallery(gallery(), { editing: false });
    expect(thumbImgs().map((i) => i.getAttribute("alt"))).toEqual([`${ALT} – รูปที่ 1`, `${ALT} – รูปที่ 2`, `${ALT} – รูปที่ 3`]);
    expect(shownImg().getAttribute("alt")).toBe(`${ALT} – รูปที่ 1`);
  });

  it("a gallery of one picture: the title alone for the big picture, as before", () => {
    renderGallery(gallery({ imageUrls: [A] }), { editing: false });
    expect(shownImg().getAttribute("alt")).toBe(ALT);
    expect(thumbImgs()[0].getAttribute("alt")).toBe(`${ALT} – รูปที่ 1`);
  });

  it("a picture's description is its alt, in the big box and in its thumbnail; the others keep the old text", () => {
    renderGallery(gallery({ imageAlts: ["มองจากด้านหน้า", "", "ด้านข้าง"] }), { editing: false });
    expect(thumbImgs().map((i) => i.getAttribute("alt"))).toEqual(["มองจากด้านหน้า", `${ALT} – รูปที่ 2`, "ด้านข้าง"]);
    expect(shownImg().getAttribute("alt")).toBe("มองจากด้านหน้า");
    preview(2);
    expect(shownImg().getAttribute("alt")).toBe(`${ALT} – รูปที่ 2`);
    preview(3);
    expect(shownImg().getAttribute("alt")).toBe("ด้านข้าง");
  });

  it("a description of spaces only is no description; one with spaces round it is trimmed", () => {
    renderGallery(gallery({ imageAlts: ["   ", "  ด้านข้าง  "] }), { editing: false });
    expect(thumbImgs().map((i) => i.getAttribute("alt"))).toEqual([`${ALT} – รูปที่ 1`, "ด้านข้าง", `${ALT} – รูปที่ 3`]);
  });

  it("a gallery of one picture with a description: the description alone", () => {
    renderGallery(gallery({ imageUrls: [A], imageAlts: ["รูปเดียว"] }), { editing: false });
    expect(shownImg().getAttribute("alt")).toBe("รูปเดียว");
  });

  it("descriptions that are not text (stale or hand-made data) are ignored", () => {
    renderGallery(gallery({ imageAlts: [5, null, {}] as unknown as string[] }), { editing: false });
    expect(thumbImgs().map((i) => i.getAttribute("alt"))).toEqual([`${ALT} – รูปที่ 1`, `${ALT} – รูปที่ 2`, `${ALT} – รูปที่ 3`]);
  });

  it("a hidden picture is still not part of the page for a screen reader", () => {
    renderGallery(gallery({ imageAlts: ["หนึ่ง", "สอง", "สาม"] }), { editing: false });
    // Reaching for the gallery warms the others up (they are mounted, hidden).
    fireEvent.pointerEnter(thumbImgs()[1].closest("div[class*='cursor-pointer']")!);
    const hidden = bigImgs().filter((i) => i.className.includes("opacity-0"));
    expect(hidden).toHaveLength(2);
    expect(hidden.every((i) => i.getAttribute("alt") === "" && i.getAttribute("aria-hidden") === "true")).toBe(true);
  });
});
