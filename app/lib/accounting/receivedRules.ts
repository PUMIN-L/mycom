// What the dashboard's รายรับ counts for one payment — pure, no database
// (the store reads the rows, this says what each one is worth).
//
// รายรับ = money actually collected, BEFORE VAT, with what the customer
// withheld (หัก ณ ที่จ่าย) counted as received: a payment row's `amountSatang`
// is the SETTLED amount, withholding and bank fee included, so taking its VAT
// out of it makes a fully paid invoice's รายรับ equal its ยอดขาย. A refund is a
// negative row and takes its own VAT share back out.
import { vatInsideSatang } from "./depositRules";
import { vatShareSatang } from "./paymentRules";

/** One live (not voided) `acc_payments` row, with the document it is against and its receipt. */
export interface PaymentForReceived {
  /** What the payment settles, in satang: positive money in, NEGATIVE a refund. */
  amountSatang: number;
  /** The payment's own VAT share (v53) — null on an older row. */
  vatSatang: number | null;
  /** The VAT its own receipt declared — null when it has none (a refund, or no receipt). */
  receiptVatSatang: number | null;
  /** What the payment is against: an invoice (INV), or a customer PO (SO) for a deposit. */
  docType: string;
  docTotalSatang: number;
  docVatSatang: number;
  /** The document's VAT rate in percent (7 for 7%). */
  docVatRate: number;
}

/**
 * The payment's value before VAT, in satang (negative for a refund).
 *
 *  1. a refund: its amount minus the document's VAT share of it;
 *  2. a payment that knows its own VAT: amount − that VAT;
 *  3. an older one with its own receipt: amount − the receipt's VAT;
 *  4. otherwise a deposit on a customer PO has the VAT inside the amount (at the
 *     PO's rate), and an invoice's payment its share of the invoice's VAT.
 */
export function paymentExVatSatang(p: PaymentForReceived): number {
  if (p.amountSatang < 0) {
    return p.amountSatang + vatShareSatang(-p.amountSatang, { totalSatang: p.docTotalSatang, vatSatang: p.docVatSatang });
  }
  if (p.vatSatang !== null) return p.amountSatang - p.vatSatang;
  if (p.receiptVatSatang !== null) return p.amountSatang - p.receiptVatSatang;
  if (p.docType === "SO") return p.amountSatang - vatInsideSatang(p.amountSatang, Number(p.docVatRate));
  return p.amountSatang - vatShareSatang(p.amountSatang, { totalSatang: p.docTotalSatang, vatSatang: p.docVatSatang });
}
