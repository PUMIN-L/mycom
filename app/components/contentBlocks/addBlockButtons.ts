// The six ways to add a block to a content page — ONE list, read by both the small row
// of buttons (AddBlockBar, once the page has a block) and the large start panel
// (BlockStartPanel, while it has none), so the names cannot drift apart.

import type { ContentBlock } from "../../lib/types";

/** What a page hands to the bar, to the panel and to every "+ เพิ่มตรงนี้" row: one handler per
 *  button. Each adds nothing itself — the page does the adding.
 *
 *  Each handler takes the id of the block the new one goes right BEFORE; none = at the end (the bar
 *  under the blocks and the start panel pass none). Call it with the id or with nothing, never as an
 *  `onClick` — it would be given the click event. */
export interface AddBlockHandlers {
  onAddText: (beforeId?: string) => void;
  /** The picture button: the page opens its file picker, then adds an image block with the upload. */
  onAddImage: (beforeId?: string) => void;
  /** A picture is on its way to Cloudinary for a new image block: the picture button shows a spinner and is off. */
  addingImage: boolean;
  onAddTextImage: (beforeId?: string) => void;
  onAddGallery: (beforeId?: string) => void;
  onAddYoutube: (beforeId?: string) => void;
  /** The spec table (ตารางสเปก): the page adds a "spec-table" block with its three starting rows. */
  onAddSpecTable: (beforeId?: string) => void;
}

/** The handlers the six buttons call, by name. */
export type AddBlockHandlerName = Exclude<keyof AddBlockHandlers, "addingImage">;

export interface AddBlockButton {
  /** The handler this button calls. */
  handler: AddBlockHandlerName;
  icon: string;
  /** The button's name; the bar shows "icon name". */
  name: string;
  /** One line on what the block is for — shown by the start panel only. */
  hint: string;
  /** This is the picture button: it is the one that spins and turns off while a picture uploads. */
  uploads?: true;
}

export const ADD_BLOCK_BUTTONS: readonly AddBlockButton[] = [
  { handler: "onAddText", icon: "📝", name: "เพิ่มบล็อกข้อความ", hint: "ย่อหน้า หัวข้อ รายการ และลิงก์" },
  { handler: "onAddImage", icon: "🖼️", name: "เพิ่มรูปภาพ", hint: "รูปเดียว เต็มความกว้างหรือย่อได้", uploads: true },
  { handler: "onAddTextImage", icon: "📝🖼️", name: "เพิ่มข้อความและรูปภาพ", hint: "ข้อความคู่กับรูป ไว้ซ้ายหรือขวา" },
  { handler: "onAddGallery", icon: "🖼️🖼️", name: "เพิ่มแกลลอรี่ (Gallery)", hint: "หลายรูปในกรอบเดียว สูงสุด 10 รูป" },
  { handler: "onAddYoutube", icon: "▶️", name: "เพิ่มลิงก์ YouTube", hint: "วิดีโอจากลิงก์ YouTube" },
  { handler: "onAddSpecTable", icon: "📋", name: "เพิ่มตารางสเปก", hint: "หัวข้อกับค่า 2 ช่อง วางจาก Excel ได้" },
];

/** What a button says while a picture uploads (only the picture button). */
export const UPLOADING_LABEL = "กำลังอัปโหลด...";

/** The label in the header of every block's frame (edit mode): what kind of block it is. The icons are the
 *  add buttons' own; the gallery is spelt as the rest of the editor spells it. */
export const BLOCK_TYPE_LABELS: Record<ContentBlock["type"], { icon: string; name: string }> = {
  text: { icon: "📝", name: "ข้อความ" },
  image: { icon: "🖼️", name: "รูปภาพ" },
  "text-image": { icon: "📝🖼️", name: "ข้อความและรูปภาพ" },
  gallery: { icon: "🖼️🖼️", name: "แกลลอรี่" },
  youtube: { icon: "▶️", name: "วิดีโอ YouTube" },
  "spec-table": { icon: "📋", name: "ตารางสเปก" },
};
