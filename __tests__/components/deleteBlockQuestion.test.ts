/**
 * blockHasContent / deleteBlockQuestion — when ✕ on a block asks, and what it asks.
 *
 * A block with nothing in it (just added, still empty) goes at once: a question
 * about deleting nothing is only a click in the way. A block with something in it
 * asks first, in Thai, saying WHAT is about to go — and, on the page that saves
 * later (/showcase/[id]), that the delete only takes effect when the admin saves.
 */
import { describe, it, expect } from "vitest";

import { blockHasContent, deleteBlockQuestion } from "@/app/components/contentBlocks/deleteBlockQuestion";
import type { ContentBlock, SpecRow } from "@/app/lib/types";

const PHOTO = "https://res.cloudinary.com/demo/image/upload/v1/mycom/photo.jpg";
const block = (b: Partial<ContentBlock> & Pick<ContentBlock, "type">): ContentBlock => ({ id: "b1", ...b });

describe("blockHasContent — text", () => {
  it.each([
    ["text", "text"],
    ["text-image", "text-image"],
  ] as const)("a %s block with a word in it has content", (_name, type) => {
    expect(blockHasContent(block({ type, content: "<p>สวัสดี</p>" }))).toBe(true);
    expect(blockHasContent(block({ type, content: "plain text" }))).toBe(true);
  });

  it.each(["text", "text-image"] as const)("a %s block with no text has none", (type) => {
    expect(blockHasContent(block({ type }))).toBe(false);
    expect(blockHasContent(block({ type, content: "" }))).toBe(false);
  });

  it("an editor's empty paragraph is nothing: <p><br></p>", () => {
    expect(blockHasContent(block({ type: "text", content: "<p><br></p>" }))).toBe(false);
    expect(blockHasContent(block({ type: "text", content: "<p></p><p><br></p>" }))).toBe(false);
  });

  it("spaces are nothing: &nbsp; and blanks", () => {
    expect(blockHasContent(block({ type: "text", content: "<p>&nbsp;</p>" }))).toBe(false);
    expect(blockHasContent(block({ type: "text", content: "&nbsp;" }))).toBe(false);
    expect(blockHasContent(block({ type: "text", content: "<p>   </p>" }))).toBe(false);
  });

  it("a heading or a link with text is something", () => {
    expect(blockHasContent(block({ type: "text", content: "<h2>หัวข้อ</h2>" }))).toBe(true);
    expect(blockHasContent(block({ type: "text", content: '<p><a href="https://example.com">x</a></p>' }))).toBe(true);
  });
});

describe("blockHasContent — pictures and video", () => {
  it("a picture block has content with a picture, none without", () => {
    expect(blockHasContent(block({ type: "image", imageUrl: PHOTO }))).toBe(true);
    expect(blockHasContent(block({ type: "image", imageUrl: "" }))).toBe(false);
    expect(blockHasContent(block({ type: "image" }))).toBe(false);
  });

  it("a text-and-picture block: the picture alone is enough, so is the text alone", () => {
    expect(blockHasContent(block({ type: "text-image", imageUrl: PHOTO, content: "" }))).toBe(true);
    expect(blockHasContent(block({ type: "text-image", imageUrl: "", content: "<p>x</p>" }))).toBe(true);
    expect(blockHasContent(block({ type: "text-image", imageUrl: "", content: "<p><br></p>" }))).toBe(false);
  });

  it("a gallery has content from its first picture", () => {
    expect(blockHasContent(block({ type: "gallery", imageUrls: [PHOTO] }))).toBe(true);
    expect(blockHasContent(block({ type: "gallery", imageUrls: [] }))).toBe(false);
    expect(blockHasContent(block({ type: "gallery" }))).toBe(false);
  });

  it("a YouTube block has content once a link is in it", () => {
    expect(blockHasContent(block({ type: "youtube", youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }))).toBe(true);
    expect(blockHasContent(block({ type: "youtube", youtubeUrl: "" }))).toBe(false);
    expect(blockHasContent(block({ type: "youtube", youtubeUrl: "   " }))).toBe(false);
    expect(blockHasContent(block({ type: "youtube" }))).toBe(false);
  });
});

