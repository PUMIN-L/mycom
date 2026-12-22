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

/** A picture block for a picture that has just been uploaded (`imageUrl` is its address). */
export function newImageBlock(imageUrl: string): ContentBlock {
  return { id: crypto.randomUUID(), type: "image", imageUrl };
}
