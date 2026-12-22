"use client";

export interface AddBlockBarProps {
  onAddText: () => void;
  /** The picture button: the page opens its file picker, then adds an image block with the upload. */
  onAddImage: () => void;
  /** A picture is on its way to Cloudinary for a new image block: the button shows a spinner and is off. */
  addingImage: boolean;
  onAddTextImage: () => void;
  onAddGallery: () => void;
  onAddYoutube: () => void;
}

/** The row of buttons that add a block to the end of a content page (edit mode). It adds
 *  nothing itself — each button calls its handler and the page does the adding. */
export default function AddBlockBar({
  onAddText,
  onAddImage,
  addingImage,
  onAddTextImage,
  onAddGallery,
  onAddYoutube,
}: AddBlockBarProps) {
  return (
    <div className="flex flex-wrap gap-3">
      <button
        onClick={() => onAddText()}
        className="flex items-center gap-2 px-4 py-2 rounded-lg border-2 border-dashed border-gray-300 text-gray-600 hover:border-orange-400 hover:text-orange-600 hover:bg-orange-50 transition text-sm font-semibold"
      >
        📝 เพิ่มบล็อกข้อความ
      </button>
      <button
        onClick={() => onAddImage()}
        disabled={addingImage}
        className="flex items-center gap-2 px-4 py-2 rounded-lg border-2 border-dashed border-gray-300 text-gray-600 hover:border-orange-400 hover:text-orange-600 hover:bg-orange-50 transition text-sm font-semibold disabled:opacity-60"
      >
        {addingImage ? (
          <>
            <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            กำลังอัปโหลด...
          </>
        ) : (
          <>🖼️ เพิ่มรูปภาพ</>
        )}
      </button>
      <button
        onClick={() => onAddTextImage()}
        className="flex items-center gap-2 px-4 py-2 rounded-lg border-2 border-dashed border-gray-300 text-gray-600 hover:border-orange-400 hover:text-orange-600 hover:bg-orange-50 transition text-sm font-semibold"
      >
        📝🖼️ เพิ่มข้อความและรูปภาพ
      </button>
      <button
        onClick={() => onAddGallery()}
        className="flex items-center gap-2 px-4 py-2 rounded-lg border-2 border-dashed border-gray-300 text-gray-600 hover:border-orange-400 hover:text-orange-600 hover:bg-orange-50 transition text-sm font-semibold"
      >
        🖼️🖼️ เพิ่มแกลลอรี่ (Gallery)
      </button>
      <button
        onClick={() => onAddYoutube()}
        className="flex items-center gap-2 px-4 py-2 rounded-lg border-2 border-dashed border-gray-300 text-gray-600 hover:border-orange-400 hover:text-orange-600 hover:bg-orange-50 transition text-sm font-semibold"
      >
        ▶️ เพิ่มลิงก์ YouTube
      </button>
    </div>
  );
}
