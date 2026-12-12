// @vitest-environment node
/**
 * The figures on a credit note's paper (lib/accounting/adjustmentPaperTotals.ts) — pure. The owner's FlowAccount credit-note
 * sample (2026-12-11): an invoice worth 120,000.00 is cut by one 15,000.00 item at 7 % VAT; under the table come the three
 * values of the adjustment (the document's before, what it should be, the difference), an EMPTY row that only keeps a line's
 * height, and then — exactly as the invoice's paper has them — รวมเป็นเงิน … ยอดจ่าย for the note taken as ONE invoice.
 * The debit note will reuse it (its `correctSatang` is original + difference), so the three values are taken as given.
 */
import { describe, it, expect } from "vitest";
import { adjustmentPaperFigures } from "@/app/lib/accounting/adjustmentPaperTotals";
import { billingPaperFigures, type PaperInvoiceIn } from "@/app/lib/accounting/billingPaperTotals";

/** The sample's note: one goods line 1 × 15,000.00, exclusive, 7 % — 15,000.00 + 1,050.00 = 16,050.00. */
const NOTE: PaperInvoiceIn = {
  id: "credit",
  docNo: "CN2026120001",
  issueDate: "2026-12-10",
  priceMode: "exclusive",
  vatRate: 7,
  discountSatang: 0,
  depositSatang: 0,
  vatBaseSatang: 1_500_000,
  vatSatang: 105_000,
  totalSatang: 1_605_000,
  creditedSatang: 0,
  billedSatang: 1_605_000,
  serviceBaseSatang: 0,
  lines: [{ lineType: "goods", name: "เครื่อง Thickness", qty: 1, unit: "เครื่อง", unitPriceSatang: 1_500_000, discountSatang: 0 }],
};
/** The invoice was worth 120,000.00; the credit note takes 15,000.00 off, which leaves 105,000.00. */
const VALUES = { originalSatang: 12_000_000, correctSatang: 10_500_000, differenceSatang: 1_500_000 };

describe("adjustmentPaperFigures — the sample", () => {
  const f = adjustmentPaperFigures(NOTE, VALUES, 0);

  it("the rows, in the sample's order: the three values, the empty row, then the invoice's own totals", () => {
    expect(f.rows.map((r) => r.key)).toEqual(["original", "correct", "difference", "gap", "subtotal", "exempt", "taxable", "vat", "grand", "wht", "payable"]);
  });

  it("the three values carry the sample's words, and the empty row has no label", () => {
    expect(f.rows.slice(0, 4).map((r) => [r.key, r.label])).toEqual([
      ["original", "มูลค่าตามเอกสารเดิม"],
      ["correct", "มูลค่าที่ถูกต้อง"],
      ["difference", "ผลต่าง"],
      ["gap", ""],
    ]);
  });

  it("the amounts: 120,000.00 · 105,000.00 · 15,000.00 · (none) · 15,000.00 · 0.00 · 15,000.00 · 1,050.00 · 16,050.00 · 0.00 · 16,050.00", () => {
    expect(f.rows.map((r) => [r.key, r.amountSatang])).toEqual([
      ["original", 12_000_000],
      ["correct", 10_500_000],
      ["difference", 1_500_000],
      ["gap", 0],
      ["subtotal", 1_500_000],
      ["exempt", 0],
      ["taxable", 1_500_000],
      ["vat", 105_000],
      ["grand", 1_605_000],
      ["wht", 0],
      ["payable", 1_605_000],
    ]);
  });

  it("the empty row is exactly { key: gap, label: empty, amount 0 } — it has no text and no amount to draw", () => {
    expect(f.rows[3]).toEqual({ key: "gap", label: "", amountSatang: 0 });
    expect(f.rows[3].text).toBeUndefined();
    expect(f.rows[3].ruleBefore).toBeUndefined();
  });
});

