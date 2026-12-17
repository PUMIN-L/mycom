"use client";

import { useMemo, type Ref } from "react";
import SheetPaper, { type SheetPaperHandle } from "../accounting/SheetPaper";
import { PURCHASE_ORDER_PINK } from "../accounting/billing-notes/billingPaperStyle";
import { BUILTIN_LOGO_URL } from "../lib/quotationLogo";
import { poPaperParts, type PoPaperProfile } from "./poPaper";
import type { PoState } from "./poTypes";

/** What the page's print button asks of the paper before `window.print()`. */
export type PurchaseOrderPaperHandle = SheetPaperHandle;

/**
 * The purchase order (ใบสั่งซื้อ) on A4, drawn from the owner's FlowAccount sample (2026-12-17): CS ChatThai, the ruled details box under the
 * title, every label in the sample's PINK (#E72168), the new PROFINLAB logo ABOVE our company's name, no triangle, ONE paper with no copy, and
 * nothing in English. The second party's block says ผู้จำหน่าย (the supplier), the items' table has the accounting papers' full eight columns and
 * the foot has TWO blocks: ผู้ขาย (the supplier signs by hand) and ผู้อนุมัติ (ours, with the approver's picture when one was picked).
 *
 * It stands on the shared SheetPaper — the one that already measures a paper in the real font and deals it over A4 sheets — as the quotation's
 * paper (`QuotationPaper`) and the job sheet's (`JobSheetPaper`) do. WHAT is printed is `poPaperParts` (pure, unit-tested); this is the thin
 * component that hands those parts over.
 *
 * A cancelled PO carries the "ยกเลิก" stamp (`cancelled`; a superseded one has none — the page has its banner). `printable` false is a paper that
 * is only looked at: no print root, no print stylesheet.
 */
export default function PurchaseOrderPaper({
  po,
  profile,
  cancelled = false,
  printable = true,
  ref,
}: {
  po: PoState;
  /** Our address and phone, from the company profile. */
  profile: PoPaperProfile;
  /** Stamp ยกเลิก across the paper. */
  cancelled?: boolean;
  /** The print root (the default). false: only looked at, no print root. */
  printable?: boolean;
  ref?: Ref<PurchaseOrderPaperHandle>;
}) {
  // The parts are worked out again only when the PO or the profile changes; the sheets re-measure on their CONTENT, not on identity.
  const parts = useMemo(() => poPaperParts(po, profile), [po, profile]);

  return (
    <SheetPaper
      idPrefix="po"
      accent={PURCHASE_ORDER_PINK}
      title="ใบสั่งซื้อ"
      titleSize="large"
      copyWords={null}
      details={parts.details}
      detailsAfter={parts.detailsAfter}
      seller={parts.seller}
      buyerLabel="ผู้จำหน่าย"
      buyer={parts.buyer}
      figures={parts.figures}
      note={parts.note}
      signatures={parts.signatures}
      voided={cancelled}
      draft={false}
      single
      printable={printable}
      logoAbove={BUILTIN_LOGO_URL}
      ref={ref}
    />
  );
}
