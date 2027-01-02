import { BILLING_SHEET } from "../../lib/accounting/billingPages";
import { LOGO_PRINT_HEIGHT_PX, LOGO_PRINT_MAX_WIDTH_PX } from "../../lib/quotationLogo";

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

/**
 * The green of the owner's FlowAccount receipt sample (2026-12-10; rgb 86 175 49, read off its PDF): the same sheet as the
 * billing note's and the invoice's, in this colour — the title, the copy word, every label and the copy's triangle. One constant.
 */
export const RECEIPT_GREEN = "#56af31";

/**
 * The navy of the owner's FlowAccount credit-note sample (2026-12-11; #0b4792, read off its PDF): the same sheet as the
 * billing note's, the invoice's and the receipt's, in this colour — the title, the copy word, every label (the details, ลูกค้า,
 * the totals, หมายเหตุ) and the copy's triangle. One constant.
 */
export const CREDIT_NOTE_NAVY = "#0b4792";

/**
 * The debit note's colour. The owner gave no debit-note sample, so it wears the credit note's navy — the same family of
 * document (an adjustment of an invoice). Change it HERE if the owner asks for its own colour: the paper reads only this.
 */
export const DEBIT_NOTE_NAVY = CREDIT_NOTE_NAVY;

/**
 * The quotation's colour: the owner's own purple, chosen on 2026-12-13 in place of the orange #f49739 of the FlowAccount
 * quotation sample the paper was laid out from (2026-12-11). The same sheet as the other papers', in this colour — the title and
 * every label (the details, ลูกค้า, the totals, หมายเหตุ). It is not the billing note's purple (BILLING_PURPLE, #754595) nor any
 * other paper's colour. The quotation is ONE paper, so it has no copy's triangle, and the owner took the sample's triangle at the
 * top right off (2026-12-13). One constant.
 */
export const QUOTATION_PURPLE = "#462279";

/** The purchase order's pink, measured from the owner's FlowAccount purchase-order sample PDF (fill 0.906 0.129 0.408), 2026-12-17. */
export const PURCHASE_ORDER_PINK = "#E72168";

/** The sample's one rule colour: the right-hand block, the table, the totals, the signature lines. */
export const BILLING_LINE = "#d5d5d5";

/**
 * On screen each sheet of the original fits its column — shrinking on a phone and,
 * on a wide screen, GROWING up to this (owner, 2026-12-08: "ในเว็ปให้ขยายใบวางบิล
 * ให้ตัวใหญ่ขึ้นเพื่ออ่านง่ายๆหน่อย แต่ใน pdf เหมือนเดิม"): 15 px letters up to 22.5 px.
 * Printing takes the scale off (`[data-fit]` in the print rules), so the PDF is the same.
 */
export const BILLING_SCREEN_MAX_SCALE = 1.5;

/** 1 pt = 4/3 px; every receipt figure below was read off the sample's PDF in pt and is kept here in px. */
const PT = 4 / 3;
const round2 = (n: number) => Math.round(n * 100) / 100;
/** The sheet's text starts 36 pt in (the 12.7 mm margin). */
const MARGIN_PT = 36;
/** A text line's baseline sits this far under its box's top, with this font at 15 px (signTopPx 944.5 <-> baseline 716.5 pt). */
const BASELINE_PX = 10.8;

/**
 * The receipt's table of documents (the owner's FlowAccount receipt sample): the columns END at these x (pt, from the
 * sheet's left; the table starts at 36 pt) — # | เลขที่เอกสาร | เอกสารวันที่ | วันครบกำหนด | ยอดก่อนหัก ณ ที่จ่าย | หัก ณ ที่จ่าย | ยอดชำระ.
 */
const RECEIPT_COLUMN_ENDS_PT = [69, 168.6, 241.6, 314.6, 412.6, 461.3, 559.3];
/** …and so their widths, in % of the table (the table is 523.3 pt wide). */
export const RECEIPT_COLUMN_WIDTHS: number[] = RECEIPT_COLUMN_ENDS_PT.map((end, i) =>
  Math.round(((end - (i === 0 ? MARGIN_PT : RECEIPT_COLUMN_ENDS_PT[i - 1])) / (RECEIPT_COLUMN_ENDS_PT[RECEIPT_COLUMN_ENDS_PT.length - 1] - MARGIN_PT)) * 100000) / 1000,
);

