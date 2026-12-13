"use client";

import { useMemo, type Ref } from "react";
import SheetPaper, { type SheetPaperHandle } from "../accounting/SheetPaper";
import { QUOTATION_ORANGE } from "../accounting/billing-notes/billingPaperStyle";
import { quotePaperParts } from "./quotePaper";
import type { QuoteState } from "./quoteTypes";

/** What the page's print button asks of the paper before `window.print()`. */
export type QuotationPaperHandle = SheetPaperHandle;

/**
 * The quotation (ใบเสนอราคา) on A4 as the owner's ORANGE FlowAccount quotation sample has it (2026-12-11): the title in the large
 * size and in the orange (#f49739), the triangle at the top right, the details (เลขที่, วันที่, เครดิต, ยืนราคา, ผู้ขาย, and the
 * salesperson's โทร. and อีเมล when filled), the nine columns with each item's description and picture under it, the totals,
 * หมายเหตุ (the conditions, then the note) and the two "ในนาม …" signature lines — all in Thai.
 *
 * It is ONE paper: `single` — no ต้นฉบับ / สำเนา and no copy (the quotation is printed once), while the print root stays, so the
 * page's print button still prints just the paper. The sheets themselves — measuring, pagination, the item pictures — are the
 * shared SheetPaper's; WHAT is printed is `quotePaperParts` (pure, unit-tested). Built in step 4.2; step 4.3 puts it on the page.
 *
 * `printable` false is a paper that is only looked at: no print root, no print stylesheet.
 */
export default function QuotationPaper({
  quote,
  printable = true,
  ref,
}: {
  quote: QuoteState;
  /** The print root. false: only looked at (the editor's preview, an opened saved quotation). */
  printable?: boolean;
  ref?: Ref<QuotationPaperHandle>;
}) {
  // The parts are worked out again only when the quotation changes; the sheets re-measure on their CONTENT, not on identity.
  const parts = useMemo(() => quotePaperParts(quote), [quote]);

  return (
    <SheetPaper
      idPrefix="quotation"
      accent={QUOTATION_ORANGE}
      title="ใบเสนอราคา"
      titleSize="large"
      copyWords={null}
      single
      details={parts.details}
      seller={parts.seller}
      buyer={parts.buyer}
      figures={parts.figures}
      note={parts.note}
      signatures={parts.signatures}
      voided={false}
      printable={printable}
      ref={ref}
    />
  );
}
