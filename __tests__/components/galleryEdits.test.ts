/**
 * galleryEdits — the gallery's order operations (editor step 3.4), pure: each takes the block
 * and returns what to hand to onUpdateBlock.
 *
 * Three things must stay in step with each other, whatever is done:
 *  - `imageUrls` (the pictures, in order),
 *  - `selectedImageIndex` — the picture a visitor sees first. It FOLLOWS ITS PICTURE when pictures
 *    move, and (a fix) when a picture BEFORE it is removed; the old code kept the number, so the
 *    "first" silently became another picture,
 *  - `imageAlts` — the descriptions, parallel to `imageUrls` — only when the block has any.
 * The block that comes in is never changed.
 */
import { describe, it, expect } from "vitest";

import {
  moveGalleryPicture,
  makeGalleryPictureFirst,
  removeGalleryPicture,
  setGalleryPictureAlt,
  previewIndexAfterRemove,
} from "@/app/components/contentBlocks/galleryEdits";
import type { ContentBlock } from "@/app/lib/types";

const [a, b, c, d] = ["a", "b", "c", "d"].map((n) => `https://res.cloudinary.com/demo/image/upload/v1/mycom/${n}.jpg`);

const gallery = (extra: Partial<ContentBlock> = {}): ContentBlock => ({
  id: "g1",
  type: "gallery",
  imageUrls: [a, b, c, d],
  selectedImageIndex: 0,
  ...extra,
});

/** A block whose arrays cannot be changed: a helper that mutates them throws. */
function frozen(block: ContentBlock): ContentBlock {
  return Object.freeze({
    ...block,
    imageUrls: block.imageUrls ? Object.freeze([...block.imageUrls]) : undefined,
    imageAlts: block.imageAlts ? Object.freeze([...block.imageAlts]) : undefined,
  }) as ContentBlock;
}

describe("moveGalleryPicture", () => {
  it("swaps a picture with its right neighbour", () => {
    expect(moveGalleryPicture(gallery({ selectedImageIndex: 3 }), 1, "right")).toEqual({
      imageUrls: [a, c, b, d],
      selectedImageIndex: 3,
    });
  });

  it("swaps a picture with its left neighbour", () => {
    expect(moveGalleryPicture(gallery({ selectedImageIndex: 3 }), 2, "left")).toEqual({
      imageUrls: [a, c, b, d],
      selectedImageIndex: 3,
    });
  });

  it("does nothing at the ends: the first cannot go left, the last cannot go right", () => {
    expect(moveGalleryPicture(gallery(), 0, "left")).toEqual({});
    expect(moveGalleryPicture(gallery(), 3, "right")).toEqual({});
  });

  it("does nothing for a place that is not there", () => {
    expect(moveGalleryPicture(gallery(), -1, "right")).toEqual({});
    expect(moveGalleryPicture(gallery(), 4, "left")).toEqual({});
    expect(moveGalleryPicture(gallery({ imageUrls: [] }), 0, "right")).toEqual({});
    expect(moveGalleryPicture({ id: "g", type: "gallery" }, 0, "right")).toEqual({});
  });

  it("the first-shown picture moves: selectedImageIndex goes with it", () => {
    // a is first-shown, and goes right.
    expect(moveGalleryPicture(gallery({ selectedImageIndex: 0 }), 0, "right")).toEqual({
      imageUrls: [b, a, c, d],
      selectedImageIndex: 1,
    });
    // c is first-shown, and goes left.
    expect(moveGalleryPicture(gallery({ selectedImageIndex: 2 }), 2, "left")).toEqual({
      imageUrls: [a, c, b, d],
      selectedImageIndex: 1,
    });
  });

  it("another picture moves across the first-shown one: it stays the first-shown picture", () => {
    // b is first-shown; a goes right, past it: b is now at 0.
    expect(moveGalleryPicture(gallery({ selectedImageIndex: 1 }), 0, "right")).toEqual({
      imageUrls: [b, a, c, d],
      selectedImageIndex: 0,
    });
    // b is first-shown; c goes left, past it: b is now at 2.
    expect(moveGalleryPicture(gallery({ selectedImageIndex: 1 }), 2, "left")).toEqual({
      imageUrls: [a, c, b, d],
      selectedImageIndex: 2,
    });
    // c is first-shown; d goes left, past it.
    expect(moveGalleryPicture(gallery({ selectedImageIndex: 2 }), 3, "left")).toEqual({
      imageUrls: [a, b, d, c],
      selectedImageIndex: 3,
    });
  });

  it("a stored selectedImageIndex past the end means the last picture, as the gallery shows it", () => {
    // 9 on four pictures: d is first-shown. d goes left.
    expect(moveGalleryPicture(gallery({ selectedImageIndex: 9 }), 3, "left")).toEqual({
      imageUrls: [a, b, d, c],
      selectedImageIndex: 2,
    });
  });

  it("no selectedImageIndex means the first picture", () => {
    const block: ContentBlock = { id: "g", type: "gallery", imageUrls: [a, b] };
    expect(moveGalleryPicture(block, 0, "right")).toEqual({ imageUrls: [b, a], selectedImageIndex: 1 });
  });

  it("the descriptions move with their pictures", () => {
    expect(moveGalleryPicture(gallery({ imageAlts: ["A", "B", "C", "D"] }), 1, "left")).toEqual({
      imageUrls: [b, a, c, d],
      selectedImageIndex: 1,
      imageAlts: ["B", "A", "C", "D"],
    });
  });

  it("descriptions fewer than the pictures are padded first, so they still line up", () => {
    expect(moveGalleryPicture(gallery({ imageAlts: ["A"] }), 0, "right")).toEqual({
      imageUrls: [b, a, c, d],
      selectedImageIndex: 1,
      imageAlts: ["", "A", "", ""],
    });
  });

  it("descriptions more than the pictures (left over) are cut to the pictures", () => {
    const block = gallery({ imageUrls: [a, b], imageAlts: ["A", "B", "C", "D"] });
    expect(moveGalleryPicture(block, 0, "right").imageAlts).toEqual(["B", "A"]);
  });

  it("a block with no descriptions gets none: the key is not there at all", () => {
    expect(moveGalleryPicture(gallery(), 1, "right")).not.toHaveProperty("imageAlts");
  });

  it("never changes the block it was given", () => {
    const block = frozen(gallery({ selectedImageIndex: 1, imageAlts: ["A", "B"] }));
    const copy = JSON.parse(JSON.stringify(block));
    expect(() => moveGalleryPicture(block, 1, "left")).not.toThrow();
    expect(block).toEqual(copy);
  });
});

