import type { ContentBlock } from "../../lib/types";

/**
 * The gallery's order operations (editor step 3.4), pure: each takes the block as it is and
 * returns what to hand to `onUpdateBlock` — never a change to the block itself.
 *
 * Three fields are kept in step, whatever is done:
 *  - `imageUrls` — the pictures, in order;
 *  - `selectedImageIndex` — the picture a visitor sees first. It FOLLOWS ITS PICTURE when pictures
 *    move, and when a picture BEFORE it is removed (the old ✕ kept the number, so the "first"
 *    silently became another picture). Read like the gallery reads it: a stored number past the
 *    end means the last picture, none means the first;
 *  - `imageAlts` — the descriptions, parallel to `imageUrls`. Only when the block has any: a block
 *    with none gets none (the key is not in the result). They are padded with "" to the length of
 *    `imageUrls` first (and cut to it), so index i is always picture i.
 *
 * A place that is not there gives `{}` (nothing to change).
 */

const urlsOf = (block: ContentBlock): string[] => block.imageUrls ?? [];

/** The index of the picture a visitor sees first, inside the pictures. */
function firstShownIndex(block: ContentBlock): number {
  const last = Math.max(urlsOf(block).length - 1, 0);
  return Math.min(Math.max(block.selectedImageIndex || 0, 0), last);
}

/** The descriptions lined up with the pictures (a copy), or null when the block has none. */
function alignedAlts(block: ContentBlock): string[] | null {
  if (!Array.isArray(block.imageAlts)) return null;
  const alts = block.imageAlts;
  return urlsOf(block).map((_, i) => (typeof alts[i] === "string" ? alts[i] : ""));
}

const inside = (block: ContentBlock, index: number) =>
  Number.isInteger(index) && index >= 0 && index < urlsOf(block).length;

/** A picture moved from `from` to `to`, the others keeping their order. */
function moved<T>(list: T[], from: number, to: number): T[] {
  const copy = [...list];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}

/** ◀ / ▶: the picture at `index` swaps places with its neighbour. */
export function moveGalleryPicture(
  block: ContentBlock,
  index: number,
  direction: "left" | "right"
): Partial<ContentBlock> {
  const target = direction === "left" ? index - 1 : index + 1;
  if (!inside(block, index) || !inside(block, target)) return {};

  const swap = <T>(list: T[]): T[] => {
    const copy = [...list];
    [copy[index], copy[target]] = [copy[target], copy[index]];
    return copy;
  };
  const first = firstShownIndex(block);
  // The first-shown picture goes with its picture: it moved, or the picture that moved went past it.
  const selectedImageIndex = first === index ? target : first === target ? index : first;

  const edit: Partial<ContentBlock> = { imageUrls: swap(urlsOf(block)), selectedImageIndex };
  const alts = alignedAlts(block);
  if (alts) edit.imageAlts = swap(alts);
  return edit;
}

/** "ตั้งเป็นรูปแรก": the picture goes to the front and is the one a visitor sees first. */
export function makeGalleryPictureFirst(block: ContentBlock, index: number): Partial<ContentBlock> {
  if (!inside(block, index)) return {};
  const edit: Partial<ContentBlock> = { imageUrls: moved(urlsOf(block), index, 0), selectedImageIndex: 0 };
  const alts = alignedAlts(block);
  if (alts) edit.imageAlts = moved(alts, index, 0);
  return edit;
}

/**
 * ✕: the picture is taken off the list. Only the screen changes: the file is offered for deletion
 * from Cloudinary after "บันทึก", when the page no longer shows it.
 */
export function removeGalleryPicture(block: ContentBlock, index: number): Partial<ContentBlock> {
  if (!inside(block, index)) return {};
  const imageUrls = urlsOf(block).filter((_, i) => i !== index);
  const first = firstShownIndex(block);
  // A picture before the first-shown one goes: it is one place nearer the front. The first-shown
  // picture itself goes: the front one is first again. After it: nothing changes.
  const selectedImageIndex = Math.min(
    index < first ? first - 1 : index === first ? 0 : first,
    Math.max(imageUrls.length - 1, 0)
  );

  const edit: Partial<ContentBlock> = { imageUrls, selectedImageIndex };
  const alts = alignedAlts(block);
  if (alts) edit.imageAlts = alts.filter((_, i) => i !== index);
  return edit;
}

/**
 * The field under the big picture: picture `index` is described by `text` (kept as typed — the server trims).
 * When that leaves EVERY description empty, the block has none: `{ imageAlts: undefined }`. JSON drops a key
 * whose value is undefined, so a description typed and then deleted again leaves the page as it was saved
 * (the unsaved-changes bar compares JSON) — the same as a gallery that never had any.
 */
export function setGalleryPictureAlt(block: ContentBlock, index: number, text: string): Partial<ContentBlock> {
  if (!inside(block, index)) return {};
  const imageAlts = alignedAlts(block) ?? urlsOf(block).map(() => "");
  imageAlts[index] = text;
  if (imageAlts.every((alt) => alt === "")) return { imageAlts: undefined };
  return { imageAlts };
}

/**
 * Which picture the big box (the edit-mode PREVIEW, a number the component keeps for itself) shows
 * after the picture at `removed` was taken off, leaving `remaining` pictures: the same picture when
 * one before it went (one place nearer the front), the one that took its place when it was the
 * previewed one itself, never past the end.
 */
export function previewIndexAfterRemove(preview: number, removed: number, remaining: number): number {
  const shifted = removed < preview ? preview - 1 : preview;
  return Math.min(Math.max(shifted, 0), Math.max(remaining - 1, 0));
}