/**
 * The receipt's payment row — pinned above the signatures on the closing sheet (`SheetPaper`'s `closingBlock`): the sentence
 * "การชำระเงินจะสมบูรณ์เมื่อบริษัทได้รับเงินเรียบร้อยแล้ว", four 12-pt boxes (เงินสด · เช็ค · โอนเงิน · บัตรเครดิต, each with its
 * word) and, under them, ธนาคาร / เลขที่ / วันที่ / จำนวนเงิน, each followed by a rule to write on. Every place is in px from the
 * block's top-left corner (its left is the sheet's text margin), converted from the sample's pt:
 *  · the SAMPLE's block top is the boxes' top, 658.3 pt = 877.7 px — kept at 877.6 (the brief's figure): the boxes sit 0.13 px under it;
 *  · the sentence and the boxes' words share the baseline 667.0 pt, the second line's words 688.1 pt, its rules 688.0 pt;
 *  · a value is written 4 pt after its rule's start and 5 pt above it (its baseline), on one line — the owner asked for more room
 *    between a value and its rule (the sample's 2 pt sat right on it);
 *  · the owner asked for 8 pt MORE between the two lines (2026-12-15: "ในใบเสร็จรับเงิน 2 บรรทัดนี้เพิ่มความห่างอีกหน่อย"). Line 2 is
 *    already close to the signatures, so it stays where it is and LINE 1 moves up: the block's top (`PAY_TOP_PX`) is 8 pt higher than
 *    the sample's, line 1's places are still worked out from the sample's top (they keep their place inside the block, so on the sheet
 *    they rise with it) and line 2's from the new top (inside the block they grow by the 8 pt, so on the sheet they do not move).
 */
const SAMPLE_PAY_TOP_PX = 877.6;
const PAY_LINES_EXTRA_GAP_PT = 8;
const PAY_TOP_PX = round2(SAMPLE_PAY_TOP_PX - PAY_LINES_EXTRA_GAP_PT * PT);
const payX = (xPt: number) => round2((xPt - MARGIN_PT) * PT);
/** A place on line 1 (the sentence, the boxes, their words), from the sample's top: the same inside the block as in the sample. */
const payLine1Y = (yPt: number) => round2(yPt * PT - SAMPLE_PAY_TOP_PX);
export const RECEIPT_PAY = {
  /** The block's top, px from the sheet's top: the closing room ends `signGapPx` above it. */
  topPx: PAY_TOP_PX,
  /** A box is 12 pt square. */
  boxPx: 16,
  /** Box corner radius ~2 pt. */
  boxRadiusPx: 2.67,
  /** The box line's colour — a CSS border could not be: the stylesheet keeps ONE rule colour (#d5d5d5). */
  boxColor: "#999999",
  sentence: { left: payX(35), top: round2(667.0 * PT - BASELINE_PX - SAMPLE_PAY_TOP_PX) },
  /** The boxes, in this order; `wordLeft` is where its word starts (15 pt after the box). */
  methods: [
    { key: "cash", label: "เงินสด", boxLeft: payX(229.3), wordLeft: payX(244.3) },
    { key: "cheque", label: "เช็ค", boxLeft: payX(275.5), wordLeft: payX(290.5) },
    { key: "transfer", label: "โอนเงิน", boxLeft: payX(312.8), wordLeft: payX(327.8) },
    { key: "card", label: "บัตรเครดิต", boxLeft: payX(362.6), wordLeft: payX(377.6) },
  ] as const,
  boxTop: payLine1Y(658.3),
  wordTop: round2(667.0 * PT - BASELINE_PX - SAMPLE_PAY_TOP_PX),
  /** The second line: each label, then the rule to write on. Its tops are worked out from the block's NEW top (see above). */
  fields: [
    { key: "bank", label: "ธนาคาร", labelLeft: payX(35), ruleLeft: payX(61.5), ruleWidth: round2((195.3 - 61.5) * PT) },
    { key: "no", label: "เลขที่", labelLeft: payX(195.3), ruleLeft: payX(212.9), ruleWidth: round2((335.3 - 212.9) * PT) },
    { key: "date", label: "วันที่", labelLeft: payX(335.3), ruleLeft: payX(350.1), ruleWidth: round2((425.3 - 350.1) * PT) },
    { key: "amount", label: "จำนวนเงิน", labelLeft: payX(425.3), ruleLeft: payX(459.6), ruleWidth: round2((555.3 - 459.6) * PT) },
  ] as const,
  labelTop: round2(688.1 * PT - BASELINE_PX - PAY_TOP_PX),
  /** The rule is a 1 px line centred on 688.0 pt. */
  ruleTop: round2(688.0 * PT - PAY_TOP_PX - 0.5),
  /** A value starts 4 pt into its rule and its baseline is 5 pt above it (the owner asked for more room; the sample's 2 pt sat on it). */
  valuePadLeft: round2(4 * PT),
  valueTop: round2(688.0 * PT - 5 * PT - BASELINE_PX - PAY_TOP_PX),
} as const;