describe("makeGalleryPictureFirst", () => {
  it("moves the picture to the front and makes it the first-shown one", () => {
    expect(makeGalleryPictureFirst(gallery({ selectedImageIndex: 3 }), 2)).toEqual({
      imageUrls: [c, a, b, d],
      selectedImageIndex: 0,
    });
  });

  it("the last picture goes to the front, the rest keep their order", () => {
    expect(makeGalleryPictureFirst(gallery(), 3)).toEqual({
      imageUrls: [d, a, b, c],
      selectedImageIndex: 0,
    });
  });

  it("the picture already at the front: the order stays, and it becomes the first-shown one", () => {
    expect(makeGalleryPictureFirst(gallery({ selectedImageIndex: 2 }), 0)).toEqual({
      imageUrls: [a, b, c, d],
      selectedImageIndex: 0,
    });
  });

  it("does nothing for a place that is not there", () => {
    expect(makeGalleryPictureFirst(gallery(), -1)).toEqual({});
    expect(makeGalleryPictureFirst(gallery(), 4)).toEqual({});
    expect(makeGalleryPictureFirst({ id: "g", type: "gallery" }, 0)).toEqual({});
  });

  it("the description goes to the front with its picture", () => {
    expect(makeGalleryPictureFirst(gallery({ imageAlts: ["A", "B", "C", "D"] }), 2)).toEqual({
      imageUrls: [c, a, b, d],
      selectedImageIndex: 0,
      imageAlts: ["C", "A", "B", "D"],
    });
  });

  it("descriptions fewer than the pictures are padded", () => {
    expect(makeGalleryPictureFirst(gallery({ imageAlts: ["A", "B"] }), 1).imageAlts).toEqual(["B", "A", "", ""]);
  });

  it("a block with no descriptions gets none", () => {
    expect(makeGalleryPictureFirst(gallery(), 2)).not.toHaveProperty("imageAlts");
  });

  it("never changes the block it was given", () => {
    const block = frozen(gallery({ selectedImageIndex: 2, imageAlts: ["A", "B", "C", "D"] }));
    const copy = JSON.parse(JSON.stringify(block));
    expect(() => makeGalleryPictureFirst(block, 3)).not.toThrow();
    expect(block).toEqual(copy);
  });
});