describe("adjustmentPaperFigures — the rows from รวมเป็นเงิน down are billingPaperFigures' for the note as ONE invoice", () => {
  it("every other field, and the rows after the empty one, equal what billingPaperFigures gives for the same note", () => {
    const withExtras: PaperInvoiceIn = { ...NOTE, discountSatang: 100_000, vatBaseSatang: 1_400_000, vatSatang: 98_000, totalSatang: 1_498_000, billedSatang: 1_498_000 };
    for (const note of [NOTE, withExtras]) {
      const base = billingPaperFigures([note], 3);
      const f = adjustmentPaperFigures(note, VALUES, 3);
      expect(f.rows.slice(4)).toEqual(base.rows);
      // Everything but the rows (the groups, the sums, allInclusive …) is the same, field for field.
      expect({ ...f, rows: [] }).toEqual({ ...base, rows: [] });
    }
  });

  it("a bill-level discount keeps its row (หักส่วนลด) between รวมเป็นเงิน and the tax rows, after the empty row", () => {
    const note: PaperInvoiceIn = { ...NOTE, discountSatang: 100_000, vatBaseSatang: 1_400_000, vatSatang: 98_000, totalSatang: 1_498_000, billedSatang: 1_498_000 };
    expect(adjustmentPaperFigures(note, VALUES, 0).rows.map((r) => r.key)).toEqual([
      "original", "correct", "difference", "gap", "subtotal", "discount", "exempt", "taxable", "vat", "grand", "wht", "payable",
    ]);
  });

  it("services: the customer's usual rate (3 %) is withheld on the services' share — 450.00 of 15,000.00 — and ยอดจ่าย is 15,600.00", () => {
    const services: PaperInvoiceIn = {
      ...NOTE,
      serviceBaseSatang: 1_500_000,
      lines: [{ lineType: "service", name: "ค่าติดตั้ง", qty: 1, unit: "งาน", unitPriceSatang: 1_500_000, discountSatang: 0 }],
    };
    const f = adjustmentPaperFigures(services, VALUES, 3);
    expect(f.rows.find((r) => r.key === "wht")!.amountSatang).toBe(45_000);
    expect(f.rows.find((r) => r.key === "payable")!.amountSatang).toBe(1_560_000);
    expect(f.whtSatang).toBe(45_000);
    expect(f.payableSatang).toBe(1_560_000);
    expect(f.groups[0].rows[0].whtText).toBe("3 %");
  });

  it("an inclusive-price note says so (allInclusive), as the invoice's paper does", () => {
    const inclusive: PaperInvoiceIn = { ...NOTE, priceMode: "inclusive", lines: [{ ...NOTE.lines[0], unitPriceSatang: 1_605_000 }] };
    expect(adjustmentPaperFigures(inclusive, VALUES, 0).allInclusive).toBe(true);
    expect(adjustmentPaperFigures(NOTE, VALUES, 0).allInclusive).toBe(false);
  });

  it("the items are the note's own (one group, one row)", () => {
    const f = adjustmentPaperFigures(NOTE, VALUES, 0);
    expect(f.groups).toHaveLength(1);
    expect(f.groups[0].rows.map((r) => [r.number, r.name, r.valueSatang])).toEqual([[1, "เครื่อง Thickness", 1_500_000]]);
  });
});

describe("adjustmentPaperFigures — the three values are taken as the caller gives them (the debit note's is original + difference)", () => {
  it("nothing is worked out from them: a correct value ABOVE the original shows as it is", () => {
    const f = adjustmentPaperFigures(NOTE, { originalSatang: 10_000_000, correctSatang: 11_500_000, differenceSatang: 1_500_000 }, 0);
    expect(f.rows.slice(0, 3).map((r) => [r.key, r.amountSatang])).toEqual([
      ["original", 10_000_000],
      ["correct", 11_500_000],
      ["difference", 1_500_000],
    ]);
  });

  it("they do not touch the totals below: the figures are the note's, whatever the values say", () => {
    const a = adjustmentPaperFigures(NOTE, VALUES, 0);
    const b = adjustmentPaperFigures(NOTE, { originalSatang: 1, correctSatang: 2, differenceSatang: 3 }, 0);
    expect(b.rows.slice(4)).toEqual(a.rows.slice(4));
    expect(b.grandTotalSatang).toBe(a.grandTotalSatang);
  });

  it("does not change the note it is given", () => {
    const copy = JSON.parse(JSON.stringify(NOTE));
    adjustmentPaperFigures(NOTE, VALUES, 3);
    expect(NOTE).toEqual(copy);
  });
});
