"use client";
import { NOTE_SNIPPET_CONTEXT, previewPieces } from "../lib/noteSearch";
import type { RowChange } from "../lib/noteChange";

/**
 * The "ข้อความรอบๆ คำที่เจอ" cell of ONE customer while "เปลี่ยนคำนี้…" is open:
 * the customer's own text with the old word struck through in red and the new
 * word in green, exactly where it will go.
 *
 * Nothing here decides what changes. `change` is the verdict
 * `previewNoteChange` (app/lib/noteChange.ts) already reached with the SAME
 * `planReplace` the server writes with; this file only draws it.
 *
 * EVERYTHING IS TEXT. A customer note is typed by hand over years and the new
 * word is typed right now — either may contain `<script>`, `<img onerror=…>` or
 * anything else that reads as markup. The pieces are React text children, which
 * React escapes; `dangerouslySetInnerHTML` appears nowhere in this file.
 */

/** Changed occurrences drawn per customer; the rest are counted, not listed —
 *  the same limit as the search snippets (ROW_SNIPPET_LIMIT). */
const SHOWN_PER_ROW = 2;

export default function NoteChangeRowCell({
  note,
  change,
  replacement,
}: {
  /** The note as the search read it. */
  note: string;
  change: RowChange;
  /** The new word, as typed. */
  replacement: string;
}) {
  const { plan } = change;

  if (change.status !== "change") {
    return (
      <div className="text-sm">
        <p className="text-gray-500">
          {change.status === "nothing" ? "ไม่มีจุดต้องเปลี่ยน" : change.reason}
        </p>
        <SkipNote skipped={plan.skipped} replacement={replacement} />
      </div>
    );
  }

  const pieces = previewPieces(note, plan, NOTE_SNIPPET_CONTEXT, SHOWN_PER_ROW);
  const more = plan.changed - pieces.length;

  return (
    <div>
      {pieces.map((piece, index) => (
        <p
          key={`${piece.before.length}-${piece.old.length}-${index}`}
          className="mb-1 last:mb-0 whitespace-pre-wrap break-words leading-relaxed"
        >
          {piece.prefixTruncated && <span className="text-gray-400">…</span>}
          {piece.before}
          <del className="bg-red-50 text-red-600 line-through decoration-red-400 rounded px-0.5">
            {piece.old}
          </del>
          <ins className="bg-green-50 text-green-700 font-bold no-underline rounded px-0.5">
            {replacement}
          </ins>
          {piece.after}
          {piece.suffixTruncated && <span className="text-gray-400">…</span>}
        </p>
      ))}
      {more > 0 && <p className="mt-1 text-xs text-gray-400">…และอีก {more} จุดในบันทึกของรายนี้</p>}
      <SkipNote skipped={plan.skipped} replacement={replacement} />
    </div>
  );
}

/** "(ข้าม 1 จุดที่เป็น “เวอร์เนีย” อยู่แล้ว)" — Thai has no spaces, so the term
 *  turns up INSIDE the new word; those occurrences are left alone, and the row
 *  says how many. */
function SkipNote({ skipped, replacement }: { skipped: number; replacement: string }) {
  if (skipped <= 0) return null;
  return (
    <p className="mt-1 text-xs text-gray-500 break-words">
      (ข้าม {skipped} จุดที่เป็น “{replacement}” อยู่แล้ว)
    </p>
  );
}
