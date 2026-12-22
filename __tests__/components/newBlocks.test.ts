/**
 * newBlocks — the ONE set of starting values for a block added to a content page.
 *
 * /showcase/[id] (edit mode) and /create-content each had their own copy of these,
 * and the copies had drifted: one started a text block empty and the other with the
 * English words "Edit this text" (and a black text colour against the page's gray-900).
 * Now both pages call these, and no block starts with a text the admin has to delete.
 */
import { describe, it, expect } from "vitest";

import {
  newTextBlock,
  newTextImageBlock,
  newGalleryBlock,
  newYoutubeBlock,
  newImageBlock,
} from "@/app/components/contentBlocks/newBlocks";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe("newBlocks — what each kind starts with", () => {
  it("a text block: empty, in the page's text style", () => {
    expect(newTextBlock()).toEqual({
      id: expect.stringMatching(UUID),
      type: "text",
      content: "",
      fontSize: "16",
      fontWeight: "400",
      textAlign: "left",
      textColor: "#111827",
    });
  });

  it("a text-and-picture block: empty text, no picture, the picture on the right", () => {
    expect(newTextImageBlock()).toEqual({
      id: expect.stringMatching(UUID),
      type: "text-image",
      content: "",
      imageUrl: "",
      imagePosition: "right",
      fontSize: "16",
      fontWeight: "400",
      textAlign: "left",
      textColor: "#111827",
    });
  });

  it("a gallery: no pictures, the first one selected", () => {
    expect(newGalleryBlock()).toEqual({
      id: expect.stringMatching(UUID),
      type: "gallery",
      imageUrls: [],
      selectedImageIndex: 0,
    });
  });

  it("a YouTube block: no link yet", () => {
    expect(newYoutubeBlock()).toEqual({
      id: expect.stringMatching(UUID),
      type: "youtube",
      youtubeUrl: "",
    });
  });

  it("a picture block: the address of the picture that was just uploaded", () => {
    const url = "https://res.cloudinary.com/demo/image/upload/v1/mycom/new.jpg";
    expect(newImageBlock(url)).toEqual({
      id: expect.stringMatching(UUID),
      type: "image",
      imageUrl: url,
    });
  });
});

describe("newBlocks — ids and shared state", () => {
  it("every call makes a fresh id", () => {
    const ids = [
      newTextBlock().id,
      newTextBlock().id,
      newTextImageBlock().id,
      newGalleryBlock().id,
      newYoutubeBlock().id,
      newImageBlock("/a.jpg").id,
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("two galleries do not share one list of pictures", () => {
    const first = newGalleryBlock();
    const second = newGalleryBlock();
    first.imageUrls!.push("/a.jpg");
    expect(second.imageUrls).toEqual([]);
  });

  it("no block starts with 'Edit this text' (the editor's own Thai placeholder shows instead)", () => {
    const all = [newTextBlock(), newTextImageBlock(), newGalleryBlock(), newYoutubeBlock(), newImageBlock("/a.jpg")];
    expect(JSON.stringify(all)).not.toContain("Edit this text");
    expect(newTextBlock().content).toBe("");
    expect(newTextImageBlock().content).toBe("");
  });
});
