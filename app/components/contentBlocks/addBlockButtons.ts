// The five ways to add a block to a content page — ONE list, read by both the small row
// of buttons (AddBlockBar, once the page has a block) and the large start panel
// (BlockStartPanel, while it has none), so the names cannot drift apart.

/** What a page hands to the bar and to the panel: one handler per button. Each adds
 *  nothing itself — the page does the adding. */
export interface AddBlockHandlers {
  onAddText: () => void;
  /** The picture button: the page opens its file picker, then adds an image block with the upload. */
  onAddImage: () => void;
  /** A picture is on its way to Cloudinary for a new image block: the picture button shows a spinner and is off. */
  addingImage: boolean;
  onAddTextImage: () => void;
  onAddGallery: () => void;
  onAddYoutube: () => void;
}

/** The handlers the five buttons call, by name. */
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
];

/** What a button says while a picture uploads (only the picture button). */
export const UPLOADING_LABEL = "กำลังอัปโหลด...";
