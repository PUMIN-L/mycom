"use client";
import type { ChangeStrip } from "../lib/noteChange";

/**
 * The line under the search box after "เปลี่ยนคำนี้…" has run, and after its
 * "เลิกทำ":
 *
 *   ✓ เปลี่ยนแล้ว 2 ราย   [ เลิกทำ ]  ✕
 *   ไม่มีอะไรเปลี่ยน 1 ราย
 *   คุณสมศรี — บันทึกของรายนี้ถูกแก้ไขไปแล้ว …
 *
 * It is the only place a refusal is explained, so every refused customer is
 * NAMED here with the server's reason: "2 of 3 changed" is not an answer to
 * "which one, and why". All of it is rendered as text.
 *
 * It lives until the admin closes it (✕) or makes another change, so "เลิกทำ"
 * stays available while they look at the list — the server will still refuse,
 * by name, any customer whose note was edited after the change.
 */
export default function NoteChangeStrip({
  strip,
  onUndo,
  onDismiss,
  isUndoing,
}: {
  strip: ChangeStrip;
  onUndo: () => void;
  onDismiss: () => void;
  isUndoing: boolean;
}) {
  const nothingDone = strip.count === 0;
  const verb = strip.kind === "changed" ? "เปลี่ยน" : "เลิกทำ";

  return (
    <div
      role="status"
      aria-label="ผลการเปลี่ยนคำในบันทึก"
      className={`mt-3 rounded-xl border px-4 py-3 text-sm ${
        nothingDone ? "border-amber-200 bg-amber-50" : "border-green-200 bg-green-50"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={`font-semibold ${nothingDone ? "text-amber-800" : "text-green-800"}`}>
          {nothingDone ? `ไม่ได้${verb}รายใดเลย` : `✓ ${verb}แล้ว ${strip.count} ราย`}
        </p>
        <div className="flex items-center gap-2">
          {strip.undo.length > 0 && (
            <button
              type="button"
              onClick={onUndo}
              disabled={isUndoing}
              className="rounded-lg border border-orange-300 bg-white px-3 py-1 text-sm font-semibold text-orange-700 transition hover:bg-orange-50 disabled:opacity-60"
            >
              {isUndoing ? "กำลังเลิกทำ…" : "เลิกทำ"}
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label="ปิด"
            className="rounded-lg px-2 py-1 text-gray-500 transition hover:bg-white hover:text-gray-800"
          >
            ✕
          </button>
        </div>
      </div>

      {strip.unchanged > 0 && (
        <p className="mt-1 text-gray-600">{`ไม่มีอะไรเปลี่ยน ${strip.unchanged} ราย`}</p>
      )}

      {strip.refused.length > 0 && (
        <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-amber-900">
          {strip.refused.map((line, index) => (
            <li key={`${line.customerId}-${index}`} className="break-words">
              <b>{line.name}</b> — {line.reason}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
