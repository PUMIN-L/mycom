// What a visitor sees of a block — ONE rule, pure (no React), used by ContentBlockList in VIEW mode
// (a visitor, the admin's view mode and the editors' preview; editor step 4.2).
//
// A block with nothing a visitor would see is not drawn at all — no wrapper, no id, no gap below — so a page
// the admin has not filled in (the product-page template with its empty gallery, video and table) never shows
// a dashed "ยังไม่มีรูปภาพ" box or an empty frame. EDIT mode draws every block: the empty boxes there are the
// admin's "+ เพิ่มรูปภาพ" targets.
//
// The questions are the ones `blockHasContent` (deleteBlockQuestion.ts) asks to decide whether ✕ must ask
// first — a picture, a gallery picture, a link, a spec-table row a visitor would see, some text — so the two
// cannot disagree about what is "in" a block. The one difference is a TEXT block: it is always drawn, as it
// always was, empty or not.

import type { ContentBlock } from "../../lib/types";
import { hasText, hasValue } from "./deleteBlockQuestion";
import { specRowsWithContent } from "./specTable";

/** The block has text a reader would see: tags, `&nbsp;` and spaces are nothing (an emptied editor holds `<p><br></p>`). */
export const hasBlockText = (block: ContentBlock): boolean => hasText(block.content);

/** The block has a picture: an address with something in it. */
export const hasBlockPicture = (block: ContentBlock): boolean => hasValue(block.imageUrl);

/**
 * Is there anything in this block a visitor would see?
 *  - text: always (an empty one is drawn as it ever was);
 *  - picture: a picture;  text + picture: some text or a picture;  gallery: at least one picture;
 *  - spec table: a row with something in it;
 *  - YouTube — and any kind of block this code does not know, which the list draws as a YouTube block: a link.
 */
export function blockShownToVisitor(block: ContentBlock): boolean {
  switch (block.type) {
    case "text":
      return true;
    case "image":
      return hasBlockPicture(block);
    case "text-image":
      return hasBlockText(block) || hasBlockPicture(block);
    case "gallery":
      return (block.imageUrls?.length ?? 0) > 0;
    case "spec-table":
      return specRowsWithContent(block.specRows) > 0;
  }
  return hasValue(block.youtubeUrl);
}