/** A4's height: the copy's corner is placed from the paper's bottom edge (a sheet starts at the paper's top). */
const A4_HEIGHT_MM = 297;

/**
 * A `single` paper (the quotation) has no copy word under its title, and the orange sample's ruled details box starts higher
 * than the credit note's, which has one: the sample's box rule is at 68.5 pt, the credit note's at 82.5 pt — 14.0 pt = 18.67 px
 * higher. Today the copy word and its gap take 11.9 px (`.bn-copy-word`: 16 px less its -4.1 px margin) + 9.5 px (the box's own
 * margin) between the title and the box = 21.4 px, so with no copy word the box has to sit 21.4 − 18.67 = 2.73 px under the
 * title. Only where the box follows the title directly, and only on `.bn-single` — the invoice's preview and an invoice issued
 * elsewhere also have no copy word and must not move.
 */
const SINGLE_DETAILS_GAP_PX = 2.73;

/**
 * The paper's two `@font-face` rules (CS ChatThai, regular and bold), on their own so that a page showing a small piece of the
 * paper — the preview in the /product-specs editor (2026-12-16) — loads the very same font without taking the whole stylesheet.
 * `BILLING_PAPER_CSS` below starts with this text, unchanged: the two lines are exactly what they were inside it.
 */
export const PAPER_FONT_FACE_CSS = `@font-face { font-family: "CS ChatThai"; src: url("/fonts/cs-chatthai/CSChatThai.ttf") format("truetype"); font-weight: 400; font-style: normal; font-display: swap; }
@font-face { font-family: "CS ChatThai"; src: url("/fonts/cs-chatthai/CSChatThai-Bold.ttf") format("truetype"); font-weight: 700; font-style: normal; font-display: swap; }`;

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
 * nudged up 4 px — the website's small logo BESIDE the name, which no paper draws
 * any more: since 2026-12-18 the new logo stands ABOVE the name on every paper, see
 * `.bn-logo-above` below, and that 4 px nudge rule is dormant); the customer follows
 * it up keeping its gap, the right block does not move, and the table starts under
 * whichever column is taller. The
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
 *
 * Two things only the quotation's paper uses (every rule for them is scoped to its own class, and the other papers' markup
 * never carries those classes): an item's PICTURE row (`.bn-pic`, `.bn-row-pic`, `.bn-pic-img`) and a `single` paper — one
 * sheet with no copy (`.bn-single`: the details box rises where there is no copy word; `.bn-sheet-last`: no page break after
 * the last sheet, so no blank page is printed). There is no corner triangle on it (the owner took it off, 2026-12-13).
 *
 * The owner may put a quotation item's picture INSIDE its row instead (2027-01): `.bn-pic-right` floats it right of the name
 * and the spec (the text uses the full width below it), `.bn-pic-name` puts it between the name and the spec; `.bn-pic-s` /
 * `.bn-pic-m` are the small (20 × 16 mm) and medium (30 × 24 mm) sizes, large being the picture's own 40 × 32 mm. On the FIRST
 * piece of a row split over sheets the lines cannot wrap, and a line a hair too wide would drop below a float, so there the
 * picture is placed absolutely where the float would stand (`.bn-pic-cell`: the cell's 5.7 px + the 2 px margin from the top,
 * its 13.33 px padding from the right).
 *
 * Every paper that prints carries `.bn-logo-above` (the owner's new PROFINLAB logo, ABOVE our company's name as on the owner's FlowAccount sample:
 * the quotation, the purchase order and the job sheet from 2026-12-16 / 17, and since the owner's word of 2026-12-18 the five accounting papers —
 * invoice / tax invoice, receipt, billing note, credit note, debit note — with the built-in logo, fixed). The website's small logo BESIDE the name
 * is what a paper draws only when it passes no logo (SheetPaper's `logoAbove`), which none does now; its rule, `.billing-paper .bn-head-left img`
 * (round 3's 4 px nudge up), is left in place and dormant — the rule below is more specific, and written after it, so it wins. Measured from the
 * owner's sample PDF (QT202612070001): the penguin's visible top is at 31.75 pt and it is 44.04 pt tall; our company's name has its baseline
 * at 96.9 pt. The picture is cropped to the logo (4 px of clear space in 1230), so its height 59.1 px = 44.3 pt shows a 44.04 pt penguin; the
 * left column's content starts at 61 px (the 12.7 mm = 48 px margin + 13 px padding), so margin-top −18.85 px puts the picture's top at
 * 42.15 px (31.6 pt); margin-bottom 16.95 px puts the name's line box at 118.2 px, its baseline 11 px lower at 129.2 px = 96.9 pt. The height
 * is FIXED so the heading measures the same before the picture has loaded (the width follows the picture's proportions: the built-in logo,
 * 5232 x 1530, is about 202 px wide at that height). Since step E.3 the logo is the quotation's OWN — any uploaded picture of the logo
 * library — so the box is bounded: exactly `LOGO_PRINT_HEIGHT_PX` (59.1) high, at most `LOGO_PRINT_MAX_WIDTH_PX` (280) wide, the picture
 * `object-fit: contain` in it and kept at the left (`object-position: left center`), so a wide or a tall picture keeps its proportions and
 * never pushes into the right-hand column. Those two numbers come from lib/quotationLogo.ts, the same ones the settings page's paper preview
 * draws the logo with; the built-in logo (202 px wide) is not changed by the bound. The rule is ONE line holding the class name, which is how
 * the CSS-hash test of the accounting papers leaves it out. (Every paper but the quotation carries the built-in logo in it; the quotation its own.)
 * On the quotation everything under the heading now starts where the sample has it (it used to start about 55 pt higher, with the logo beside the name).
 *
 * The accounting papers' two-block foot may carry OUR side's signature picture and date (the owner, 2026-12-16): a block's picture stands on
 * its sign line (`.bn-sig-over`, a holder that is the box's first child) and its date text sits on its วันที่ line (`.bn-sig-when`). Both are
 * taken out of the flow (`position: absolute; bottom: 100%` — the holder's bottom edge is the box's top, i.e. the line) in the 75.3 px room the
 * pair already has above its lines, so NOTHING else on the sheet moves; the box that holds one wears `.bn-sig-signed` (`position: relative`,
 * the anchor). The picture is lifted 1 px off the line (`padding-bottom: 1px`), at most 64 px tall (64 + 1 < 75.3: it never reaches the
 * "ในนาม …" line above), no wider than its box (126.67 px — the date box 120 px) and in its own proportions (`object-fit: contain`), centred.
 * The date is the paper's own text (no size, weight or colour of its own), centred on one line with its line box ending on the line — so
 * its baseline sits the font's descent (about 4 px) above it. It is a `div`, not a `p`: `.bn-sig-box p` would give it the role's 4.7 px margin.
 * An unsigned paper has none of these classes in its markup, so every rule here is dormant for it.
 *
 * The quotation's foot (step 5.2): THREE signature blocks in ONE row (`.bn-sign-3`) in place of the two. Every rule for it starts
 * `.billing-paper.bn-single .bn-sign-3 ` — only a `single` paper has three blocks, so no accounting paper's look can change.
 * Sizes, in px of the 697.7 px content width (A4 210 mm less two 12.7 mm margins). The customer's block (ผู้สั่งซื้อสินค้า) is 220 px:
 * its sign box 128 px, 8 px, its date box 84 px. The salesperson's and the approver's blocks (`.bn-sig-solo`, no date box — the owner
 * took the date off them, 2026-12-13) are ONE sign box of 180 px each, the picture centred over it. The row's space-between spreads
 * what is left, 697.7 − (220 + 180 + 180) = 117.7 px, as two gaps of about 58.85 px. Above each line there is a room of 64.7 px (it was
 * the sample's 75.3 px; the owner's more room under the line, below, took 10.6 px of it, 2026-12-15): the signature picture stands on the
 * sign line (at most 64 px tall, in its own proportions); the date box's room is empty. Under the sign line: the name as it is — no
 * brackets, and a blank row is a row of plain dots to write over (SheetPaper's BLANK_NAME) — then the role. The owner (2026-12-15)
 * asked for more room to write: the name row sits 12 px under the line (the two-block foot's `p` margin is 4.7 px and stays), the role
 * 8 px under the name, and the customer's วันที่ label 12 px under its line so it stays level with the dots beside it. The
 * customer's "ในนาม …" may run on over the salesperson's empty party line (up to 440 px, within block 1 + gap + block 2); every other
 * party line ("ในนาม บริษัท โปรฟิน แล็บสเกล จำกัด" is about 169 px, inside the 180 px) and name stays on one line and is cut with "…" at
 * its width. The tallest block ends at 944.5 + 17.475 + 64.7 + 1 + (12 + 17.475) + (8 + 17.475) = 1082.6 px — the very place it ended
 * with the 75.3 px room and the 4.7 + 4.7 px margins (75.3 + 4.7 + 4.7 = 64.7 + 12 + 8 = 84.7 px) — so the 7.2 px it leaves above the
 * page number (1089.8 px) is what it was, and the sheet's foot (1118.7 px) is far below.
 */
export const BILLING_PAPER_CSS = `
${PAPER_FONT_FACE_CSS}
.billing-paper { font-family: "CS ChatThai", var(--font-thai, system-ui), system-ui, sans-serif; font-size: 15px; line-height: 1.165; font-weight: 400; color: #000000; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.billing-paper .bn-sheet { position: relative; width: 210mm; height: ${BILLING_SHEET.heightMm}mm; box-sizing: border-box; padding: ${BILLING_SHEET.sideMarginMm}mm ${BILLING_SHEET.sideMarginMm}mm 0; overflow: hidden; background: #ffffff; box-shadow: 0 0 0 1px #e5e7eb, 0 1px 3px rgba(0, 0, 0, 0.12); }
.billing-paper .bn-sheet-flow { height: auto; min-height: ${BILLING_SHEET.heightMm}mm; overflow: visible; }
.billing-paper .bn-measure { position: absolute; left: 0; top: 0; width: 210mm; height: 0; overflow: hidden; visibility: hidden; pointer-events: none; }
.billing-paper .bn-measure .bn-sheet { height: auto; overflow: visible; box-shadow: none; }
.billing-paper .bn-fit { margin-bottom: 16px; }
.billing-paper .bn-head { position: relative; display: grid; grid-template-columns: 1fr 79.7mm; column-gap: 4.2mm; padding-right: 7.3mm; }
.billing-paper .bn-head-left { padding-top: 13px; }
.billing-paper .bn-head-left img { margin-top: -4px; }
.billing-paper .bn-head-left .bn-logo-above { display: block; width: auto; height: ${LOGO_PRINT_HEIGHT_PX}px; max-width: ${LOGO_PRINT_MAX_WIDTH_PX}px; object-fit: contain; object-position: left center; margin-top: -18.85px; margin-bottom: 16.95px; }
.billing-paper .bn-body { display: flow-root; margin-top: 13.9px; }
.billing-paper .bn-title { font-size: 28px; line-height: 1; margin-top: 12.1px; }
.billing-paper .bn-title-small { font-size: 22.67px; line-height: 24px; }
.billing-paper .bn-copy-word { font-size: 16px; line-height: 1; margin-top: -4.1px; }
.billing-paper .bn-details { display: grid; grid-template-columns: 113.33px 1fr; margin-top: 9.5px; padding: 10.3px 0 8.5px 6.67px; border-top: 1px solid ${BILLING_LINE}; border-bottom: 1px solid ${BILLING_LINE}; }
.billing-paper.bn-single .bn-title + .bn-details { margin-top: ${SINGLE_DETAILS_GAP_PX}px; }
.billing-paper .bn-details-after { display: grid; grid-template-columns: 113.33px 1fr; padding: 10.3px 0 0 6.67px; }
.billing-paper .bn-customer { margin-top: 13.5px; }
.billing-paper .bn-items { width: 100%; table-layout: fixed; border-collapse: collapse; }
.billing-paper .bn-items th { font-weight: 400; white-space: nowrap; padding: 3.7px 5.33px 1.9px 0; }
.billing-paper .bn-items th:nth-child(-n+2) { padding-right: 0; }
.billing-paper .bn-items thead tr { border-top: 1px solid ${BILLING_LINE}; border-bottom: 1px solid ${BILLING_LINE}; }
.billing-paper .bn-items .bn-row { border-bottom: 1px solid ${BILLING_LINE}; }
.billing-paper .bn-items .bn-row-pic { border-bottom: 0; }
.billing-paper .bn-items .bn-pic { border-bottom: 1px solid ${BILLING_LINE}; }
.billing-paper .bn-items td { vertical-align: top; padding: 3.7px 9.33px 0 0; }
.billing-paper .bn-items td:nth-child(1) { padding-right: 0; }
.billing-paper .bn-items td:nth-child(2) { padding: 5.7px 13.33px 0 5.33px; overflow-wrap: anywhere; }
.billing-paper .bn-items .bn-pic td:nth-child(2) { padding: 4px 0 5.7px 5.33px; }
.billing-paper .bn-pic-img { display: block; width: auto; height: auto; max-width: 40mm; max-height: 32mm; }
.billing-paper .bn-pic-s { max-width: 20mm; max-height: 16mm; }
.billing-paper .bn-pic-m { max-width: 30mm; max-height: 24mm; }
.billing-paper .bn-pic-right { float: right; margin: 2px 0 4px 8px; }
.billing-paper .bn-pic-name { margin: 4px 0; }
.billing-paper .bn-items td.bn-pic-cell { position: relative; }
.billing-paper .bn-pic-cell .bn-pic-right { position: absolute; top: 7.7px; right: 13.33px; float: none; margin: 0; }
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
.billing-paper .bn-sig-box.bn-sig-signed { position: relative; }
.billing-paper .bn-sig-box .bn-sig-over { position: absolute; left: 0; right: 0; bottom: 100%; padding-bottom: 1px; display: flex; justify-content: center; }
.billing-paper .bn-sig-box .bn-sig-over img { display: block; width: auto; height: auto; max-width: 100%; max-height: 64px; object-fit: contain; }
.billing-paper .bn-sig-box .bn-sig-when { position: absolute; left: 0; right: 0; bottom: 100%; text-align: center; white-space: nowrap; }
.billing-paper.bn-single .bn-sign-3 .bn-sig-3 { flex: none; width: 220px; }
.billing-paper.bn-single .bn-sign-3 .bn-sig-party { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.billing-paper.bn-single .bn-sign-3 .bn-sig-3:first-child .bn-sig-party { width: max-content; max-width: 440px; }
.billing-paper.bn-single .bn-sign-3 .bn-sig-pair { gap: 8px; margin-top: 0; }
.billing-paper.bn-single .bn-sign-3 .bn-sig-box { width: 128px; }
.billing-paper.bn-single .bn-sign-3 .bn-sig-box:last-child { width: 84px; }
.billing-paper.bn-single .bn-sign-3 .bn-sig-solo { width: 180px; }
.billing-paper.bn-single .bn-sign-3 .bn-sig-solo .bn-sig-box:only-child { width: 180px; }
.billing-paper.bn-single .bn-sign-3 .bn-sig-room { height: 64.7px; display: flex; align-items: flex-end; justify-content: center; }
.billing-paper.bn-single .bn-sign-3 .bn-sig-img { display: block; width: auto; height: auto; max-width: 100%; max-height: 64px; object-fit: contain; }
.billing-paper.bn-single .bn-sign-3 .bn-sig-box p.bn-sig-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 12px; }
.billing-paper.bn-single .bn-sign-3 .bn-sig-box p.bn-sig-name + p { margin-top: 8px; }
.billing-paper.bn-single .bn-sign-3 .bn-sig-3:not(.bn-sig-solo) .bn-sig-box:last-child p { margin-top: 12px; }
.billing-paper .bn-docs { width: 100%; table-layout: fixed; border-collapse: collapse; }
.billing-paper .bn-docs th { font-weight: 400; white-space: nowrap; padding: 3.7px 5.33px 1.9px; }
.billing-paper .bn-docs th:first-child, .billing-paper .bn-docs td:first-child { padding-left: 0; padding-right: 0; }
.billing-paper .bn-docs thead tr { border-top: 1px solid ${BILLING_LINE}; border-bottom: 1px solid ${BILLING_LINE}; }
.billing-paper .bn-docs td { vertical-align: top; padding: 0 5.33px; overflow-wrap: anywhere; }
.billing-paper .bn-docs .bn-docrow td { padding-top: 3.7px; }
.billing-paper .bn-docs .bn-detailrow td { padding-top: 0; }
.billing-paper .bn-docs .bn-ruled td { padding-bottom: 2px; }
.billing-paper .bn-docs .bn-ruled { border-bottom: 1px solid ${BILLING_LINE}; }
.billing-paper .bn-docs-totals { margin-top: 17.4px; }
.billing-paper .bn-trow-text .bn-ttext { grid-column: span 2; padding-right: 2.67px; }
.billing-paper .bn-trow-text + .bn-trow { margin-top: 5.33px; }
.billing-paper .bn-trule-light { width: 301.33px; margin: 12.83px 2.67px 16.97px auto; border-top: 1px solid ${BILLING_LINE}; }
.billing-paper .bn-closing { position: absolute; left: ${BILLING_SHEET.sideMarginMm}mm; right: ${BILLING_SHEET.sideMarginMm}mm; height: 0; }
.billing-paper .bn-pay-text { position: absolute; white-space: nowrap; }
.billing-paper .bn-pay-box { position: absolute; width: ${RECEIPT_PAY.boxPx}px; height: ${RECEIPT_PAY.boxPx}px; line-height: 0; }
.billing-paper .bn-pay-rule { position: absolute; height: 0; border-top: 1px solid ${BILLING_LINE}; }
.billing-paper .bn-pay-value { position: absolute; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bn-copy-2 { display: none; }
@media print {
  [data-print-root].billing-paper { padding: 0 !important; }
  .billing-paper .bn-sheet { box-shadow: none; break-after: page; }
  .billing-paper .bn-sheet-last { break-after: auto; }
  .billing-paper .bn-fit { margin-bottom: 0; }
  .billing-paper .bn-copy-2 { display: block; }
  .billing-paper .bn-copy-2 .bn-sheet:last-child { break-after: auto; }
  .billing-paper [data-fit] { transform: none !important; width: auto !important; height: auto !important; }
  .billing-paper .bn-measure { display: none !important; }
}
`;

/**
 * The job sheet's rules (ใบบันทึกงานบริการ, step C.1). The job sheet is a paper the technician fills in BY HAND, on site, so its blank areas are
 * the product — and every one is a real box with a BORDER: the owner prints with "Background graphics" off, and a background or a gradient
 * vanishes then, while a border never does.
 *
 *  · `.bn-rule-line` — one ruled line of the handwriting area (`SheetPaper`'s `ruledNote`) that stands where หมายเหตุ is on the other papers:
 *    8.5 mm tall, its rule at the foot.
 *  · `.bn-blank` — a blank value drawn as a line to write on (a details row with `blank`): the technician's name when the office leaves it
 *    empty. 140 px wide at the most, a text line high, standing on the baseline as the text it stands for would.
 *  · `.bn-job` — the machine table's class (`bn-docs bn-job`): its rows are 17 mm tall, so the blank งานที่ทำ column holds two lines of
 *    handwriting, and a rule on the LEFT of the last column marks where to write (the one vertical rule of the paper stylesheets). A cell may
 *    instead hold what the office typed (v73): `pre-line` keeps its line breaks, and the row grows (a `height` on a td is a minimum).
 *
 * Kept OUT of `BILLING_PAPER_CSS` on purpose: that text is what every other paper prints with, guarded byte for byte, and it must not change
 * for a paper that never writes by hand. `SheetPaper` renders this in its own `<style>` right after `BILLING_PAPER_CSS`, and only when the paper
 * uses a handwriting option (`ruledNote`, a `blank` row, a `bn-job` table) — see `usesHandwriting` there. Every rule is scoped to its own class,
 * which no other paper's markup ever carries.
 */
export const SHEET_HANDWRITING_CSS = `
.billing-paper .bn-blank { display: inline-block; width: 140px; max-width: 100%; height: 1.15em; border-bottom: 1px solid ${BILLING_LINE}; vertical-align: bottom; }
.billing-paper .bn-note-ruled .bn-rule-line { height: 8.5mm; border-bottom: 1px solid ${BILLING_LINE}; }
.billing-paper .bn-docs.bn-job .bn-docrow td { height: 17mm; white-space: pre-line; }
.billing-paper .bn-docs.bn-job th:last-child, .billing-paper .bn-docs.bn-job td:last-child { border-left: 1px solid ${BILLING_LINE}; }
`;