describe("blockHasContent — a spec table", () => {
  const spec = (specRows?: SpecRow[]) => block({ type: "spec-table", specRows });

  it("has content from its first row with a word in it", () => {
    expect(blockHasContent(spec([{ label: "รุ่น", value: "" }]))).toBe(true);
    expect(blockHasContent(spec([{ label: "", value: "220 g" }]))).toBe(true);
    expect(blockHasContent(spec([{ label: "", value: "" }, { label: "ข้อมูลทั่วไป", value: "", heading: true }]))).toBe(true);
  });

  it("is empty with no rows, with empty rows, with rows of spaces, or with a heading that has no text", () => {
    expect(blockHasContent(spec())).toBe(false);
    expect(blockHasContent(spec([]))).toBe(false);
    expect(blockHasContent(spec([{ label: "", value: "" }, { label: "", value: "" }, { label: "", value: "" }]))).toBe(false);
    expect(blockHasContent(spec([{ label: "  ", value: " " }]))).toBe(false);
    expect(blockHasContent(spec([{ label: "", value: "", heading: true }]))).toBe(false);
  });
});

describe("deleteBlockQuestion — the words, by kind of block", () => {
  const later = { savedLater: false };

  it("text", () => {
    expect(deleteBlockQuestion(block({ type: "text", content: "x" }), later)).toBe("ต้องการลบบล็อกข้อความนี้ใช่ไหม?");
  });

  it("picture", () => {
    expect(deleteBlockQuestion(block({ type: "image", imageUrl: PHOTO }), later)).toBe("ต้องการลบรูปภาพนี้ใช่ไหม?");
  });

  it("text and picture", () => {
    expect(deleteBlockQuestion(block({ type: "text-image", content: "x" }), later)).toBe(
      "ต้องการลบบล็อกข้อความและรูปภาพนี้ใช่ไหม?"
    );
  });

  it("gallery: says how many pictures go with it", () => {
    expect(deleteBlockQuestion(block({ type: "gallery", imageUrls: [PHOTO, PHOTO, PHOTO] }), later)).toBe(
      "ต้องการลบแกลเลอรีนี้ (3 รูป) ใช่ไหม?"
    );
    expect(deleteBlockQuestion(block({ type: "gallery", imageUrls: [PHOTO] }), later)).toBe(
      "ต้องการลบแกลเลอรีนี้ (1 รูป) ใช่ไหม?"
    );
  });

  it("YouTube", () => {
    expect(deleteBlockQuestion(block({ type: "youtube", youtubeUrl: "https://youtu.be/x" }), later)).toBe(
      "ต้องการลบวิดีโอ YouTube นี้ใช่ไหม?"
    );
  });

  it("spec table: says how many rows go with it — the rows with something in them, not the empty ones", () => {
    const rows: SpecRow[] = [
      { label: "ข้อมูลทั่วไป", value: "", heading: true },
      { label: "รุ่น", value: "PR224" },
      { label: "", value: "" },
      { label: "พิกัด", value: "220 g" },
      { label: "  ", value: " " },
    ];
    expect(deleteBlockQuestion(block({ type: "spec-table", specRows: rows }), later)).toBe("ต้องการลบตารางสเปกนี้ (3 แถว) ใช่ไหม?");
    expect(deleteBlockQuestion(block({ type: "spec-table", specRows: rows.slice(1, 2) }), later)).toBe("ต้องการลบตารางสเปกนี้ (1 แถว) ใช่ไหม?");
  });
});

describe("deleteBlockQuestion — savedLater", () => {
  const TAIL = " การลบจะมีผลเมื่อกดบันทึก";

  it.each([
    [block({ type: "text", content: "x" }), "ต้องการลบบล็อกข้อความนี้ใช่ไหม?"],
    [block({ type: "image", imageUrl: PHOTO }), "ต้องการลบรูปภาพนี้ใช่ไหม?"],
    [block({ type: "text-image", content: "x" }), "ต้องการลบบล็อกข้อความและรูปภาพนี้ใช่ไหม?"],
    [block({ type: "gallery", imageUrls: [PHOTO, PHOTO] }), "ต้องการลบแกลเลอรีนี้ (2 รูป) ใช่ไหม?"],
    [block({ type: "youtube", youtubeUrl: "https://youtu.be/x" }), "ต้องการลบวิดีโอ YouTube นี้ใช่ไหม?"],
    [block({ type: "spec-table", specRows: [{ label: "a", value: "1" }, { label: "b", value: "2" }] }), "ต้องการลบตารางสเปกนี้ (2 แถว) ใช่ไหม?"],
  ])("adds the note that the delete takes effect on save (%#)", (b, question) => {
    expect(deleteBlockQuestion(b, { savedLater: true })).toBe(question + TAIL);
    expect(deleteBlockQuestion(b, { savedLater: false })).toBe(question);
  });
});
