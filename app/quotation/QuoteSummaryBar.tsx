"use client";
import { useState } from "react";
import type { QuoteProblem } from "./quoteChecks";

/**
 * The bar stuck to the bottom of the quotation form: the money as it stands
 * (so it is in view while lines are typed, not only on the printed sheet beside
 * it), and — when something is lacking — a button that lists what, each a jump
 * to the field. It is part of the FORM, never of `#quote-sheet`: the sheet is
 * what the PDF is made from.
 */
export default function QuoteSummaryBar({
  fmt,
  subtotal,
  discountTotal,
  vatEnabled,
  vat,
  grandTotal,
  problems,
  onJump,
}: {
  /** The page's own money format, so the bar and the sheet read alike. */
  fmt: (n: number) => string;
  /** Σ of the gross line amounts (รวม). */
  subtotal: number;
  /** Line discounts and the bill discount together. Shown only when above 0. */
  discountTotal: number;
  vatEnabled: boolean;
  vat: number;
  grandTotal: number;
  /** What is lacking, in reading order. Empty: nothing to offer. */
  problems: QuoteProblem[];
  /** The admin picked a problem: take them to its field. */
  onJump: (problem: QuoteProblem) => void;
}) {
  const [open, setOpen] = useState(false);
  // Nothing lacking, nothing to list — and the list must not spring open again
  // the next time something is lacking.
  if (open && problems.length === 0) setOpen(false);

  const parts: string[] = [`รวม ${fmt(subtotal)}`];
  if (discountTotal > 0) parts.push(`ส่วนลด ${fmt(discountTotal)}`);
  if (vatEnabled) parts.push(`VAT 7% ${fmt(vat)}`);

  return (
    <div
      data-testid="quote-summary-bar"
      className="no-print sticky bottom-2 z-10 rounded-2xl border border-gray-200 bg-white/95 backdrop-blur shadow-lg"
    >
      {open && (
        <ul
          role="list"
          id="quote-problems-list"
          className="max-h-60 overflow-y-auto border-b border-gray-100 p-2 space-y-0.5"
        >
          {problems.map((p) => (
            <li key={p.key}>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onJump(p);
                }}
                className="w-full text-left px-3 py-1.5 rounded-lg text-sm text-amber-800 hover:bg-amber-50 transition-colors"
              >
                {p.text}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center justify-between gap-x-4 gap-y-2 flex-wrap px-4 py-3">
        <p className="text-sm text-gray-600 tabular-nums">
          {parts.map((part, i) => (
            <span key={i}>
              {part}
              <span aria-hidden="true"> · </span>
            </span>
          ))}
          <span className="font-bold text-gray-900">สุทธิ {fmt(grandTotal)} บาท</span>
        </p>
        {problems.length > 0 && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls={open ? "quote-problems-list" : undefined}
            className="px-3 py-1.5 rounded-lg border border-amber-200 bg-amber-50 text-amber-700 text-sm font-semibold hover:bg-amber-100 transition-colors"
          >
            ยังขาด {problems.length} อย่าง
          </button>
        )}
      </div>
    </div>
  );
}
