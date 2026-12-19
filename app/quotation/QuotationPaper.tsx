"use client";

import { useMemo, type Ref } from "react";
import SheetPaper, { type SheetPaperHandle } from "../accounting/SheetPaper";
import { QUOTATION_PURPLE } from "../accounting/billing-notes/billingPaperStyle";
import { cloudinaryResized } from "../lib/cloudinaryUrl";
import { BUILTIN_LOGO_URL, quotationLogoSrc } from "../lib/quotationLogo";
import { quotePaperJump, quotePaperParts } from "./quotePaper";
import type { QuoteState } from "./quoteTypes";

/** What the page's print button asks of the paper before `window.print()`. */
export type QuotationPaperHandle = SheetPaperHandle;

/**
 * The owner's company logo — an orange penguin and the word PROFINLAB, cropped to the logo (transparent) — that the quotation's paper
 * draws ABOVE our company's name by default, as the owner's FlowAccount sample has it (the owner, 2026-12-16). It is the library's
 * BUILT-IN logo (`BUILTIN_LOGO_URL`, lib/quotationLogo.ts — one source of truth): what a quotation without a `logoUrl` prints. The
 * quotation's paper ONLY: every accounting paper keeps the website's logo (`SELLER_LOGO_SRC`) beside the name.
 */
export const QUOTATION_LOGO_SRC = BUILTIN_LOGO_URL;

/** The muted line under หมายเหตุ on the editor's paper while the note is empty (`noteHint`). Drawing only: it is never saved and never printed. */
const NOTE_HINT = "กดเพื่อใส่หมายเหตุ (ไม่ใส่ก็ได้ จะไม่ขึ้นในใบที่พิมพ์)";

/** The widest a logo is asked for from Cloudinary: enough for the PDF (scale 3) at the paper's widest logo (280 px). It never enlarges (c_limit). */
const LOGO_REQUEST_WIDTH_PX = 1000;

/**
 * The address the paper's logo is drawn from: the quotation's own logo (`logoUrl`, an uploaded logo of the library, step E.3 — the
 * built-in one when it has none or holds something that is not one of our logos: `quotationLogoSrc`). The built-in is the plain site
 * path; an uploaded one is Cloudinary's copy at most `LOGO_REQUEST_WIDTH_PX` wide, never the original (which may be megabytes).
 */
function paperLogoSrc(quote: QuoteState): string {
  const src = quotationLogoSrc(quote.logoUrl);
  return src === BUILTIN_LOGO_URL ? src : (cloudinaryResized(src, LOGO_REQUEST_WIDTH_PX) ?? src);
}

/**
 * The quotation (ใบเสนอราคา) on A4, laid out as the owner's orange FlowAccount quotation sample has it (2026-12-11): the title in the
 * large size and, like every label, in the owner's purple (#462279 — 2026-12-13, in place of the sample's orange), the details (เลขที่, วันที่, เครดิต, ยืนราคา, ผู้ขาย, and the salesperson's โทร. and อีเมล
 * when filled), the seven columns (no ภาษี and no หัก ณ ที่จ่าย, the owner 2026-12-15 — six without ส่วนลด, see `discountColumn`) with each item's description and picture under it, the totals (VAT only at the end), หมายเหตุ (the conditions, then
 * the note) and the three signature blocks (ผู้สั่งซื้อสินค้า, ผู้เสนอราคา, ผู้อนุมัติ) — all in Thai. The sample's triangle at the
 * top right is NOT drawn: the owner took it off (2026-12-13). Our company's name has the quotation's own logo ABOVE it, as the
 * sample has it (2026-12-16): the logo it was saved with (`logoUrl`, step E.3) or the built-in PROFINLAB one (`QUOTATION_LOGO_SRC`) — the
 * accounting papers have the website's logo beside the name instead.
 *
 * It is ONE paper: `single` — no ต้นฉบับ / สำเนา and no copy (the quotation is printed once), while the print root stays, so the
 * page's print button still prints just the paper. The sheets themselves — measuring, pagination, the item pictures — are the
 * shared SheetPaper's; WHAT is printed is `quotePaperParts` (pure, unit-tested). Built in step 4.2 and on the quotation page since 4.3.
 *
 * `printable` false is a paper that is only looked at: no print root, no print stylesheet. `jumps` is the editor's preview: the
 * parts of the paper carry the `data-jump` the page's click handler reads (`quotePaperJump`); a saved quotation that is only
 * viewed has none, and nor does any paper by default. With `jumps` the logo is one of those parts too (`data-jump="logo"`: a click leads to the
 * logo picker of section 1).
 *
 * `noteHint` is the editor's: with no condition that has text and a blank note the paper draws the word หมายเหตุ anyway, with one muted line
 * (`NOTE_HINT`) under it, to click and fill in (the owner, 2026-12-19). It is never part of what goes OUT: the page leaves it off for the print, the
 * image PDF and a saved quotation that is only viewed, and the block is `print:hidden` for a plain Ctrl+P.
 */
export default function QuotationPaper({
  quote,
  printable = true,
  jumps = false,
  discountColumn = true,
  noteHint = false,
  ref,
}: {
  quote: QuoteState;
  /** The print root (the default — the page's preview and a viewed saved quotation both are). false: only looked at, no print root. */
  printable?: boolean;
  /** true: the parts of the paper lead to the field that makes them when clicked (the editor's preview). false (the default): nothing does. */
  jumps?: boolean;
  /**
   * true (the default): the table has its ส่วนลด column. false: it is left out and its width goes to รายละเอียด — what the page asks for
   * when no line has a discount and the paper is printed, downloaded or only viewed (the owner, 2026-12-16). The figures are the same
   * either way: the bill discount row (หักส่วนลด) is a totals row and stays.
   */
  discountColumn?: boolean;
  /**
   * true: an EMPTY หมายเหตุ (`quotePaperParts(quote).note` is "") is drawn as the word and a muted line telling the admin to click and fill it in
   * (the click leads to the note's box — `quotePaperJump`); a filled one is the note as ever. false (the default): an empty one is not drawn at all —
   * what the print, the image PDF and a viewed quotation need. Nothing of it is ever written into the quotation.
   */
  noteHint?: boolean;
  ref?: Ref<QuotationPaperHandle>;
}) {
  // The parts are worked out again only when the quotation changes; the sheets re-measure on their CONTENT, not on identity.
  const parts = useMemo(() => quotePaperParts(quote), [quote]);
  // Which part leads where depends on the same quotation (the item ids, the rows of the details box), so it is worked out with the parts.
  const jump = useMemo(() => (jumps ? quotePaperJump(quote, parts.details) : undefined), [jumps, quote, parts]);

  return (
    <SheetPaper
      idPrefix="quotation"
      accent={QUOTATION_PURPLE}
      title="ใบเสนอราคา"
      titleSize="large"
      copyWords={null}
      single
      taxColumns={false}
      discountColumn={discountColumn}
      logoAbove={paperLogoSrc(quote)}
      details={parts.details}
      seller={parts.seller}
      buyer={parts.buyer}
      figures={parts.figures}
      note={parts.note}
      noteHint={noteHint ? NOTE_HINT : undefined}
      signatures={parts.signatures}
      voided={false}
      printable={printable}
      jump={jump}
      ref={ref}
    />
  );
}
