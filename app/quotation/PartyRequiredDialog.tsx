"use client";
import { useEffect, useId, useRef } from "react";
import { useModalEscape } from "../components/useModalEscape";
import { FOCUS_RING } from "./formStyles";

/** Which of the customer's two names is missing. */
export type MissingParty = "contact" | "company";

/** What the list says for each. */
const MISSING_TEXT: Record<MissingParty, string> = {
  contact: "ชื่อลูกค้า (ผู้ติดต่อ)",
  company: "ชื่อบริษัทลูกค้า — ถ้าลูกค้าไม่มีบริษัท ให้ติ๊ก “ไม่มีบริษัท”",
};

/**
 * "กรอกชื่อลูกค้าให้ครบก่อน" — the pop-up a save, a print or a download of a
 * quotation meets while the customer's name or the company's name is empty
 * (the owner, 2026-12-10). There is NO "go on anyway": ปิด only closes it,
 * ไปกรอก closes it and takes the admin to the first empty box (the page does
 * that). In the look of the shared ConfirmDialog, with the quotation's orange
 * instead of its red (this is not a deletion), and a real alert dialog: modal,
 * labelled, described, Esc closes it, and the focus starts on ไปกรอก. Never
 * printed.
 *
 * `missing` is what is missing, in reading order (the contact first); only
 * those are listed.
 */
export default function PartyRequiredDialog({
  missing,
  onClose,
  onGo,
}: {
  missing: MissingParty[];
  onClose: () => void;
  /** ไปกรอก: the first thing in `missing`. */
  onGo: (first: MissingParty) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const goRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const introId = useId();
  const listId = useId();
  useModalEscape(ref, onClose);

  // The focus goes to ไปกรอก, and comes back to where it was when this closes
  // (a ไปกรอก then moves it on to the box, which happens after this).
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
          <h3 id={titleId} className="text-xl font-bold text-gray-900">กรอกชื่อลูกค้าให้ครบก่อน</h3>
        </div>
        <p id={introId} className="text-gray-600 mb-2">ก่อนบันทึกหรือพิมพ์ใบเสนอราคา ต้องมี</p>
        <ul id={listId} className="mb-6 list-disc space-y-1 pl-6 font-semibold text-gray-900">
          {missing.map((m) => (
            <li key={m}>{MISSING_TEXT[m]}</li>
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
            onClick={() => onGo(missing[0])}
            className={`flex-1 px-4 py-2.5 rounded-lg bg-orange-500 text-white font-semibold hover:bg-orange-600 transition ${FOCUS_RING}`}
          >
            ไปกรอก
          </button>
        </div>
      </div>
    </div>
  );
}
