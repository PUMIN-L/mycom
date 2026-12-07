/**
 * What is the billing note paper's own (the owner's FlowAccount sample,
 * 2026-12-07) and the other papers' is not: its purple, its font, its two
 * copies in ONE print root. The shared print stylesheet (paperPrint.ts) is
 * used as it is; these rules ride after it, every one scoped to
 * `.billing-paper` / `.bn-…` so the invoice, the receipt and the credit note
 * print exactly as before.
 */

/** The sample's purple — titles, labels, the corner triangle. One constant. */
export const BILLING_PURPLE = "#7B4B9C";

/**
 * The font is CS ChatThai (© 2014 Chanok Samiti, BoonUni — CC BY 4.0; the
 * attribution is public/fonts/cs-chatthai/CREDITS.txt). Used by this paper only.
 *
 * Two copies, one root: the shared stylesheet makes the print root
 * `position: absolute` at the top of the page, so two roots would print on top
 * of each other. Inside the one root the second copy (สำเนา) is for the printer
 * alone and starts a new page; on screen only the original shows.
 *
 * Printed, each copy is a column at least one A4 page tall (the page less the
 * paper's 10 mm top and bottom, less 2 mm so rounding never spills a blank
 * page), and the signatures drop to its foot, as on the sample. A copy longer
 * than a page just runs on: the signatures then follow the note.
 *
 * The corner triangle sits at the page's top-right corner: `--bn-pad` is the
 * paper's padding (10 mm in print, as the shared stylesheet sets it), and the
 * corner reaches out over it.
 */
export const BILLING_PAPER_CSS = `
@font-face { font-family: "CS ChatThai"; src: url("/fonts/cs-chatthai/CSChatThai.otf") format("opentype"); font-weight: 400; font-style: normal; font-display: swap; }
@font-face { font-family: "CS ChatThai"; src: url("/fonts/cs-chatthai/CSChatThai-Bold.otf") format("opentype"); font-weight: 700; font-style: normal; font-display: swap; }
.billing-paper { font-family: "CS ChatThai", var(--font-thai, system-ui), system-ui, sans-serif; --bn-pad: 1.5rem; }
@media (min-width: 640px) {
  .billing-paper { --bn-pad: 2.5rem; }
}
.billing-paper .bn-copy { position: relative; }
.billing-paper .bn-corner { position: absolute; top: calc(-1 * var(--bn-pad)); right: calc(-1 * var(--bn-pad)); width: 24mm; height: 24mm; pointer-events: none; }
.billing-paper .bn-corner svg { display: block; width: 100%; height: 100%; }
.billing-paper .bn-corner-num { position: absolute; top: 3mm; right: 4.5mm; color: #fff; font-weight: 700; font-size: 16pt; line-height: 1; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.bn-copy-2 { display: none; }
.bn-keep { break-inside: avoid; }
@media print {
  .billing-paper { --bn-pad: 10mm; }
  .billing-paper .bn-copy { display: flex; flex-direction: column; min-height: calc(297mm - 20mm - 2mm); }
  .billing-paper .bn-keep { flex: 1 0 auto; display: flex; flex-direction: column; }
  .billing-paper .bn-sign { margin-top: auto; padding-top: 3rem; }
  .billing-paper .bn-copy-2 { break-before: page; }
  .billing-paper thead { display: table-header-group; }
  .billing-paper tr { break-inside: avoid; }
  .billing-paper .bn-subhead { break-after: avoid; }
  .billing-paper .bn-scroll { overflow: visible; }
}
`;