describe("removeGalleryPicture", () => {
  it("takes the picture out", () => {
    expect(removeGalleryPicture(gallery({ selectedImageIndex: 0 }), 2)).toEqual({
      imageUrls: [a, b, d],
      selectedImageIndex: 0,
    });
  });

  it("a picture AFTER the first-shown one: the first-shown one stays where it is", () => {
    expect(removeGalleryPicture(gallery({ selectedImageIndex: 1 }), 3).selectedImageIndex).toBe(1);
  });

  it("a picture BEFORE the first-shown one: its number is one less, so it is still the same picture", () => {
    // The old code kept 2, which after this is d: the first picture changed silently.
    expect(removeGalleryPicture(gallery({ selectedImageIndex: 2 }), 0)).toEqual({
      imageUrls: [b, c, d],
      selectedImageIndex: 1,
    });
    expect(removeGalleryPicture(gallery({ selectedImageIndex: 3 }), 1)).toEqual({
      imageUrls: [a, c, d],
      selectedImageIndex: 2,
    });
  });

  it("the first-shown picture itself: the front one is shown first again", () => {
    expect(removeGalleryPicture(gallery({ selectedImageIndex: 2 }), 2)).toEqual({
      imageUrls: [a, b, d],
      selectedImageIndex: 0,
    });
    // Even when it was the last one — never past the end.
    expect(removeGalleryPicture(gallery({ selectedImageIndex: 3 }), 3)).toEqual({
      imageUrls: [a, b, c],
      selectedImageIndex: 0,
    });
  });

  it("the last picture of the gallery leaves none, and the index 0", () => {
    expect(removeGalleryPicture(gallery({ imageUrls: [a], selectedImageIndex: 0 }), 0)).toEqual({
      imageUrls: [],
      selectedImageIndex: 0,
    });
  });

  it("never leaves selectedImageIndex past the end", () => {
    // 7 on four pictures means d (the last). Removing a: d is now at 2.
    expect(removeGalleryPicture(gallery({ selectedImageIndex: 7 }), 0).selectedImageIndex).toBe(2);
    // Removing d itself: the front one.
    expect(removeGalleryPicture(gallery({ selectedImageIndex: 7 }), 3).selectedImageIndex).toBe(0);
    // A stored number past the end, a picture after it removed: still inside.
    const three = gallery({ imageUrls: [a, b, c], selectedImageIndex: 5 });
    const result = removeGalleryPicture(three, 1);
    expect(result.selectedImageIndex).toBeLessThan(result.imageUrls!.length);
  });

  it("does nothing for a place that is not there", () => {
    expect(removeGalleryPicture(gallery(), -1)).toEqual({});
    expect(removeGalleryPicture(gallery(), 4)).toEqual({});
    expect(removeGalleryPicture({ id: "g", type: "gallery" }, 0)).toEqual({});
  });

  it("the description goes with its picture", () => {
    expect(removeGalleryPicture(gallery({ imageAlts: ["A", "B", "C", "D"] }), 1).imageAlts).toEqual(["A", "C", "D"]);
  });

  it("descriptions fewer than the pictures are padded first, so the rest still line up", () => {
    // Only a is described; take b out: c and d have none.
    expect(removeGalleryPicture(gallery({ imageAlts: ["A"] }), 1).imageAlts).toEqual(["A", "", ""]);
    // Take a out: nothing left described.
    expect(removeGalleryPicture(gallery({ imageAlts: ["A"] }), 0).imageAlts).toEqual(["", "", ""]);
  });

  it("a block with no descriptions gets none", () => {
    expect(removeGalleryPicture(gallery(), 1)).not.toHaveProperty("imageAlts");
  });

  it("never changes the block it was given", () => {
    const block = frozen(gallery({ selectedImageIndex: 2, imageAlts: ["A", "B", "C", "D"] }));
    const copy = JSON.parse(JSON.stringify(block));
    expect(() => removeGalleryPicture(block, 0)).not.toThrow();
    expect(block).toEqual(copy);
  });
});

