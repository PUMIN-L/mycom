"use client";
import { useEffect, useId, useRef } from "react";
import { useModalEscape } from "./useModalEscape";
import { FOCUS_RING } from "../quotation/formStyles";

/** What the dialog reads of a problem: its own text, and a key that is unique in the list (any `QuoteProblem` fits). */
interface RequiredItem {
  key: string;
  text: string;
}

/**
 * "กรอกข้อมูลให้ครบก่อน" — the pop-up a save, a print or a PDF of a document meets while something it cannot go without is missing (the owner,
 * 2026-12-17: the purchase order's two blockers, then the service job sheet's four). There is NO "go on anyway": ปิด only closes it, ไปกรอก closes it
 * and takes the admin to the first missing thing (the page does that, with the problem it is handed). Modelled on the quotation's `PartyRequiredDialog`:
 * in the look of the shared ConfirmDialog with the orange of the form instead of its red (this is not a deletion), and a real alert dialog — modal,
 * labelled, described, Esc closes it, and the focus starts on ไปกรอก. Never printed.
 *
 * `intro` is the sentence over the list ("ก่อนบันทึก พิมพ์ หรือดาวน์โหลดใบสั่งซื้อ ต้องมี") — the one thing that differs from document to document.
 * `problems` are the blockers, in reading order; each is listed by its own text.
 */
export default function RequiredDialog<P extends RequiredItem>({
  intro,
  problems,
  onClose,
  onGo,
}: {
  intro: string;
  problems: P[];
  onClose: () => void;
  /** ไปกรอก: the FIRST of `problems`. */
  onGo: (first: P) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const goRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const introId = useId();
  const listId = useId();
  useModalEscape(ref, onClose);

  // The focus goes to ไปกรอก, and comes back to where it was when this closes (a ไปกรอก then moves it on to the box, which happens after this).
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    goRef.current?.focus();
    return () => before?.focus?.();
  }, []);

  return (
    <div className="no-print fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div
        ref={ref}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={`${introId} ${listId}`}
        className="bg-white rounded-2xl shadow-2xl p-8 max-w-sm w-full mx-4 animate-fadeIn"
      >
        <div className="flex items-center gap-3 mb-4">
          <span aria-hidden="true" className="text-3xl">⚠️</span>
          <h3 id={titleId} className="text-xl font-bold text-gray-900">กรอกข้อมูลให้ครบก่อน</h3>
        </div>
        <p id={introId} className="text-gray-600 mb-2">{intro}</p>
        <ul id={listId} className="mb-6 list-disc space-y-1 pl-6 font-semibold text-gray-900">
          {problems.map((p) => (
            <li key={p.key}>{p.text}</li>
          ))}
        </ul>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onClose}
            className={`flex-1 px-4 py-2.5 rounded-lg border border-gray-300 text-gray-700 font-semibold hover:bg-gray-50 transition ${FOCUS_RING}`}
          >
            ปิด
          </button>
          <button
            ref={goRef}
            type="button"
            onClick={() => problems[0] && onGo(problems[0])}
            className={`flex-1 px-4 py-2.5 rounded-lg bg-orange-500 text-white font-semibold hover:bg-orange-600 transition ${FOCUS_RING}`}
          >
            ไปกรอก
          </button>
        </div>
      </div>
    </div>
  );
}
