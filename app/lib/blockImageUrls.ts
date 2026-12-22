// Which pictures a list of content blocks uses, and which of them a save took away.
//
// Pure, and free of the Cloudinary SDK, so the showcase editor (a client
// component) can use it: lib/cloudinaryHelper.ts imports the SDK and must stay
// on the server. The server's collectContentImageUrls is this same rule applied
// to a content row — one copy of "where a block keeps its pictures", not two.

import type { ContentBlock } from "./types";

/** Whether `url` is a picture on Cloudinary — the only ones the site can delete. */
export function isCloudinaryUrl(url: unknown): url is string {
  return typeof url === "string" && url.includes("cloudinary.com");
}

/** Every picture a block shows, in the order it shows them: `imageUrl` (image /
 *  text-image blocks) first, then `imageUrls` (a gallery). Keyed off the fields,
 *  not the block's type — a block can carry either, or both. */
function blockUrls(block: ContentBlock): string[] {
  const urls: string[] = [];
  if (typeof block.imageUrl === "string" && block.imageUrl) urls.push(block.imageUrl);
  if (Array.isArray(block.imageUrls)) {
    for (const url of block.imageUrls) if (typeof url === "string" && url) urls.push(url);
  }
  return urls;
}

/** Every picture the blocks use, each once, in page order. */
export function collectBlockImageUrls(blocks: ContentBlock[]): string[] {
  const urls = new Set<string>();
  for (const block of blocks) for (const url of blockUrls(block)) urls.add(url);
  return [...urls];
}

/** Why a picture is being offered for deletion — shown in the dialog as "เหตุผล". */
export const REMOVED_REASON = {
  imageBlock: "ลบบล็อกรูปภาพ",
  textImageBlock: "ลบบล็อกข้อความ + รูป",
  galleryBlock: "ลบบล็อกแกลเลอรี",
  otherBlock: "ลบบล็อก",
  replaced: "เปลี่ยนรูปในบล็อก",
  galleryThumb: "ลบรูปจากแกลเลอรี",
} as const;

export interface RemovedPicture {
  url: string;
  reason: string;
}

function blockRemovedReason(block: ContentBlock): string {
  switch (block.type) {
    case "image":
      return REMOVED_REASON.imageBlock;
    case "text-image":
      return REMOVED_REASON.textImageBlock;
    case "gallery":
      return REMOVED_REASON.galleryBlock;
    default:
      return REMOVED_REASON.otherBlock;
  }
}

/**
 * The Cloudinary pictures the page `before` a save had and the page `after` it
 * no longer has — what the editor offers to delete once the save has landed.
 *
 * - A picture still used anywhere in `after` is not offered, whichever block
 *   showed it before (a picture moved from one block to another stays).
 * - A picture that is not on Cloudinary is not offered: there is nothing to delete.
 * - Each picture once, in the order the old page showed them.
 * - Blocks are told apart by `id`: a block that is still there lost a picture by
 *   having it replaced or (in a gallery) taken off; a block that is gone lost
 *   all of its pictures.
 */
export function removedPictures(before: ContentBlock[], after: ContentBlock[]): RemovedPicture[] {
  const stillUsed = new Set(collectBlockImageUrls(after));
  const afterById = new Map(after.map((block) => [block.id, block]));
  const seen = new Set<string>();
  const removed: RemovedPicture[] = [];
  for (const block of before) {
    const now = afterById.get(block.id);
    for (const url of blockUrls(block)) {
      if (!isCloudinaryUrl(url) || stillUsed.has(url) || seen.has(url)) continue;
      seen.add(url);
      const reason = !now
        ? blockRemovedReason(block)
        : block.imageUrl === url
          ? REMOVED_REASON.replaced
          : REMOVED_REASON.galleryThumb;
      removed.push({ url, reason });
    }
  }
  return removed;
}
