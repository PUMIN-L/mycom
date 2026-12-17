"use client";
import { useState } from "react";
import { FOCUS_RING, SMALL_WARNING_BUTTON } from "../quotation/formStyles";

/** What the bar reads of a problem: its own text, and a key that is unique in the list (any `QuoteProblem` fits). */
interface MissingItem {
  key: string;
  text: string;
}

/**
 * The bar stuck to the bottom of a form that lists what is still missing — the quotation's `QuoteSummaryBar` WITHOUT the money (a service job sheet has
 * none). Nothing lacking: it says "ข้อมูลครบแล้ว". Something lacking: one button, "ยังขาด N อย่าง", that opens the list, each entry a jump to its field
 * (`onJump`, with the problem — the page takes the admin to the box and marks what still lacks something). It is part of the FORM, never of the paper:
 * the paper is what the print and the PDF are made from.
 *
 * `idPrefix` names the page's test ids and the list's id: "job" gives `job-missing-bar`, `job-missing-list` (and `job-missing-complete`).
 */
export default function MissingListBar<P extends MissingItem>({
  idPrefix,
  problems,
  onJump,
  completeText = "ข้อมูลครบแล้ว",
}: {
  idPrefix: string;
  /** What is lacking, in reading order. Empty: nothing to offer. */
  problems: P[];
  /** The admin picked a problem: take them to its field. */
  onJump: (problem: P) => void;
  /** What the bar says when nothing is lacking. */
  completeText?: string;
}) {
  const [open, setOpen] = useState(false);
  // Nothing lacking, nothing to list — and the list must not spring open again the next time something is lacking.
  if (open && problems.length === 0) setOpen(false);
  const listId = `${idPrefix}-missing-list`;

  return (
    <div
      data-testid={`${idPrefix}-missing-bar`}
      className="no-print sticky bottom-2 z-10 rounded-2xl border border-gray-200 bg-white/95 backdrop-blur shadow-lg"
    >
      {open && (
        <ul role="list" id={listId} data-testid={listId} className="max-h-60 overflow-y-auto border-b border-gray-100 p-2 space-y-0.5">
          {problems.map((p) => (
            <li key={p.key}>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onJump(p);
                }}
                className={`w-full text-left px-3 py-1.5 rounded-lg text-sm text-amber-800 hover:bg-amber-50 transition-colors ${FOCUS_RING}`}
              >
                {p.text}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-x-4 gap-y-2 flex-wrap px-4 py-3">
        {problems.length > 0 ? (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls={open ? listId : undefined}
            className={SMALL_WARNING_BUTTON}
          >
            ยังขาด {problems.length} อย่าง
          </button>
        ) : (
          <p data-testid={`${idPrefix}-missing-complete`} className="text-sm font-semibold text-green-700">
            <span aria-hidden="true">✓ </span>
            {completeText}
          </p>
        )}
      </div>
    </div>
  );
}
