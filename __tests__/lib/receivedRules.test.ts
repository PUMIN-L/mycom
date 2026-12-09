// @vitest-environment node
/**
 * The dashboard's รายรับ is money actually collected, before VAT, counting what
 * the customer withheld as received (lib/accounting/receivedRules.ts). This is
 * the value of ONE live payment row, worked by hand in satang:
 *
 *  • a refund (negative row) takes its VAT share off the invoice back out;
 *  • a payment that knows its own VAT (v53) is amount − that VAT — the settled
 *    amount already includes anything withheld, so a 3% WHT payment is not less;
 *  • an older payment falls back on its own receipt's VAT, then on the document:
 *    a deposit (a customer PO) has the VAT inside the amount, an invoice its
 *    share of the invoice's VAT.
 */
import { describe, it, expect } from "vitest";
import { paymentExVatSatang, type PaymentForReceived } from "@/app/lib/accounting/receivedRules";

/** An invoice of ฿107,000.00: ฿100,000.00 + 7% VAT ฿7,000.00. */
const INVOICE = { docType: "INV", docTotalSatang: 10_700_000, docVatSatang: 700_000, docVatRate: 7 };

const payment = (over: Partial<PaymentForReceived> = {}): PaymentForReceived => ({
  amountSatang: 10_700_000,
  vatSatang: null,
  receiptVatSatang: null,
  ...INVOICE,
  ...over,
});

describe("paymentExVatSatang", () => {
  describe("a payment that knows its own VAT (v53)", () => {
    it("is the amount minus that VAT — 107,000.00 incl. 7% is 100,000.00", () => {
      expect(paymentExVatSatang(payment({ vatSatang: 700_000 }))).toBe(10_000_000);
    });

    it("a 3% withheld payment settles the same 107,000.00 — withholding does not make it less", () => {
      // The customer pays 107,000.00 − 3,000.00 (3% of 100,000.00) = 104,000.00 in the bank,
      // and the row still settles 107,000.00: the 3,000.00 withheld counts as received.
      expect(paymentExVatSatang(payment({ amountSatang: 10_700_000, vatSatang: 700_000 }))).toBe(10_000_000);
    });

    it("a half payment carries half the VAT — 53,500.00 incl. VAT is 50,000.00", () => {
      expect(paymentExVatSatang(payment({ amountSatang: 5_350_000, vatSatang: 350_000 }))).toBe(5_000_000);
    });

    it("its own VAT wins over the receipt's and over the invoice's share", () => {
      expect(paymentExVatSatang(payment({ amountSatang: 5_350_000, vatSatang: 340_000, receiptVatSatang: 350_000 }))).toBe(5_010_000);
    });

    it("an invoice with no VAT: the VAT is 0 and the whole amount is revenue", () => {
      expect(paymentExVatSatang(payment({ amountSatang: 10_000_000, vatSatang: 0, docTotalSatang: 10_000_000, docVatSatang: 0, docVatRate: 0 }))).toBe(10_000_000);
    });

    it("a deposit whose row knows its VAT uses it, not the 'VAT inside' rule", () => {
      expect(paymentExVatSatang(payment({ docType: "SO", amountSatang: 5_350_000, vatSatang: 350_000, docTotalSatang: 21_400_000, docVatSatang: 1_400_000 }))).toBe(5_000_000);
    });
  });

  describe("an older payment with no VAT of its own", () => {
    it("takes the VAT its own receipt declared", () => {
      expect(paymentExVatSatang(payment({ amountSatang: 5_350_000, receiptVatSatang: 350_000 }))).toBe(5_000_000);
    });

    it("the receipt's VAT is used even when it differs from the invoice's plain share", () => {
      // The settling payment takes the satang left over: the plain share would be 350,000.
      expect(paymentExVatSatang(payment({ amountSatang: 5_350_001, receiptVatSatang: 350_001 }))).toBe(5_000_000);
    });

    it("a receipt that declared no VAT (0) is a payment of 0 VAT, not a missing one", () => {
      expect(paymentExVatSatang(payment({ amountSatang: 5_350_000, receiptVatSatang: 0 }))).toBe(5_350_000);
    });

    it("with no receipt either, an invoice's payment carries its plain share of the invoice's VAT", () => {
      // 5,350,000 × 700,000 / 10,700,000 = 350,000
      expect(paymentExVatSatang(payment({ amountSatang: 5_350_000 }))).toBe(5_000_000);
    });

    it("rounds that share half up at the satang — 10,000.01 of 107,000.00", () => {
      // 1,000,001 × 7 / 107 = 65,420.56… → 65,421; 1,000,001 − 65,421 = 934,580
      expect(paymentExVatSatang(payment({ amountSatang: 1_000_001 }))).toBe(934_580);
    });

    it("a deposit on a customer PO has the VAT inside it — 53,500.00 at 7% is 50,000.00", () => {
      expect(paymentExVatSatang(payment({ docType: "SO", amountSatang: 5_350_000, docTotalSatang: 21_400_000, docVatSatang: 1_400_000, docVatRate: 7 }))).toBe(5_000_000);
    });

    it("a deposit on a PO with no VAT (rate 0) is revenue in full", () => {
      expect(paymentExVatSatang(payment({ docType: "SO", amountSatang: 5_000_000, docVatRate: 0, docVatSatang: 0 }))).toBe(5_000_000);
    });

    it("the document's VAT rate may arrive as text (a DECIMAL) — '7.00' is 7%", () => {
      expect(paymentExVatSatang(payment({ docType: "SO", amountSatang: 5_350_000, docVatRate: "7.00" as unknown as number }))).toBe(5_000_000);
    });

    it("any other document type is treated as an invoice — its share of the document's VAT", () => {
      expect(paymentExVatSatang(payment({ docType: "BN", amountSatang: 5_350_000 }))).toBe(5_000_000);
    });
  });

  describe("a refund (a negative row)", () => {
    it("takes its VAT share back out: −10,700.00 on a 107,000.00 / 7,000.00 invoice is −10,000.00", () => {
      expect(paymentExVatSatang(payment({ amountSatang: -1_070_000 }))).toBe(-1_000_000);
    });

    it("is still decided by the invoice when the row stored a VAT of 0 (refunds do)", () => {
      expect(paymentExVatSatang(payment({ amountSatang: -1_070_000, vatSatang: 0 }))).toBe(-1_000_000);
    });

    it("is not decided by a receipt (a refund has none)", () => {
      expect(paymentExVatSatang(payment({ amountSatang: -1_070_000, vatSatang: 0, receiptVatSatang: 123 }))).toBe(-1_000_000);
    });

    it("on an invoice with no VAT the refund is its amount", () => {
      expect(paymentExVatSatang(payment({ amountSatang: -500_000, docTotalSatang: 10_000_000, docVatSatang: 0, docVatRate: 0 }))).toBe(-500_000);
    });

    it("on a document with no total (nothing to take a share of) the refund is its amount", () => {
      expect(paymentExVatSatang(payment({ amountSatang: -500_000, docTotalSatang: 0, docVatSatang: 0 }))).toBe(-500_000);
    });
  });

  it("a payment of 0 is 0", () => {
    expect(paymentExVatSatang(payment({ amountSatang: 0 }))).toBe(0);
  });

  it("a paid-then-refunded invoice nets to nothing: 107,000.00 in, 107,000.00 back is 0", () => {
    const paid = paymentExVatSatang(payment({ amountSatang: 10_700_000, vatSatang: 700_000 }));
    const refunded = paymentExVatSatang(payment({ amountSatang: -10_700_000, vatSatang: 0 }));
    expect(paid + refunded).toBe(0);
  });
});
