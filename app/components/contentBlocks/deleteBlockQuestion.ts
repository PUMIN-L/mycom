// When ✕ on a block asks, and what it asks — shared by both content editors.
//
// A block with nothing in it (just added, still empty) goes at once: a question about
// deleting nothing is only a click in the way. A block with something in it asks first,
// in words that say WHAT is about to go.

import { htmlToText } from "../../lib/stripHtml";
import type { ContentBlock } from "../../lib/types";
import { specRowsWithContent } from "./specTable";

/** The text of a text block, as a reader sees it: tags and non-breaking spaces gone. An
 *  emptied Quill editor holds "<p><br></p>", which is no text. */
export const hasText = (html: string | undefined): boolean => htmlToText(html ?? "") !== "";

export const hasValue = (value: string | undefined): boolean => (value ?? "").trim() !== "";

/** Is there anything in this block the admin would miss: some text, a picture, a gallery
 *  picture, a YouTube link, a spec table row with something in it? */
export function blockHasContent(block: ContentBlock): boolean {
  switch (block.type) {
    case "text":
      return hasText(block.content);
    case "image":
      return hasValue(block.imageUrl);
    case "text-image":
      return hasText(block.content) || hasValue(block.imageUrl);
    case "gallery":
      return (block.imageUrls?.length ?? 0) > 0;
    case "youtube":
      return hasValue(block.youtubeUrl);
    case "spec-table":
      return specRowsWithContent(block.specRows) > 0;
  }
}

/** What is added to the question on a page that saves later: the delete is only on the
 *  screen until the admin presses บันทึก. */
const SAVED_LATER = " การลบจะมีผลเมื่อกดบันทึก";

/**
 * The question asked before a block with something in it is deleted.
 * `savedLater`: the delete only takes effect when the page is saved (/showcase/[id]);
 * /create-content has nothing saved yet, so the delete is final the moment it is made.
 */
export function deleteBlockQuestion(block: ContentBlock, { savedLater }: { savedLater: boolean }): string {
  return `${question(block)}${savedLater ? SAVED_LATER : ""}`;
}

function question(block: ContentBlock): string {
  switch (block.type) {
    case "text":
      return "ต้องการลบบล็อกข้อความนี้ใช่ไหม?";
    case "image":
      return "ต้องการลบรูปภาพนี้ใช่ไหม?";
    case "text-image":
      return "ต้องการลบบล็อกข้อความและรูปภาพนี้ใช่ไหม?";
    case "gallery":
      return `ต้องการลบแกลเลอรีนี้ (${block.imageUrls?.length ?? 0} รูป) ใช่ไหม?`;
    case "youtube":
      return "ต้องการลบวิดีโอ YouTube นี้ใช่ไหม?";
    case "spec-table":
      return `ต้องการลบตารางสเปกนี้ (${specRowsWithContent(block.specRows)} แถว) ใช่ไหม?`;
  }
}
