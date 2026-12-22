/**
 * blockShownToVisitor — the ONE rule for "is there anything in this block a visitor would see?"
 * (editor step 4.2). In view mode (a visitor, the admin's view and the editors' preview) the block list
 * draws only the blocks for which it says yes: an empty picture box, an empty gallery, a YouTube block
 * without a link, a spec table without a row and a text-and-picture block with neither text nor picture
 * are not drawn at all. A text block is always drawn (what it does when empty is left as it was).
 *
 * `hasBlockText` / `hasBlockPicture` are the two questions the list asks of a text-and-picture block to
 * decide between "both", "text only" and "nothing".
 */
import { describe, it, expect } from "vitest";

import { blockShownToVisitor, hasBlockPicture, hasBlockText } from "@/app/components/contentBlocks/blockShownToVisitor";
import type { ContentBlock, SpecRow } from "@/app/lib/types";

const PHOTO = "https://res.cloudinary.com/demo/image/upload/v1/mycom/photo.jpg";
const block = (b: Partial<ContentBlock> & Pick<ContentBlock, "type">): ContentBlock => ({ id: "b1", ...b });

describe("blockShownToVisitor — a text block is always drawn", () => {
  it.each([undefined, "", "<p><br></p>", "<p>&nbsp;</p>", "<p>สวัสดี</p>"])("content %j", (content) => {
    expect(blockShownToVisitor(block({ type: "text", content }))).toBe(true);
  });
});

describe("blockShownToVisitor — a picture block", () => {
  it("is drawn with a picture", () => {
    expect(blockShownToVisitor(block({ type: "image", imageUrl: PHOTO }))).toBe(true);
  });

  it.each([undefined, "", "   "])("is not drawn with imageUrl %j", (imageUrl) => {
    expect(blockShownToVisitor(block({ type: "image", imageUrl }))).toBe(false);
  });
});

describe("blockShownToVisitor — a text-and-picture block", () => {
  const cases: Array<[string, Partial<ContentBlock>, boolean]> = [
    ["text and picture", { content: "<p>ข้อความ</p>", imageUrl: PHOTO }, true],
    ["text only", { content: "<p>ข้อความ</p>", imageUrl: "" }, true],
    ["text only (no imageUrl at all)", { content: "<p>ข้อความ</p>" }, true],
    ["picture only", { content: "", imageUrl: PHOTO }, true],
    ["picture and an empty paragraph", { content: "<p><br></p>", imageUrl: PHOTO }, true],
    ["neither", { content: "", imageUrl: "" }, false],
    ["neither (nothing set)", {}, false],
    ["an empty paragraph and no picture", { content: "<p><br></p>", imageUrl: "" }, false],
    ["only &nbsp; and no picture", { content: "<p>&nbsp;</p>", imageUrl: "" }, false],
    ["only spaces as the address", { content: "", imageUrl: "  " }, false],
  ];
  it.each(cases)("%s", (_name, fields, shown) => {
    expect(blockShownToVisitor(block({ type: "text-image", ...fields }))).toBe(shown);
  });
});

describe("blockShownToVisitor — a gallery", () => {
  it("is drawn from its first picture on (one is enough)", () => {
    expect(blockShownToVisitor(block({ type: "gallery", imageUrls: [PHOTO] }))).toBe(true);
    expect(blockShownToVisitor(block({ type: "gallery", imageUrls: [PHOTO, PHOTO] }))).toBe(true);
  });

  it("is not drawn with no pictures, an empty list or no list", () => {
    expect(blockShownToVisitor(block({ type: "gallery", imageUrls: [] }))).toBe(false);
    expect(blockShownToVisitor(block({ type: "gallery" }))).toBe(false);
  });
});

describe("blockShownToVisitor — a YouTube block", () => {
  it("is drawn with a link", () => {
    expect(blockShownToVisitor(block({ type: "youtube", youtubeUrl: "https://youtu.be/dQw4w9WgXcQ" }))).toBe(true);
  });

  it.each([undefined, "", "   "])("is not drawn with youtubeUrl %j", (youtubeUrl) => {
    expect(blockShownToVisitor(block({ type: "youtube", youtubeUrl }))).toBe(false);
  });
});

describe("blockShownToVisitor — a spec table", () => {
  const spec = (specRows?: SpecRow[]) => block({ type: "spec-table", specRows });

  it("is drawn from its first row with something in it", () => {
    expect(blockShownToVisitor(spec([{ label: "รุ่น", value: "" }]))).toBe(true);
    expect(blockShownToVisitor(spec([{ label: "", value: "220 g" }]))).toBe(true);
    expect(blockShownToVisitor(spec([{ label: "", value: "" }, { label: "ข้อมูลทั่วไป", value: "", heading: true }]))).toBe(true);
  });

  it("is not drawn with no rows, only blank rows, or only a heading with no text", () => {
    expect(blockShownToVisitor(spec())).toBe(false);
    expect(blockShownToVisitor(spec([]))).toBe(false);
    expect(blockShownToVisitor(spec([{ label: "", value: "" }, { label: "", value: "" }, { label: "", value: "" }]))).toBe(false);
    expect(blockShownToVisitor(spec([{ label: "  ", value: " " }]))).toBe(false);
    expect(blockShownToVisitor(spec([{ label: "", value: "", heading: true }]))).toBe(false);
  });

  it("is the same answer as the table's own: a row a visitor would see", () => {
    // A row the data holds wrongly (not text) shows nothing, as it does in the table itself.
    const odd = [{ label: 5, value: null }] as unknown as SpecRow[];
    expect(blockShownToVisitor(spec(odd))).toBe(false);
  });
});

describe("blockShownToVisitor — a block of a kind this code does not know", () => {
  // The list draws any other kind as a YouTube block, so the rule is the YouTube one.
  const odd = (fields: Partial<ContentBlock>) => ({ id: "b1", type: "banner", ...fields }) as unknown as ContentBlock;

  it("follows the YouTube rule: drawn with a link, not without", () => {
    expect(blockShownToVisitor(odd({ youtubeUrl: "https://youtu.be/x" }))).toBe(true);
    expect(blockShownToVisitor(odd({}))).toBe(false);
  });
});

describe("hasBlockText / hasBlockPicture", () => {
  it("text: any visible text counts; tags, &nbsp; and spaces are nothing", () => {
    expect(hasBlockText(block({ type: "text-image", content: "<p>สวัสดี</p>" }))).toBe(true);
    expect(hasBlockText(block({ type: "text-image", content: "plain" }))).toBe(true);
    expect(hasBlockText(block({ type: "text-image", content: "<h2>หัวข้อ</h2>" }))).toBe(true);
    expect(hasBlockText(block({ type: "text-image" }))).toBe(false);
    expect(hasBlockText(block({ type: "text-image", content: "" }))).toBe(false);
    expect(hasBlockText(block({ type: "text-image", content: "<p><br></p>" }))).toBe(false);
    expect(hasBlockText(block({ type: "text-image", content: "<p>&nbsp;</p>" }))).toBe(false);
    expect(hasBlockText(block({ type: "text-image", content: "<p>   </p>" }))).toBe(false);
  });

  it("picture: an address with something in it; none, empty or spaces are no picture", () => {
    expect(hasBlockPicture(block({ type: "text-image", imageUrl: PHOTO }))).toBe(true);
    expect(hasBlockPicture(block({ type: "text-image" }))).toBe(false);
    expect(hasBlockPicture(block({ type: "text-image", imageUrl: "" }))).toBe(false);
    expect(hasBlockPicture(block({ type: "text-image", imageUrl: "   " }))).toBe(false);
  });
});
