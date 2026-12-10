import { BILLING_SHEET } from "../../lib/accounting/billingPages";

/**
 * What is the billing note paper's own (the owner's FlowAccount sample,
 * 2026-12-07) and the other papers' is not: its purple, its font, its two
 * copies in ONE print root. The shared print stylesheet (paperPrint.ts) is
 * used as it is; these rules ride after it, every one scoped to
 * `.billing-paper` / `.bn-…` so the invoice, the receipt and the credit note
 * print exactly as before.
 *
 * Every number below was MEASURED off the sample's PDF (1 pt = 1.3333 px; A4 =
 * 595.28 x 841.89 pt), not guessed: ONE face, regular — nothing is bold — at
 * 11.25 pt (15 px) in black, the labels in purple; the title 21 pt (28 px),
 * ต้นฉบับ / สำเนา 12 pt (16 px); every rule 1 px #d5d5d5; the text a pitch of
 * 13.1 pt (line-height 1.165). The comments give the sample's own figure.
 */

/** The sample's purple — titles and labels. One constant. */
export const BILLING_PURPLE = "#754595";

/**
 * The blue of the owner's FlowAccount invoice sample (2026-12-09): the same sheet as the billing note's, in this colour —
 * the title, the copy word, every label and the copy's triangle. One constant.
 */
export const INVOICE_BLUE = "#2c97ce";

/** The sample's one rule colour: the right-hand block, the table, the totals, the signature lines. */
export const BILLING_LINE = "#d5d5d5";

/**
 * On screen each sheet of the original fits its column — shrinking on a phone and,
 * on a wide screen, GROWING up to this (owner, 2026-12-08: "ในเว็ปให้ขยายใบวางบิล
 * ให้ตัวใหญ่ขึ้นเพื่ออ่านง่ายๆหน่อย แต่ใน pdf เหมือนเดิม"): 15 px letters up to 22.5 px.
 * Printing takes the scale off (`[data-fit]` in the print rules), so the PDF is the same.
 */
export const BILLING_SCREEN_MAX_SCALE = 1.5;

/** A4's height: the copy's corner is placed from the paper's bottom edge (a sheet starts at the paper's top). */
const A4_HEIGHT_MM = 297;

/**
 * The font is CS ChatThai (© 2014 Chanok Samiti, BoonUni — CC BY 4.0; the
 * attribution is public/fonts/cs-chatthai/CREDITS.txt). Used by this paper only.
 * Nothing on the paper is bold, so only the regular face is ever loaded; the
 * bold one is declared for the red stamp of a cancelled note alone.
 * The files are TRUETYPE (.ttf), converted from the published .otf (owner,
 * 2026-12-08: our PDF's text looked thinner and greyer than FlowAccount's).
 * Chrome's print-to-PDF turns a font with CFF outlines (the .otf) into Type3
 * glyphs — drawn shapes, which PDF viewers paint softer and greyer than text —
 * while a TrueType font goes in as a real font (CIDFontType2, as FlowAccount's
 * PDF has it), painted crisp and dark. Same letters, widths and Thai mark
 * placement (a test pins them); keep a TrueType file if the font ever changes.
 *
 * Two copies, one root: the shared stylesheet makes the print root
 * `position: absolute` at the top of the page, so two roots would print on top
 * of each other. Inside the one root the second copy (สำเนา) is for the printer
 * alone; on screen only the original shows.
 *
 * The paper is a pile of SHEETS (`.bn-sheet`), each a fixed A4 — 210 mm wide and
 * a hair under 297 mm tall, clipping what overflows, so no sheet can ever spill
 * a blank page — with the sample's 12.7 mm margin built in. The browser can
 * neither repeat the whole heading on a page nor count pages, so the paper
 * paginates itself (billingPages.ts): it measures its parts in a hidden copy
 * (`.bn-measure`, never printed, takes no room) and deals them onto sheets; every
 * sheet has the heading at its top, rows/totals/note flowing under it, and the
 * signatures and the page number pinned from the sheet's top at the sample's
 * foot (lines 778.3 pt, labels 790.5, "หน้าที่ n/N" 825.5). Printed, the shared
 * 10 mm padding of the print root is taken off for THIS paper (the sheets are
 * the page); on screen each sheet of the original is scaled to the column by
 * FitToWidth, and printing takes that scale off again.
 *
 * The heading: the seller block (logo, name, address, tax ID, phone) and the
 * customer on the left, the title block on the right — 79.7 mm wide, its right
 * edge 7.3 mm inside the margin. The seller block starts LEVEL WITH THE TOP OF
 * THE TITLE (round 3, the owner 2026-12-08; the sample starts it ~40 pt lower):
 * the title's glyphs top out at 47 pt, the first text line's at 46.5 and the
 * penguin's at 48.5 (the logo image has ~6 pt of clear space above it, so it is
 * nudged up 4 px); the customer follows it up keeping its gap, the right block
 * does not move, and the table starts under whichever column is taller. The
 * table is a fixed layout in the sample's nine column widths; the totals are
 * three groups (รวมเป็นเงิน…; the tax rows; the rows that take off) in a 230 pt
 * box on the right, the amount in words on the left 10 pt below the grand total.
 *
 * The invoice's longer title ("ใบส่งสินค้า/ใบแจ้งหนี้/ใบกำกับภาษี") is smaller than the billing note's
 * (`.bn-title-small`: 17 pt = 22.67 px, on a 24 px line — measured in Chrome against its sample, that keeps
 * the title, the copy word and the details box within 0.5 pt of it); a title with a "/" asks for it.
 *
 * Colour: the paper asks for `print-color-adjust: exact`. Chrome, with the print
 * dialog's "Background graphics" off (its default) and the default `economy`,
 * DARKENS a text colour it judges too light for a white page — the purple
 * #754595 printed as #331e41 on the owner's real PDF (round 3). `exact` keeps
 * the colours as written, whatever that checkbox says; the property is inherited,
 * so the root carries it for the whole paper (and no other paper's stylesheet
 * changes).
 */
