"use client";
import { useEffect, useRef } from "react";
import Spinner from "./Spinner";
import { BACK_TO_EDIT_LABEL, EDIT_ICON, PREVIEW_ICON, PREVIEW_LABEL } from "./contentBlocks/previewLabels";

/** Set on <html> (to how many bars are mounted) while a save bar is on the page. */
export const EDITOR_SAVE_BAR_ATTRIBUTE = "data-editor-save-bar";
/** On <html> too: the bar's measured height, in px. */
export const EDITOR_SAVE_BAR_HEIGHT_VARIABLE = "--editor-save-bar-height";

/**
 * The bar fixed to the bottom of the screen on the two content editors —
 * /showcase/[id] in edit mode and /create-content. The buttons that save used to
 * sit only at the top of the page, or only under the last block, so a long page
 * meant scrolling to find them; here they are always in reach, next to what
 * state the page is in.
 *
 * Left: the state — uploading wins (the save is off until the picture is in),
 * then "unsaved edits" with an amber dot, then "no edits". Right: an optional
 * secondary button and the primary (orange) one. The primary is off while the
 * page saves or a picture uploads; the secondary is off while it saves.
 *
 * Given `onPreview` there is a button LEFT of the secondary: "ดูตัวอย่าง" (the page as a visitor will see
 * it), or "กลับไปแก้ไข" while `previewing`. It is off while the page saves and stays on while a picture
 * uploads. Below sm: it shows only its icon (the words are its aria-label), so a phone's bar is not crowded.
 *
 * A narrow phone: the buttons never shrink, so with three of them the state's words had 47 px at 320 px and 87 px at
 * 360 px (the unsaved state broke into 5 lines and the bar was twice as tall). The row therefore wraps: the state has
 * a 6rem flex-basis (`basis-24`) and grows to fill the row (`grow`), so when less than 6rem is left it takes a line
 * of its own ABOVE the buttons, which stay at the right (`ml-auto`); otherwise it is one row, as it always was.
 *
 * Layers: z-40 puts it under every dialog (ErrorModal z-50, ConfirmDialog z-100,
 * the leave and picture-deletion dialogs z-9999) and under SearchableDropdown's
 * open panel (z-9999). The page's corner Toast sits at the TOP while this is shown
 * (Toast `placement="top"`): at the bottom it would cover the buttons.
 *
 * Room: this bar is fixed, so it takes no space of its own, and the page component
 * cannot make room for it — the layout's "back to top" button and the site footer
 * come AFTER the page, and the admin bell is fixed in the bottom-left corner. So while
 * a bar is mounted it marks <html> (EDITOR_SAVE_BAR_ATTRIBUTE, the count of bars, so two
 * bars or a remount do not clear it early) and publishes its own measured height
 * (EDITOR_SAVE_BAR_HEIGHT_VARIABLE, kept up to date when the bar wraps on a narrow
 * screen). The rules in globals.css keyed on them pad <body> by that height and lift
 * the bell (`.global-admin-bell`) above the bar. A page therefore adds no bottom
 * padding of its own for the bar.
 */
export default function EditorSaveBar({
  dirty,
  uploading = false,
  saving = false,
  onSave,
  saveLabel,
  uploadingSaveLabel,
  onCancel,
  cancelLabel = "ยกเลิก",
  containerClassName = "max-w-4xl px-4",
  onPreview,
  previewing = false,
}: {
  /** Anything differs from what is saved. */
  dirty: boolean;
  /** A picture is uploading. */
  uploading?: boolean;
  /** The page is being saved. */
  saving?: boolean;
  onSave: () => void;
  /** The primary button's words ("บันทึก", "เผยแพร่เนื้อหา"). */
  saveLabel: string;
  /** Its words while a picture uploads, when they should differ from `saveLabel`. */
  uploadingSaveLabel?: string;
  /** Given: a secondary button. Left out: the bar has the primary alone. */
  onCancel?: () => void;
  cancelLabel?: string;
  /** The width and padding the page gives its own content, so the bar lines up with it. */
  containerClassName?: string;
  /** Given: a button that shows the page as a visitor will see it (the page does the showing). Left out: no such button. */
  onPreview?: () => void;
  /** The page is showing that preview: the button says "กลับไปแก้ไข" and is pressed. */
  previewing?: boolean;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = document.documentElement;
    const bar = barRef.current;
    root.setAttribute(EDITOR_SAVE_BAR_ATTRIBUTE, String((Number(root.getAttribute(EDITOR_SAVE_BAR_ATTRIBUTE)) || 0) + 1));
    // No layout yet (a test, a hidden tab) → nothing published, and the CSS falls back
    // to its own default.
    const publishHeight = () => {
      const height = bar?.offsetHeight ?? 0;
      if (height > 0) root.style.setProperty(EDITOR_SAVE_BAR_HEIGHT_VARIABLE, `${height}px`);
    };
    publishHeight();
    const observer = bar && typeof ResizeObserver !== "undefined" ? new ResizeObserver(publishHeight) : null;
    if (bar) observer?.observe(bar);
    return () => {
      observer?.disconnect();
      const left = (Number(root.getAttribute(EDITOR_SAVE_BAR_ATTRIBUTE)) || 1) - 1;
      if (left > 0) {
        root.setAttribute(EDITOR_SAVE_BAR_ATTRIBUTE, String(left));
      } else {
        root.removeAttribute(EDITOR_SAVE_BAR_ATTRIBUTE);
        root.style.removeProperty(EDITOR_SAVE_BAR_HEIGHT_VARIABLE);
      }
    };
  }, []);

  const state = uploading ? "กำลังอัปโหลดรูป…" : dirty ? "มีการแก้ไขที่ยังไม่ได้บันทึก" : "ยังไม่มีการแก้ไข";
  const primary = saving ? "กำลังบันทึก..." : uploading && uploadingSaveLabel ? uploadingSaveLabel : saveLabel;

  return (
    <div ref={barRef} className="fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 bg-white shadow-[0_-4px_16px_rgba(0,0,0,0.08)]">
      <div className={`mx-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] ${containerClassName}`}>
        {/* A live region from the first render, so a change of state is read out. */}
        <p role="status" aria-live="polite" className="flex min-w-0 grow basis-24 items-center gap-2 text-sm font-medium text-gray-700">
          {uploading ? (
            <Spinner className="h-4 w-4 shrink-0 text-orange-500" />
          ) : dirty ? (
            <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full bg-amber-500" />
          ) : null}
          <span>{state}</span>
        </p>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {onPreview && (
            <button
              type="button"
              onClick={onPreview}
              disabled={saving}
              aria-pressed={previewing}
              aria-label={previewing ? BACK_TO_EDIT_LABEL : PREVIEW_LABEL}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 sm:px-4 ${
                previewing
                  ? "border-orange-400 bg-orange-50 text-orange-700 hover:bg-orange-100"
                  : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
              }`}
            >
              <span aria-hidden="true">{previewing ? EDIT_ICON : PREVIEW_ICON}</span>
              <span className="hidden sm:inline">{previewing ? BACK_TO_EDIT_LABEL : PREVIEW_LABEL}</span>
            </button>
          )}
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              disabled={saving}
              className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {cancelLabel}
            </button>
          )}
          <button
            type="button"
            onClick={onSave}
            disabled={saving || uploading}
            className="flex items-center gap-2 rounded-lg bg-orange-500 px-5 py-2 text-sm font-bold text-white transition hover:bg-orange-600 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving && <Spinner className="h-4 w-4" />}
            {primary}
          </button>
        </div>
      </div>
    </div>
  );
}
