import { BACK_TO_EDIT_LABEL, EDIT_ICON, PREVIEW_ICON } from "./previewLabels";

/**
 * The orange box at the top of an editor's preview: it says what this is (the page as a customer
 * will see it, not done yet) and has the button that goes back to the editors. `note` is what is
 * not done — "ยังไม่ได้บันทึก" on the showcase page, "ยังไม่ได้เผยแพร่" on the create page.
 *
 * No role on it: the save bar's `role="status"` must stay the only one on the page.
 */
export default function EditorPreviewBanner({ note, onBack }: { note: string; onBack: () => void }) {
  return (
    <div
      data-testid="editor-preview-banner"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm font-medium text-orange-700"
    >
      <p>
        <span aria-hidden="true">{PREVIEW_ICON}</span> ตัวอย่าง — หน้าตาแบบที่ลูกค้าจะเห็น {note}
      </p>
      <button
        type="button"
        onClick={onBack}
        className="flex shrink-0 items-center gap-1.5 rounded-lg border border-orange-300 bg-white px-3 py-1.5 text-sm font-semibold text-orange-700 transition hover:bg-orange-100"
      >
        <span aria-hidden="true">{EDIT_ICON}</span>
        {BACK_TO_EDIT_LABEL}
      </button>
    </div>
  );
}
