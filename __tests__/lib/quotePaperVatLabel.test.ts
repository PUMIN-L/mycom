/**
 * The quotation paper's VAT row says the rate it charged (the owner, 2026-12-15: "ภาษีมูลค่าเพิ่ม 7%"). The "7" is NOT typed in the
 * paper: it is worked out from `VAT_RATE` in app/lib/quotationTotals.ts — the very constant the arithmetic multiplies by — so the
 * label and the figure beside it can never disagree. This file moves that constant (the mock below) and watches the label follow.
 * A plain `VAT_RATE * 100` would print 7.000000000000001 for 0.07, so the number is rounded before it is written.
 */
import { describe, it, expect, afterEach, vi } from "vitest";

const rate = vi.hoisted(() => ({ value: 0.07 }));
vi.mock("@/app/lib/quotationTotals", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/app/lib/quotationTotals")>();
  return {
    ...actual,
    get VAT_RATE() {
      return rate.value;
    },
  };
});

import { quotePaperParts } from "@/app/quotation/quotePaper";
import type { QuoteState } from "@/app/quotation/quoteTypes";

const quote = (over: Partial<QuoteState> = {}): QuoteState => ({
  id: "q1",
  docNo: "QT1",
  docDate: "2026-12-07",
  validDays: 30,
  creditDays: 15,
  sellerName: "",
  sellerPhone: "",
  sellerEmail: "",
  companyPhone: "",
  companyEmail: "",
  companyTaxId: "",
  customerContact: "คุณสมใจ",
  customerCompany: "",
  customerAddress: "",
  customerPhone: "",
  customerEmail: "",
  items: [{ id: "i1", name: "เครื่องชั่ง", description: "", imageUrl: "", imageUploaded: false, qty: 1, unit: "เครื่อง", unitPrice: 1000 }],
  discount: 0,
  discountType: "amount",
  vatEnabled: true,
  totalsVersion: 2,
  conditions: [],
  note: "",
  ...over,
});

const vatLabel = (q: QuoteState) => quotePaperParts(q).figures.rows.find((r) => r.key === "vat")!.label;

afterEach(() => {
  rate.value = 0.07;
});

describe("the VAT row's rate is built from VAT_RATE, not typed", () => {
  it.each([
    [0.07, "ภาษีมูลค่าเพิ่ม 7%"],
    [0.1, "ภาษีมูลค่าเพิ่ม 10%"],
    [0.075, "ภาษีมูลค่าเพิ่ม 7.5%"],
    [0.05, "ภาษีมูลค่าเพิ่ม 5%"],
    [0.15, "ภาษีมูลค่าเพิ่ม 15%"],
  ])("a rate of %s reads %s", (value, label) => {
    rate.value = value;
    expect(vatLabel(quote())).toBe(label);
  });

  it("no floating-point tail ever reaches the paper (0.07 × 100 is 7.000000000000001 in JavaScript)", () => {
    expect(0.07 * 100).not.toBe(7);
    rate.value = 0.07;
    expect(vatLabel(quote())).not.toMatch(/\d\.\d{3,}/);
  });

  it("VAT off: no rate at all, whatever the constant is", () => {
    rate.value = 0.1;
    expect(vatLabel(quote({ vatEnabled: false }))).toBe("ภาษีมูลค่าเพิ่ม");
  });
});