describe("setGalleryPictureAlt", () => {
  it("a block with no descriptions yet: one array, as long as the pictures, the rest empty", () => {
    expect(setGalleryPictureAlt(gallery(), 1, "ด้านหน้า")).toEqual({ imageAlts: ["", "ด้านหน้า", "", ""] });
  });

  it("changes only that picture's description", () => {
    expect(setGalleryPictureAlt(gallery({ imageAlts: ["A", "B", "C", "D"] }), 2, "ใหม่")).toEqual({
      imageAlts: ["A", "B", "ใหม่", "D"],
    });
  });

  it("only the descriptions are returned: not the pictures, not the first-shown one", () => {
    expect(Object.keys(setGalleryPictureAlt(gallery({ selectedImageIndex: 2 }), 0, "x"))).toEqual(["imageAlts"]);
  });

  it("descriptions fewer than the pictures are padded; more than the pictures are cut", () => {
    expect(setGalleryPictureAlt(gallery({ imageAlts: ["A"] }), 3, "D")).toEqual({ imageAlts: ["A", "", "", "D"] });
    expect(setGalleryPictureAlt(gallery({ imageUrls: [a, b], imageAlts: ["A", "B", "C", "D"] }), 0, "x")).toEqual({
      imageAlts: ["x", "B"],
    });
  });

  it("keeps the text exactly as it was typed (the server trims): a space inside, or at the end, stays", () => {
    expect(setGalleryPictureAlt(gallery(), 0, " เครื่องชั่ง ").imageAlts![0]).toBe(" เครื่องชั่ง ");
  });

  it("an emptied field is an empty description — while another picture still has one", () => {
    expect(setGalleryPictureAlt(gallery({ imageAlts: ["A", "B", "C", "D"] }), 1, "").imageAlts).toEqual(["A", "", "C", "D"]);
    // Padding still works around the one that stays.
    expect(setGalleryPictureAlt(gallery({ imageAlts: ["A"] }), 2, "").imageAlts).toEqual(["A", "", "", ""]);
  });

  it("when EVERY description is empty after the change, the block has none: imageAlts is undefined (the key is dropped when saved, so the page is as it was)", () => {
    // The last description is emptied.
    const emptied = setGalleryPictureAlt(gallery({ imageAlts: ["", "ด้านหน้า", "", ""] }), 1, "");
    expect(Object.keys(emptied)).toEqual(["imageAlts"]);
    expect(emptied.imageAlts).toBeUndefined();
    // Nothing was ever there, and an empty text is "typed" (a change event with nothing in it).
    const none = setGalleryPictureAlt(gallery(), 0, "");
    expect(Object.keys(none)).toEqual(["imageAlts"]);
    expect(none.imageAlts).toBeUndefined();
    // Descriptions that were all empty already stay that way.
    expect(setGalleryPictureAlt(gallery({ imageAlts: ["", "", "", ""] }), 3, "").imageAlts).toBeUndefined();
    // And what JSON makes of the merged block: no imageAlts at all.
    const merged = { ...gallery({ imageAlts: ["", "ก", "", ""] }), ...setGalleryPictureAlt(gallery({ imageAlts: ["", "ก", "", ""] }), 1, "") };
    expect(JSON.parse(JSON.stringify(merged))).toEqual(gallery());
  });

  it("spaces are text: a description of spaces only is kept as typed (only the exactly-empty string clears)", () => {
    expect(setGalleryPictureAlt(gallery({ imageAlts: ["", "ก", "", ""] }), 1, " ").imageAlts).toEqual(["", " ", "", ""]);
    expect(setGalleryPictureAlt(gallery(), 0, "  ").imageAlts).toEqual(["  ", "", "", ""]);
  });

  it("does nothing for a place that is not there", () => {
    expect(setGalleryPictureAlt(gallery(), -1, "x")).toEqual({});
    expect(setGalleryPictureAlt(gallery(), 4, "x")).toEqual({});
    expect(setGalleryPictureAlt({ id: "g", type: "gallery" }, 0, "x")).toEqual({});
  });

  it("never changes the block it was given", () => {
    const block = frozen(gallery({ imageAlts: ["A", "B"] }));
    const copy = JSON.parse(JSON.stringify(block));
    expect(() => setGalleryPictureAlt(block, 1, "x")).not.toThrow();
    expect(block).toEqual(copy);
  });
});

describe("previewIndexAfterRemove — which picture the big box shows after a ✕", () => {
  it("a picture before it was removed: the same picture, one place up", () => {
    expect(previewIndexAfterRemove(2, 0, 3)).toBe(1);
    expect(previewIndexAfterRemove(3, 1, 3)).toBe(2);
  });

  it("a picture after it was removed: unchanged", () => {
    expect(previewIndexAfterRemove(1, 3, 3)).toBe(1);
    expect(previewIndexAfterRemove(0, 1, 3)).toBe(0);
  });

  it("the previewed picture itself: the one that took its place, or the last one when it was the last", () => {
    expect(previewIndexAfterRemove(1, 1, 3)).toBe(1);
    expect(previewIndexAfterRemove(3, 3, 3)).toBe(2);
  });

  it("never past the end, never below 0, 0 when nothing is left", () => {
    expect(previewIndexAfterRemove(5, 0, 2)).toBe(1);
    expect(previewIndexAfterRemove(0, 0, 0)).toBe(0);
    expect(previewIndexAfterRemove(0, 2, 3)).toBe(0);
  });
});
