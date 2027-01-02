"use client";

import { useMemo, type Ref } from "react";
import SheetPaper, { type SheetPaperHandle } from "../accounting/SheetPaper";
import { QUOTATION_PURPLE } from "../accounting/billing-notes/billingPaperStyle";
import type { BillingPaperFigures } from "../lib/accounting/billingPaperTotals";
import { BUILTIN_LOGO_URL } from "../lib/quotationLogo";
import { jobSheetJump, jobSheetParts, type JobSheetInput } from "./jobSheetParts";

/** What the page's print button asks of the paper before `window.print()`. */
export type JobSheetPaperHandle = SheetPaperHandle;

/** The job sheet has no money on it: the figures SheetPaper asks for are all zero and hold no item (the items' table is not drawn — `table` stands in its place). */
const NO_FIGURES: BillingPaperFigures = {
  groups: [],
  rows: [],
  subtotalSatang: 0,
  discountSatang: 0,
  depositSatang: 0,
  exemptSatang: 0,
  taxableSatang: 0,
  vatSatang: 0,
  grandTotalSatang: 0,
  creditedSatang: 0,
  debitedSatang: 0,
  earlierSatang: 0,
  whtSatang: 0,
  payableSatang: 0,
  allInclusive: false,
};

/**
 * The job sheet (ใบบันทึกงานบริการ) on A4, drawn like the quotation (the owner, 2026-12-17: "ออกแบบใบจ๊อบใหม่ทั้งหมด ให้ใช้ฟอนต์และหน้าตาคล้ายๆ กับ
 * ใบเสนอราคา แต่เป็น function ใบจ๊อบ"): CS ChatThai, the ruled details box under the title, every label in the quotation's purple (#462279), the new
 * PROFINLAB logo ABOVE our company's name, ONE paper with no copy, and nothing in English.
 *
 * It stands on the shared SheetPaper — the one that already measures a paper in the real font and deals it over A4 sheets, so the machine table
 * runs over a second sheet when there are many machines, with the heading repeated — instead of keeping a sheet of its own as `service-job/page.tsx`
 * did. WHAT is printed is `jobSheetParts` (pure, unit-tested); this is the thin component that hands those parts over (the pattern of
 * `QuotationPaper`).
 *
 * The sheet is a paper the technician fills in BY HAND, and every rule of ARCHITECTURE §13 is kept:
 *  · the งานที่ทำ column of the machine table is tall (`bn-job`: 17 mm a row at least) and BLANK unless the office typed something for that
 *    machine before issuing (v73) — nothing else from the system ever fills it in;
 *  · the handwriting area is RULED, with at least `descriptionLines(machines)` lines (3 to 12 — it takes back what the machine table does not
 *    use) and, on the CLOSING sheet, up to 12 when the room above the signature is there (`ruledNote.fillTo`: SheetPaper grows the area into
 *    it, so a closing sheet with one machine and a lot of white is paper the technician can write on);
 *  · the serial number is the machine row's own, never typed on the sheet;
 *  · a blank optional value (the technician's name, the date) prints as a LINE to write on;
 *  · the number shows only once it is minted (the page saves before it prints);
 *  · ONE signature block, the customer's (ผู้รับบริการ) — signed and dated by hand; the technician's block was removed on purpose (2026-09);
 *  · the signatures always belong to a listed machine: with so many machines that the ruled area and the signature would not fit under the
 *    last row, that LAST machine moves down with them (`closingWithLastRow`) — never a closing sheet with no machine on it, the old sheet's rule
 *    ("a page break that leaves them alone on a blank second page produces a sheet whose signatures belong to no listed machine").
 *
 * The totals box is switched off (`totals={false}`: no money on a job sheet). A cancelled sheet carries the "ยกเลิก" stamp. `printable` false is a
 * paper that is only looked at: no print root, no print stylesheet.
 *
 * `jumps` (step S.1, default false — as `QuotationPaper` and `PurchaseOrderPaper` have it): the page's editing view asks for the click-to-jump regions
 * (`jobSheetJump`: the customer's block, the rows of the ruled box, the machine table's head and rows, the signature) and the paper draws them as
 * `data-jump` on the sheets — never on the measuring copy, never on the ruled area or the logo. A paper that is only looked at, or a sheet that is
 * locked, has none, and its markup is exactly what it was.
 */
export default function JobSheetPaper({
  jobNo,
  jobDate,
  technicianName,
  companyName,
  contacts,
  machines,
  profile,
  status,
  printable = true,
  jumps = false,
  ref,
}: JobSheetInput & {
  /** The print root (the default). false: only looked at, no print root. */
  printable?: boolean;
  /** Draw the click-to-jump regions (the editing view; default false). */
  jumps?: boolean;
  ref?: Ref<JobSheetPaperHandle>;
}) {
  // The parts are worked out again only when the sheet's data changes; the sheets re-measure on their CONTENT, not on identity.
  const parts = useMemo(
    () => jobSheetParts({ jobNo, jobDate, technicianName, companyName, contacts, machines, profile, status }),
    [jobNo, jobDate, technicianName, companyName, contacts, machines, profile, status],
  );
  // The click-to-jump regions are worked out again only when the machines change (and are not part of what the sheets measure).
  const jump = useMemo(() => (jumps ? jobSheetJump({ machines }) : undefined), [jumps, machines]);

  return (
    <SheetPaper
      idPrefix="job"
      accent={QUOTATION_PURPLE}
      title={parts.title}
      titleSize="large"
      copyWords={null}
      details={parts.details}
      seller={parts.seller}
      buyer={parts.buyer}
      figures={NO_FIGURES}
      table={parts.table}
      totals={false}
      note=""
      ruledNote={parts.ruledNote}
      closingWithLastRow
      signatures={parts.signatures}
      voided={parts.voided}
      draft={false}
      single
      printable={printable}
      logoAbove={BUILTIN_LOGO_URL}
      jump={jump}
      ref={ref}
    />
  );
}
