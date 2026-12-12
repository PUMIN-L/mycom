// The figures on a credit note's paper (ใบลดหนี้) — pure, shared by the paper and its tests (ARCHITECTURE.md §8g). The debit
// note's paper will use it too: both are an ADJUSTMENT of an invoice.
//
// The owner's FlowAccount credit-note sample (2026-12-11; a 15,000.00 item at 7 % VAT off an invoice of 120,000.00):
//
//   มูลค่าตามเอกสารเดิม                the document's value before — 120,000.00
//   มูลค่าที่ถูกต้อง                     what it should be — 105,000.00
//   ผลต่าง                            the difference — 15,000.00
//   (an empty row)                    no label, no amount, no บาท: it only keeps one line's height
//   รวมเป็นเงิน                       ┐
//   มูลค่าที่ไม่มี/ยกเว้นภาษี              │
//   มูลค่าที่คำนวณภาษี                  │ exactly what the invoice's paper has them: the note taken as ONE
//   ภาษีมูลค่าเพิ่ม                      │ invoice (`billingPaperFigures`) — so the withholding follows the invoice
//   จำนวนเงินรวมทั้งสิ้น                  │ paper's rule too: the customer's usual rate on the services' share
//   หักภาษี ณ ที่จ่ายทั้งสิ้น              │
//   ยอดจ่าย                           ┘
//
// Nothing here is a new rule. The caller works out the three values — a credit note's correct value is the original less
// the difference, a debit note's is the original plus it — and they are printed as given; they never touch the rows below,
// which come from the note's own figures alone.
import { billingPaperFigures, type BillingPaperFigures, type PaperInvoiceIn, type PaperTotalsRow } from "./billingPaperTotals";

/** The three values an adjustment states, in satang. */
export interface AdjustmentValues {
  /** The document it adjusts, as it stood. */
  originalSatang: number;
  /** What it should be after the adjustment. */
  correctSatang: number;
  /** How much the adjustment moves it — the note's own VAT base. */
  differenceSatang: number;
}

/** `whtPercent` is the customer's usual withholding rate (0 = none), as for `billingPaperFigures`. */
export function adjustmentPaperFigures(note: PaperInvoiceIn, values: AdjustmentValues, whtPercent: number): BillingPaperFigures {
  const figures = billingPaperFigures([note], whtPercent);
  const rows: PaperTotalsRow[] = [
    { key: "original", label: "มูลค่าตามเอกสารเดิม", amountSatang: values.originalSatang },
    { key: "correct", label: "มูลค่าที่ถูกต้อง", amountSatang: values.correctSatang },
    { key: "difference", label: "ผลต่าง", amountSatang: values.differenceSatang },
    { key: "gap", label: "", amountSatang: 0 },
    ...figures.rows,
  ];
  return { ...figures, rows };
}
