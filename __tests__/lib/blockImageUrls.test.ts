/**
 * lib/blockImageUrls.ts — which pictures a block list uses, and which a save took away.
 *
 * The showcase editor saves once ("บันทึก"). Only after that save does it offer to
 * delete from Cloudinary the pictures the saved page had before and no longer has:
 * `removedPictures(before, after)` works that out. A picture still used somewhere on
 * the page, or one that is not on Cloudinary, is never offered.
 */
import { describe, it, expect } from "vitest";
import {
  collectBlockImageUrls,
  isCloudinaryUrl,
  removedPictures,
  REMOVED_REASON,
} from "@/app/lib/blockImageUrls";
import { collectContentImageUrls } from "@/app/lib/cloudinaryHelper";
import type { ContentBlock } from "@/app/lib/types";

const cld = (name: string) => `https://res.cloudinary.com/demo/image/upload/v1/mycom/${name}.jpg`;
const block = (b: Partial<ContentBlock> & Pick<ContentBlock, "id" | "type">): ContentBlock => b as ContentBlock;

describe("isCloudinaryUrl", () => {
  it("is true for a Cloudinary picture", () => {
    expect(isCloudinaryUrl(cld("a"))).toBe(true);
  });
  it("is false for a picture kept anywhere else, an empty string and a non-string", () => {
    expect(isCloudinaryUrl("/images/old.jpg")).toBe(false);
    expect(isCloudinaryUrl("https://example.com/a.jpg")).toBe(false);
    expect(isCloudinaryUrl("")).toBe(false);
    expect(isCloudinaryUrl(undefined)).toBe(false);
    expect(isCloudinaryUrl(42)).toBe(false);
  });
});

describe("collectBlockImageUrls", () => {
  it("reads both imageUrl (image / text-image) and imageUrls (gallery), in page order", () => {
    const blocks = [
      block({ id: "1", type: "image", imageUrl: cld("a") }),
      block({ id: "2", type: "gallery", imageUrls: [cld("b"), cld("c")] }),
      block({ id: "3", type: "text-image", imageUrl: cld("d") }),
    ];
    expect(collectBlockImageUrls(blocks)).toEqual([cld("a"), cld("b"), cld("c"), cld("d")]);
  });

  it("lists a picture once, however often it is used", () => {
    const blocks = [
      block({ id: "1", type: "image", imageUrl: cld("a") }),
      block({ id: "2", type: "gallery", imageUrls: [cld("a"), cld("b")] }),
    ];
    expect(collectBlockImageUrls(blocks)).toEqual([cld("a"), cld("b")]);
  });

  it("skips empty and non-string entries and blocks with no picture", () => {
    const blocks = [
      block({ id: "1", type: "text", content: "x" }),
      block({ id: "2", type: "text-image", imageUrl: "" }),
      block({ id: "3", type: "gallery", imageUrls: ["", cld("a"), null as unknown as string] }),
    ];
    expect(collectBlockImageUrls(blocks)).toEqual([cld("a")]);
  });

  it("is what the server's collectContentImageUrls reads too — one rule, not two copies", () => {
    const blocks = [
      block({ id: "1", type: "image", imageUrl: cld("a") }),
      block({ id: "2", type: "gallery", imageUrls: [cld("b"), cld("a")] }),
    ];
    expect(collectContentImageUrls({ id: "c", title: "t", blocks, createdAt: "2026-01-01" })).toEqual(
      collectBlockImageUrls(blocks)
    );
  });
});