export const BILLING_PAPER_CSS = `
@font-face { font-family: "CS ChatThai"; src: url("/fonts/cs-chatthai/CSChatThai.ttf") format("truetype"); font-weight: 400; font-style: normal; font-display: swap; }
@font-face { font-family: "CS ChatThai"; src: url("/fonts/cs-chatthai/CSChatThai-Bold.ttf") format("truetype"); font-weight: 700; font-style: normal; font-display: swap; }
.billing-paper { font-family: "CS ChatThai", var(--font-thai, system-ui), system-ui, sans-serif; font-size: 15px; line-height: 1.165; font-weight: 400; color: #000000; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.billing-paper .bn-sheet { position: relative; width: 210mm; height: ${BILLING_SHEET.heightMm}mm; box-sizing: border-box; padding: ${BILLING_SHEET.sideMarginMm}mm ${BILLING_SHEET.sideMarginMm}mm 0; overflow: hidden; background: #ffffff; box-shadow: 0 0 0 1px #e5e7eb, 0 1px 3px rgba(0, 0, 0, 0.12); }
.billing-paper .bn-sheet-flow { height: auto; min-height: ${BILLING_SHEET.heightMm}mm; overflow: visible; }
.billing-paper .bn-measure { position: absolute; left: 0; top: 0; width: 210mm; height: 0; overflow: hidden; visibility: hidden; pointer-events: none; }
.billing-paper .bn-measure .bn-sheet { height: auto; overflow: visible; box-shadow: none; }
.billing-paper .bn-fit { margin-bottom: 16px; }
.billing-paper .bn-head { position: relative; display: grid; grid-template-columns: 1fr 79.7mm; column-gap: 4.2mm; padding-right: 7.3mm; }
.billing-paper .bn-head-left { padding-top: 13px; }
.billing-paper .bn-head-left img { margin-top: -4px; }
.billing-paper .bn-body { display: flow-root; margin-top: 13.9px; }
.billing-paper .bn-title { font-size: 28px; line-height: 1; margin-top: 12.1px; }
.billing-paper .bn-title-small { font-size: 22.67px; line-height: 24px; }
.billing-paper .bn-copy-word { font-size: 16px; line-height: 1; margin-top: -4.1px; }
.billing-paper .bn-details { display: grid; grid-template-columns: 113.33px 1fr; margin-top: 9.5px; padding: 10.3px 0 8.5px 6.67px; border-top: 1px solid ${BILLING_LINE}; border-bottom: 1px solid ${BILLING_LINE}; }
.billing-paper .bn-details-after { display: grid; grid-template-columns: 113.33px 1fr; padding: 10.3px 0 0 6.67px; }
.billing-paper .bn-customer { margin-top: 13.5px; }
.billing-paper .bn-items { width: 100%; table-layout: fixed; border-collapse: collapse; }
.billing-paper .bn-items th { font-weight: 400; white-space: nowrap; padding: 3.7px 5.33px 1.9px 0; }
.billing-paper .bn-items th:nth-child(-n+2) { padding-right: 0; }
.billing-paper .bn-items thead tr { border-top: 1px solid ${BILLING_LINE}; border-bottom: 1px solid ${BILLING_LINE}; }
.billing-paper .bn-items .bn-row { border-bottom: 1px solid ${BILLING_LINE}; }
.billing-paper .bn-items td { vertical-align: top; padding: 3.7px 9.33px 0 0; }
.billing-paper .bn-items td:nth-child(1) { padding-right: 0; }
.billing-paper .bn-items td:nth-child(2) { padding: 5.7px 13.33px 0 5.33px; overflow-wrap: anywhere; }
.billing-paper .bn-items td:nth-child(3) { padding-right: 8px; }
.billing-paper .bn-items td:nth-child(4) { padding-left: 5.33px; padding-right: 0; }
.billing-paper .bn-items td:nth-child(5), .billing-paper .bn-items td:nth-child(6) { padding-right: 5.33px; }
.billing-paper .bn-items .bn-subhead td { padding: 8px 0 2px 0; }
.billing-paper .bn-totals { margin-top: 17.3px; }
.billing-paper .bn-trow { display: grid; grid-template-columns: 1fr 172px 109.07px 25.6px; }
.billing-paper .bn-trow-b1 { margin-top: 15.2px; }
.billing-paper .bn-trow-b { margin-top: 5.33px; }
.billing-paper .bn-trow > :nth-child(4) { padding-left: 3.33px; }
.billing-paper .bn-baht { position: relative; top: 13.33px; }
.billing-paper .bn-trule { width: 306.67px; margin-top: 15.2px; margin-bottom: 19.1px; margin-left: auto; border-top: 1px solid ${BILLING_LINE}; }
.billing-paper .bn-note { margin-top: 17.5px; }
.billing-paper .bn-sign { position: absolute; top: ${BILLING_SHEET.signTopPx}px; left: ${BILLING_SHEET.sideMarginMm}mm; right: ${BILLING_SHEET.sideMarginMm}mm; display: flex; justify-content: space-between; }
.billing-paper .bn-pageno { position: absolute; top: ${BILLING_SHEET.pageNumberTopPx}px; left: ${BILLING_SHEET.sideMarginMm}mm; }
.billing-paper .bn-copy-corner { position: absolute; right: ${BILLING_SHEET.copyCorner.insetMm}mm; top: ${A4_HEIGHT_MM - BILLING_SHEET.copyCorner.insetMm - BILLING_SHEET.copyCorner.sizeMm}mm; width: ${BILLING_SHEET.copyCorner.sizeMm}mm; height: ${BILLING_SHEET.copyCorner.sizeMm}mm; }
.billing-paper .bn-sig-pair { display: flex; gap: 13.33px; margin-top: 75.3px; }
.billing-paper .bn-sig-box { width: 126.67px; }
.billing-paper .bn-sig-line { border-top: 1px solid ${BILLING_LINE}; }
.billing-paper .bn-sig-box p { margin-top: 4.7px; text-align: center; }
.billing-paper .bn-sig-right { display: flex; flex-direction: column; align-items: flex-end; padding-right: 6.67px; }
.billing-paper .bn-sig-right .bn-sig-box:last-child { width: 120px; }
.bn-copy-2 { display: none; }
@media print {
  [data-print-root].billing-paper { padding: 0 !important; }
  .billing-paper .bn-sheet { box-shadow: none; break-after: page; }
  .billing-paper .bn-fit { margin-bottom: 0; }
  .billing-paper .bn-copy-2 { display: block; }
  .billing-paper .bn-copy-2 .bn-sheet:last-child { break-after: auto; }
  .billing-paper [data-fit] { transform: none !important; width: auto !important; height: auto !important; }
  .billing-paper .bn-measure { display: none !important; }
}
`;
