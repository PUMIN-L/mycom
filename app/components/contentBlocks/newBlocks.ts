// The starting values of a block added to a content page — ONE set, used by both
// editors (/showcase/[id] in edit mode and /create-content). Each had its own copy,
// and the copies drifted: one started a text block empty, the other with the English
// words "Edit this text" (and a black text colour against the page's gray-900).
// Nothing starts with a text the admin has to delete first: the editor's own Thai
// placeholder ("พิมพ์ข้อความของคุณที่นี่...") shows in an empty one.
//
// Pure: each call makes a new block with a new id (never a shared object, so two
// galleries cannot end up holding one list of pictures).

import type { ContentBlock } from "../../lib/types";
import { emptySpecRow } from "./specTable";

/** The text style every new text block starts in: what the page shows its text with. */
const TEXT_STYLE = {
  fontSize: "16",
  fontWeight: "400",
  textAlign: "left",
  textColor: "#111827",
} as const;

export function newTextBlock(): ContentBlock {
  return { id: crypto.randomUUID(), type: "text", content: "", ...TEXT_STYLE };
}

export function newTextImageBlock(): ContentBlock {
  return {
    id: crypto.randomUUID(),
    type: "text-image",
    content: "",
    imageUrl: "",
    imagePosition: "right",
    ...TEXT_STYLE,
  };
}

export function newGalleryBlock(): ContentBlock {
  return { id: crypto.randomUUID(), type: "gallery", imageUrls: [], selectedImageIndex: 0 };
}

export function newYoutubeBlock(): ContentBlock {
  return { id: crypto.randomUUID(), type: "youtube", youtubeUrl: "" };
}

/** A spec table (ตารางสเปก) with three empty rows to start in — each its own object, never shared. */
export function newSpecTableBlock(): ContentBlock {
  return { id: crypto.randomUUID(), type: "spec-table", specRows: [emptySpecRow(), emptySpecRow(), emptySpecRow()] };
}

/** A picture block for a picture that has just been uploaded (`imageUrl` is its address). */
export function newImageBlock(imageUrl: string): ContentBlock {
  return { id: crypto.randomUUID(), type: "image", imageUrl };
}

/**
 * The template for a product's page (editor step 4.2), five NEW blocks in this order: the heading
 * "จุดเด่นของสินค้า" (and an empty paragraph under it), the product's pictures (an empty gallery),
 * the heading "ข้อมูลทางเทคนิค", the spec table and the video. Every call makes five new blocks with new ids and
 * shares nothing with an earlier call.
 *
 * The headings are `<h2>`, what the content editors' heading picker writes (the page has its own h1, its title).
 * Quill drops the empty paragraph after the first heading when it opens the block, and reports that once as its
 * own doing (source "api"), then rests — RichTextEditorTemplateRealQuill.test.tsx pins it.
 * A block with nothing in it is not drawn on the visitor's page (blockShownToVisitor.ts), so whatever the admin
 * leaves empty simply is not there.
 */
export function productPageTemplate(): ContentBlock[] {
  return [
    { ...newTextBlock(), content: "<h2>จุดเด่นของสินค้า</h2><p><br></p>" },
    newGalleryBlock(),
    { ...newTextBlock(), content: "<h2>ข้อมูลทางเทคนิค</h2>" },
    newSpecTableBlock(),
    newYoutubeBlock(),
  ];
}

/**
 * The page's blocks with `block` put right BEFORE the block whose id is `beforeId`. At the end when
 * there is no `beforeId`, and also when no block has it (it was deleted while a picture uploaded).
 * A NEW array — the one it was given is never changed (a state updater must not mutate its `prev`).
 */
export function insertBlockBefore(blocks: readonly ContentBlock[], block: ContentBlock, beforeId?: string): ContentBlock[] {
  const index = beforeId === undefined ? -1 : blocks.findIndex((b) => b.id === beforeId);
  if (index === -1) return [...blocks, block];
  return [...blocks.slice(0, index), block, ...blocks.slice(index)];
}