describe("removedPictures", () => {
  it("a deleted image block: its picture, with the reason", () => {
    const before = [block({ id: "1", type: "image", imageUrl: cld("a") }), block({ id: "2", type: "text", content: "x" })];
    const after = [before[1]];
    expect(removedPictures(before, after)).toEqual([{ url: cld("a"), reason: REMOVED_REASON.imageBlock }]);
  });

  it("a deleted text-and-picture block: its picture", () => {
    const before = [block({ id: "1", type: "text-image", imageUrl: cld("a"), content: "x" })];
    expect(removedPictures(before, [])).toEqual([{ url: cld("a"), reason: REMOVED_REASON.textImageBlock }]);
  });

  it("a deleted gallery: every picture in it", () => {
    const before = [block({ id: "1", type: "gallery", imageUrls: [cld("a"), cld("b")] })];
    expect(removedPictures(before, [])).toEqual([
      { url: cld("a"), reason: REMOVED_REASON.galleryBlock },
      { url: cld("b"), reason: REMOVED_REASON.galleryBlock },
    ]);
  });

  it("a replaced picture: the old one", () => {
    const before = [block({ id: "1", type: "image", imageUrl: cld("old") })];
    const after = [block({ id: "1", type: "image", imageUrl: cld("new") })];
    expect(removedPictures(before, after)).toEqual([{ url: cld("old"), reason: REMOVED_REASON.replaced }]);
  });

  it("a thumbnail taken off a gallery that stays: that picture", () => {
    const before = [block({ id: "g", type: "gallery", imageUrls: [cld("a"), cld("b"), cld("c")] })];
    const after = [block({ id: "g", type: "gallery", imageUrls: [cld("a"), cld("c")] })];
    expect(removedPictures(before, after)).toEqual([{ url: cld("b"), reason: REMOVED_REASON.galleryThumb }]);
  });

  it("a picture still used on the page is not offered, even when its block went", () => {
    const before = [
      block({ id: "1", type: "image", imageUrl: cld("a") }),
      block({ id: "2", type: "text-image", imageUrl: cld("a"), content: "x" }),
    ];
    // The text-and-picture block still shows it.
    expect(removedPictures(before, [before[1]])).toEqual([]);
  });

  it("a picture that moved to another block is not offered", () => {
    const before = [block({ id: "1", type: "image", imageUrl: cld("a") }), block({ id: "2", type: "gallery", imageUrls: [] })];
    const after = [block({ id: "1", type: "image", imageUrl: cld("b") }), block({ id: "2", type: "gallery", imageUrls: [cld("a")] })];
    // "a" is no longer the first block's picture, but the gallery has it now.
    expect(removedPictures(before, after)).toEqual([]);
  });

  it("a picture used twice that goes from both places is offered once", () => {
    const before = [
      block({ id: "1", type: "image", imageUrl: cld("a") }),
      block({ id: "2", type: "gallery", imageUrls: [cld("a"), cld("b")] }),
    ];
    const removed = removedPictures(before, []);
    expect(removed.map((r) => r.url)).toEqual([cld("a"), cld("b")]);
  });

  it("a picture that is not on Cloudinary is never offered", () => {
    const before = [
      block({ id: "1", type: "image", imageUrl: "/images/old.jpg" }),
      block({ id: "2", type: "gallery", imageUrls: ["https://example.com/x.jpg", cld("a")] }),
    ];
    expect(removedPictures(before, []).map((r) => r.url)).toEqual([cld("a")]);
  });

  it("offers nothing when nothing was taken away: a reorder, a new picture, a text edit", () => {
    const before = [
      block({ id: "1", type: "image", imageUrl: cld("a") }),
      block({ id: "2", type: "text", content: "x" }),
    ];
    const after = [
      block({ id: "2", type: "text", content: "changed" }),
      block({ id: "1", type: "image", imageUrl: cld("a") }),
      block({ id: "3", type: "image", imageUrl: cld("added") }),
    ];
    expect(removedPictures(before, after)).toEqual([]);
  });

  it("is in the order the pictures were on the old page, and changes neither list", () => {
    const before = [
      block({ id: "1", type: "image", imageUrl: cld("a") }),
      block({ id: "2", type: "gallery", imageUrls: [cld("b"), cld("c")] }),
    ];
    const after = [block({ id: "2", type: "gallery", imageUrls: [cld("c")] })];
    const beforeCopy = JSON.parse(JSON.stringify(before));
    const afterCopy = JSON.parse(JSON.stringify(after));
    expect(removedPictures(before, after).map((r) => r.url)).toEqual([cld("a"), cld("b")]);
    expect(before).toEqual(beforeCopy);
    expect(after).toEqual(afterCopy);
  });
});
