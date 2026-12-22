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
  newSpecTableBlock,
  newImageBlock,
  insertBlockBefore,
  productPageTemplate,
} from "@/app/components/contentBlocks/newBlocks";
import type { ContentBlock } from "@/app/lib/types";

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

  it("a spec table: three empty rows, none of them a heading", () => {
    expect(newSpecTableBlock()).toEqual({
      id: expect.stringMatching(UUID),
      type: "spec-table",
      specRows: [
        { label: "", value: "" },
        { label: "", value: "" },
        { label: "", value: "" },
      ],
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
      newSpecTableBlock().id,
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

  it("two spec tables do not share one list of rows (nor one row object)", () => {
    const first = newSpecTableBlock();
    const second = newSpecTableBlock();
    expect(first.specRows).not.toBe(second.specRows);
    first.specRows![0].label = "x";
    first.specRows!.push({ label: "y", value: "" });
    expect(second.specRows).toEqual([
      { label: "", value: "" },
      { label: "", value: "" },
      { label: "", value: "" },
    ]);
    // …and the three rows of one table are three objects, not one
    expect(second.specRows![0]).not.toBe(second.specRows![1]);
  });

  it("no block starts with 'Edit this text' (the editor's own Thai placeholder shows instead)", () => {
    const all = [newTextBlock(), newTextImageBlock(), newGalleryBlock(), newYoutubeBlock(), newSpecTableBlock(), newImageBlock("/a.jpg")];
    expect(JSON.stringify(all)).not.toContain("Edit this text");
    expect(newTextBlock().content).toBe("");
    expect(newTextImageBlock().content).toBe("");
  });
});

// ─── where a block goes ──────────────────────────────────────────────────────

describe("insertBlockBefore — a new block goes before the block it was added above", () => {
  const a: ContentBlock = { id: "a", type: "text" };
  const b: ContentBlock = { id: "b", type: "image" };
  const c: ContentBlock = { id: "c", type: "youtube" };
  const added: ContentBlock = { id: "new", type: "gallery" };
  const ids = (blocks: ContentBlock[]) => blocks.map((x) => x.id);

  it("no id: at the end", () => {
    expect(ids(insertBlockBefore([a, b, c], added))).toEqual(["a", "b", "c", "new"]);
    expect(ids(insertBlockBefore([a, b, c], added, undefined))).toEqual(["a", "b", "c", "new"]);
  });

  it("the first block's id: right before it, at the very start", () => {
    expect(ids(insertBlockBefore([a, b, c], added, "a"))).toEqual(["new", "a", "b", "c"]);
  });

  it("a middle block's id: right before it", () => {
    expect(ids(insertBlockBefore([a, b, c], added, "b"))).toEqual(["a", "new", "b", "c"]);
  });

  it("the last block's id: right before it, not at the end", () => {
    expect(ids(insertBlockBefore([a, b, c], added, "c"))).toEqual(["a", "b", "new", "c"]);
  });

  it("an id no block has (it was deleted meanwhile): at the end", () => {
    expect(ids(insertBlockBefore([a, b, c], added, "gone"))).toEqual(["a", "b", "c", "new"]);
  });

  it("an empty list: the block alone, whatever the id", () => {
    expect(ids(insertBlockBefore([], added))).toEqual(["new"]);
    expect(ids(insertBlockBefore([], added, "x"))).toEqual(["new"]);
  });

  it("never changes the list it was given, and returns a new one", () => {
    const input = [a, b, c];
    const frozen = Object.freeze([...input]) as ContentBlock[];
    for (const beforeId of [undefined, "a", "b", "c", "gone"]) {
      const result = insertBlockBefore(frozen, added, beforeId);
      expect(result).not.toBe(frozen);
      expect(frozen).toHaveLength(3);
      expect(ids(frozen)).toEqual(["a", "b", "c"]);
    }
    const out = insertBlockBefore(input, added, "b");
    expect(out).not.toBe(input);
    expect(input).toEqual([a, b, c]);
  });

  it("keeps the very same block objects (nothing is copied or changed)", () => {
    const out = insertBlockBefore([a, b], added, "b");
    expect(out[0]).toBe(a);
    expect(out[1]).toBe(added);
    expect(out[2]).toBe(b);
  });
});

// ─── the product-page template (editor step 4.2) ─────────────────────────────

describe("productPageTemplate — five new blocks for a product's page", () => {
  it("is five blocks, in this order: จุดเด่น, the pictures, ข้อมูลทางเทคนิค, the spec table, the video", () => {
    const blocks = productPageTemplate();
    expect(blocks.map((b) => b.type)).toEqual(["text", "gallery", "text", "spec-table", "youtube"]);
  });

  it("the first block is the heading จุดเด่นของสินค้า and an empty paragraph under it, in the page's text style", () => {
    expect(productPageTemplate()[0]).toEqual({
      ...newTextBlock(),
      id: expect.stringMatching(UUID),
      content: "<h2>จุดเด่นของสินค้า</h2><p><br></p>",
    });
  });

  it("the second is an empty gallery, the product's pictures", () => {
    expect(productPageTemplate()[1]).toEqual({ ...newGalleryBlock(), id: expect.stringMatching(UUID) });
  });

  it("the third is the heading ข้อมูลทางเทคนิค alone, in the page's text style", () => {
    expect(productPageTemplate()[2]).toEqual({
      ...newTextBlock(),
      id: expect.stringMatching(UUID),
      content: "<h2>ข้อมูลทางเทคนิค</h2>",
    });
  });

  it("the fourth is a spec table with its three empty rows, the fifth a YouTube block with no link", () => {
    const blocks = productPageTemplate();
    expect(blocks[3]).toEqual({ ...newSpecTableBlock(), id: expect.stringMatching(UUID) });
    expect(blocks[4]).toEqual({ ...newYoutubeBlock(), id: expect.stringMatching(UUID) });
  });

  it("the headings are <h2>, what the editor's heading picker writes (the page has its own h1)", () => {
    const [first, , third] = productPageTemplate();
    expect(first.content).toMatch(/^<h2>[^<]+<\/h2>/);
    expect(third.content).toMatch(/^<h2>[^<]+<\/h2>$/);
    expect(JSON.stringify(productPageTemplate())).not.toContain("<h1");
  });

  it("every block has an id of its own, and every call makes five new ones", () => {
    const first = productPageTemplate();
    const second = productPageTemplate();
    const ids = [...first, ...second].map((b) => b.id);
    expect(ids.every((id) => UUID.test(id))).toBe(true);
    expect(new Set(ids).size).toBe(10);
  });

  it("two calls share nothing: not a block, not a list of pictures, not a spec row", () => {
    const first = productPageTemplate();
    const second = productPageTemplate();
    first.forEach((block, i) => expect(block).not.toBe(second[i]));
    expect(first[1].imageUrls).not.toBe(second[1].imageUrls);
    expect(first[3].specRows).not.toBe(second[3].specRows);
    first[1].imageUrls!.push("/a.jpg");
    first[3].specRows![0].label = "x";
    first[3].specRows!.push({ label: "y", value: "" });
    first[0].content = "changed";
    expect(second[1].imageUrls).toEqual([]);
    expect(second[3].specRows).toEqual([
      { label: "", value: "" },
      { label: "", value: "" },
      { label: "", value: "" },
    ]);
    expect(second[0].content).toBe("<h2>จุดเด่นของสินค้า</h2><p><br></p>");
  });

  it("the page's start-of-text defaults are not changed by a call (a later text block still starts empty)", () => {
    productPageTemplate();
    expect(newTextBlock().content).toBe("");
  });
});
