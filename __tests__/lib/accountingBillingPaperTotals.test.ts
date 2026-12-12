// @vitest-environment node
/**
 * The money on the billing note's paper (lib/accounting/billingPaperTotals.ts) —
 * pure. The table is the ITEMS of the billed invoices; the totals must
 * reconcile to the satang and mirror the invoice's own arithmetic (VAT added
 * on the base for exclusive prices, taken out of inclusive ones). Every figure
 * is worked out by hand.
 */
import { describe, it, expect } from "vitest";
import { billingPaperFigures, paperDebitedSatang, type PaperInvoiceIn, type PaperLineIn } from "@/app/lib/accounting/billingPaperTotals";
import { computeTotals, lineAmountSatang } from "@/app/lib/accounting/money";
import { suggestedBillingWhtSatang, type BilledInvoice } from "@/app/lib/accounting/billingRules";

const goods = (name: string, qty: number, unitPriceSatang: number, discountSatang = 0): PaperLineIn => ({ lineType: "goods", name, qty, unit: "ชิ้น", unitPriceSatang, discountSatang });
const service = (name: string, qty: number, unitPriceSatang: number, discountSatang = 0): PaperLineIn => ({ lineType: "service", name, qty, unit: "งาน", unitPriceSatang, discountSatang });

/**
 * An invoice as the paper takes it, its figures from the invoice's own
 * computation (computeTotals) — so a case is a consistent invoice. `paidBefore`:
 * what had been received when the note was made (it is billed for the rest).
 */
function invoice(
  id: string,
  lines: PaperLineIn[],
  o: { priceMode?: "exclusive" | "inclusive"; vatRate?: number; discount?: number; deposit?: number; credited?: number; debited?: number; paidBefore?: number; billed?: number; serviceBase?: number } = {}
): PaperInvoiceIn {
  const priceMode = o.priceMode ?? "exclusive";
  const vatRate = o.vatRate ?? 7;
  const t = computeTotals({ lines, discountSatang: o.discount ?? 0, depositSatang: o.deposit ?? 0, priceMode, vatRate });
  const credited = o.credited ?? 0;
  // `debited` left out = the figure absent altogether (an invoice from before v64), not 0.
  const debited = o.debited ?? 0;
  const serviceBase = o.serviceBase ?? lines.filter((l) => l.lineType === "service").reduce((s, l) => s + lineAmountSatang(l), 0);
  return {
    id,
    docNo: `INV2026120${id}`,
    issueDate: "2026-12-01",
    priceMode,
    vatRate,
    discountSatang: t.discountSatang,
    depositSatang: t.depositSatang,
    vatBaseSatang: t.vatBaseSatang,
    vatSatang: t.vatSatang,
    totalSatang: t.totalSatang,
    creditedSatang: credited,
    ...(o.debited !== undefined ? { debitedSatang: o.debited } : {}),
    billedSatang: o.billed ?? t.totalSatang - credited + debited - (o.paidBefore ?? 0),
    serviceBaseSatang: serviceBase,
    lines: lines.map((l) => ({ ...l })),
  };
}
const amounts = (rows: { key: string; amountSatang: number }[]) => Object.fromEntries(rows.map((r) => [r.key, r.amountSatang]));
const labels = (rows: { label: string }[]) => rows.map((r) => r.label);

describe("the sample: one invoice, one line, 15,000.00 + 7% VAT, no withholding", () => {
  const f = billingPaperFigures([invoice("1", [goods("เครื่อง Thickness 0.001 ความละเอียด", 1, 1_500_000)])], 0);

  it("totals: รวมเป็นเงิน … ยอดจ่าย, in the sample's order, nothing else", () => {
    expect(labels(f.rows)).toEqual([
      "รวมเป็นเงิน", "มูลค่าที่ไม่มี/ยกเว้นภาษี", "มูลค่าที่คำนวณภาษี", "ภาษีมูลค่าเพิ่ม", "จำนวนเงินรวมทั้งสิ้น", "หักภาษี ณ ที่จ่ายทั้งสิ้น", "ยอดจ่าย",
    ]);
    expect(f.rows.map((r) => r.amountSatang)).toEqual([1_500_000, 0, 1_500_000, 105_000, 1_605_000, 0, 1_605_000]);
    expect(f.grandTotalSatang).toBe(1_605_000);
    expect(f.payableSatang).toBe(1_605_000);
  });

  it("the item row: 7 % tax and ไม่หัก (not a service)", () => {
    expect(f.groups).toHaveLength(1);
    expect(f.groups[0]).toMatchObject({ invoiceId: "1", docNo: "INV20261201" });
    expect(f.groups[0].rows).toEqual([
      { number: 1, name: "เครื่อง Thickness 0.001 ความละเอียด", qty: 1, unit: "ชิ้น", unitPriceSatang: 1_500_000, discountSatang: 0, vatText: "7 %", whtText: "ไม่หัก", valueSatang: 1_500_000 },
    ]);
  });
});

describe("withholding (หัก ณ ที่จ่าย)", () => {
  it("a service line at 3 %: the column says so, and 3 % of the services before VAT comes off — goods are never withheld", () => {
    // services 10,000.00 + goods 2,000.00, 7 %: base 12,000.00, VAT 840.00, total 12,840.00; services 10,000.00
    const f = billingPaperFigures([invoice("1", [service("ติดตั้ง", 1, 1_000_000), goods("ปั๊ม", 1, 200_000)])], 3);
    expect(f.groups[0].rows.map((r) => r.whtText)).toEqual(["3 %", "ไม่หัก"]);
    expect(f.whtSatang).toBe(30_000);
    expect(amounts(f.rows)).toMatchObject({ grand: 1_284_000, wht: 30_000, payable: 1_254_000 });
  });

  it("no rate, no withholding — a service line says ไม่หัก", () => {
    const f = billingPaperFigures([invoice("1", [service("ติดตั้ง", 1, 1_000_000)])], 0);
    expect(f.groups[0].rows[0].whtText).toBe("ไม่หัก");
    expect(f.whtSatang).toBe(0);
  });

  it("a rate with decimals prints as typed", () => {
    expect(billingPaperFigures([invoice("1", [service("ติดตั้ง", 1, 1_000_000)])], 1.5).groups[0].rows[0].whtText).toBe("1.5 %");
  });

  it("is worked out on the BILLED share of the services (a part-paid invoice): half-up, as the payment dialog suggests", () => {
    // 1,070.00 services, 535.00 already paid when billed → billed 535.00 → 3% of half of the 1,000.00 = 15.00
    const f = billingPaperFigures([invoice("1", [service("ติดตั้ง", 1, 100_000)], { paidBefore: 53_500 })], 3);
    expect(f.whtSatang).toBe(1_500);
    expect(f.payableSatang).toBe(53_500 - 1_500);
  });

  it("rounds each invoice half-up, then adds — as the payment dialog's suggestion does", () => {
    // Two invoices of ฿1.50 services, no VAT: 3 % of 150 satang = 4.5 → 5 each (half up) → 10, not 9.
    const a = invoice("1", [service("ก", 1, 150)], { vatRate: 0 });
    const b = invoice("2", [service("ข", 1, 150)], { vatRate: 0 });
    const f = billingPaperFigures([a, b], 3);
    expect(f.whtSatang).toBe(10);
    const asBilled = [a, b].map((i): BilledInvoice => ({ id: i.id, totalSatang: i.totalSatang, vatSatang: i.vatSatang, paidSatang: 0, vatPaidSatang: 0, serviceBaseSatang: i.serviceBaseSatang, receiptIsTaxInvoice: true }));
    expect(f.whtSatang).toBe(suggestedBillingWhtSatang(asBilled, 300, 3));
  });
});

// ── A note of typed items: each line has its own rate (owner, 2026-12-08: "หักภาษี ณ ที่จ่าย — เลือก % ทีละรายการ") ──
describe("withholding chosen line by line (an invoice with lineWht)", () => {
  /** A line with a rate of its own — goods and services alike. */
  const at = (line: PaperLineIn, whtPercent: number | null | undefined): PaperLineIn => ({ ...line, whtPercent });
  /** A note of typed items as the page sends it: its lines carry their rates, and it says so. */
  const own = (lines: PaperLineIn[], o: Parameters<typeof invoice>[2] = {}): PaperInvoiceIn => ({ ...invoice("1", lines, o), lineWht: true });

  it("each row says its own rate — ไม่หัก, '3 %', '1.5 %' — whether it is goods or a service", () => {
    const f = billingPaperFigures([own([at(goods("เครื่อง", 1, 200_000), 0), at(service("ติดตั้ง", 1, 100_000), 3), at(goods("อะไหล่", 1, 40_000), 1.5)])], 0);
    expect(f.groups[0].rows.map((r) => r.whtText)).toEqual(["ไม่หัก", "3 %", "1.5 %"]);
  });

  it("the total is each line's rate on its share of the base — a GOODS line withheld too: 3 % of 1,000.00 + 1.5 % of 400.00 = 36.00", () => {
    // 2,000.00 @0 + 1,000.00 @3 + 400.00 @1.5 = 3,400.00 + VAT 238.00 = 3,638.00
    const f = billingPaperFigures([own([at(goods("เครื่อง", 1, 200_000), 0), at(service("ติดตั้ง", 1, 100_000), 3), at(goods("อะไหล่", 1, 40_000), 1.5)])], 0);
    expect(f.whtSatang).toBe(3_000 + 600);
    expect(amounts(f.rows)).toMatchObject({ grand: 363_800, wht: 3_600, payable: 360_200 });
    expect(f.payableSatang).toBe(363_800 - 3_600);
  });

  it("the customer's usual rate is NOT used for it — whatever the argument, a service line chosen ไม่หัก is ไม่หัก", () => {
    const lines = [at(service("ติดตั้ง", 1, 100_000), 0), at(goods("ปั๊ม", 1, 100_000), 5)];
    for (const customerRate of [0, 3, 15]) {
      const f = billingPaperFigures([own(lines)], customerRate);
      expect(f.groups[0].rows.map((r) => r.whtText)).toEqual(["ไม่หัก", "5 %"]);
      expect(f.whtSatang).toBe(5_000);
    }
  });

  it("a line with no rate of its own (null, or absent) counts as ไม่หัก", () => {
    const f = billingPaperFigures([own([at(service("ติดตั้ง", 1, 100_000), null), service("อื่น", 1, 100_000)])], 3);
    expect(f.groups[0].rows.map((r) => r.whtText)).toEqual(["ไม่หัก", "ไม่หัก"]);
    expect(f.whtSatang).toBe(0);
  });

  it("a bill discount shrinks each line's share of the base before the rate applies", () => {
    // 1,000.00 @3 + 1,000.00 @5, bill discount 200.00 → base 1,800.00, VAT 126.00, total 1,926.00 → 27.00 + 45.00
    const f = billingPaperFigures([own([at(goods("ก", 1, 100_000), 3), at(goods("ข", 1, 100_000), 5)], { discount: 20_000 })], 0);
    expect(f.whtSatang).toBe(2_700 + 4_500);
    expect(f.payableSatang).toBe(192_600 - 7_200);
  });

  it("prices that include VAT: the rate applies to the base with the VAT taken out", () => {
    // 1,070.00 incl. 7 % → base 1,000.00 → 3 % = 30.00
    const f = billingPaperFigures([own([at(goods("ปั๊ม", 1, 107_000), 3)], { priceMode: "inclusive" })], 0);
    expect(f.whtSatang).toBe(3_000);
    expect(f.payableSatang).toBe(107_000 - 3_000);
  });

  it("rates are worked out per RATE, half up — as the editor shows them: two lines @3 of 1.50 each → 0.09", () => {
    const f = billingPaperFigures([own([at(service("ก", 1, 150), 3), at(service("ข", 1, 150), 3)], { vatRate: 0 })], 0);
    expect(f.whtSatang).toBe(9);
  });

  it("the same lines WITHOUT lineWht are worked out as ever — the customer's rate on the services, goods ไม่หัก — whatever rates the lines carry", () => {
    const lines = [at(service("ติดตั้ง", 1, 1_000_000), 0), at(goods("ปั๊ม", 1, 200_000), 5)];
    const f = billingPaperFigures([invoice("1", lines)], 3);
    expect(f.groups[0].rows.map((r) => r.whtText)).toEqual(["3 %", "ไม่หัก"]);
    expect(f.whtSatang).toBe(30_000);
    expect(billingPaperFigures([{ ...invoice("1", lines), lineWht: false }], 3).whtSatang).toBe(30_000);
  });

  it("in a note of invoices and a typed one together, each is worked out by its own rule", () => {
    const typed = own([at(goods("ก", 1, 100_000), 5)]);
    const bill = { ...invoice("2", [service("ข", 1, 100_000)]), id: "2" };
    const f = billingPaperFigures([typed, bill], 3);
    expect(f.groups[0].rows[0].whtText).toBe("5 %");
    expect(f.groups[1].rows[0].whtText).toBe("3 %");
    expect(f.whtSatang).toBe(5_000 + 3_000);
  });

  it("it reconciles: the last row is what was billed less the withholding; nothing negative (100 random notes)", () => {
    let seed = 20261208;
    const next = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = (n: number) => Math.floor(next() * n);
    for (let n = 0; n < 100; n++) {
      const lines = Array.from({ length: 1 + pick(4) }, (_, j) => at((pick(2) ? goods : service)(`รายการ ${j}`, 1 + pick(5), 100 + pick(900_000)), [0, 1, 1.5, 2, 3, 5][pick(6)]));
      const subtotal = lines.reduce((s, l) => s + lineAmountSatang(l), 0);
      const inv = own(lines, { priceMode: pick(2) ? "inclusive" : "exclusive", vatRate: [0, 7][pick(2)], discount: pick(3) === 0 ? pick(Math.max(1, Math.floor(subtotal / 4))) : 0 });
      const f = billingPaperFigures([inv], [0, 3][pick(2)]);
      expect(f.payableSatang).toBe(inv.billedSatang - f.whtSatang);
      expect(f.whtSatang).toBeGreaterThanOrEqual(0);
      expect(f.whtSatang).toBeLessThanOrEqual(Math.round((inv.vatBaseSatang * 5) / 100) + lines.length);
      expect(f.rows.every((row) => row.amountSatang >= 0)).toBe(true);
    }
  });
});

describe("discounts, deposit — the rows the invoice's own paper has, only when there is one", () => {
  it("a line's discount is in its value; the bill's discount and the deposit are rows, and the rows chain to the taxable value", () => {
    // 2 × 5,000.00 less 500.00 = 9,500.00 · 1 × 1,000.00 → 10,500.00 · bill discount 500.00 · deposit 2,000.00
    // base 8,000.00 · VAT 560.00 · total 8,560.00
    const f = billingPaperFigures([invoice("1", [goods("เครื่อง", 2, 500_000, 50_000), goods("อะไหล่", 1, 100_000)], { discount: 50_000, deposit: 200_000 })], 0);
    expect(f.groups[0].rows.map((r) => [r.discountSatang, r.valueSatang])).toEqual([[50_000, 950_000], [0, 100_000]]);
    expect(labels(f.rows)).toEqual([
      "รวมเป็นเงิน", "หักส่วนลด", "หักเงินมัดจำ", "มูลค่าที่ไม่มี/ยกเว้นภาษี", "มูลค่าที่คำนวณภาษี", "ภาษีมูลค่าเพิ่ม", "จำนวนเงินรวมทั้งสิ้น", "หักภาษี ณ ที่จ่ายทั้งสิ้น", "ยอดจ่าย",
    ]);
    expect(amounts(f.rows)).toMatchObject({ subtotal: 1_050_000, discount: 50_000, deposit: 200_000, exempt: 0, taxable: 800_000, vat: 56_000, grand: 856_000, payable: 856_000 });
    expect(f.subtotalSatang - f.discountSatang - f.depositSatang).toBe(f.taxableSatang);
  });
});

describe("inclusive prices (the amounts hold the VAT) — as the invoice's paper does", () => {
  it("รวมเป็นเงิน is as priced, with the VAT in it; the VAT is shown taken out", () => {
    // 1,070.00 incl. 7 % → base 1,000.00, VAT 70.00
    const f = billingPaperFigures([invoice("1", [goods("ปั๊ม", 1, 107_000)], { priceMode: "inclusive" })], 0);
    expect(amounts(f.rows)).toMatchObject({ subtotal: 107_000, exempt: 0, taxable: 100_000, vat: 7_000, grand: 107_000, payable: 107_000 });
    expect(f.allInclusive).toBe(true);
    expect(f.groups[0].inclusive).toBe(true);
  });

  it("the deposit comes off WITH its VAT, so the rows add up to the total", () => {
    // 1,070.00 incl. · deposit 100.00 before VAT = 107.00 with it → 963.00 = base 900.00 + VAT 63.00
    const f = billingPaperFigures([invoice("1", [goods("ปั๊ม", 1, 107_000)], { priceMode: "inclusive", deposit: 10_000 })], 0);
    expect(f.rows.find((r) => r.key === "deposit")).toEqual({ key: "deposit", label: "หักเงินมัดจำ (รวม VAT)", amountSatang: 10_700 });
    expect(amounts(f.rows)).toMatchObject({ subtotal: 107_000, taxable: 90_000, vat: 6_300, grand: 96_300 });
    expect(f.subtotalSatang - f.depositSatang).toBe(f.grandTotalSatang);
  });

  it("a mix of inclusive and exclusive invoices says which is which, not one sentence for all", () => {
    const f = billingPaperFigures([invoice("1", [goods("ก", 1, 107_000)], { priceMode: "inclusive" }), invoice("2", [goods("ข", 1, 100_000)])], 0);
    expect(f.allInclusive).toBe(false);
    expect(f.groups.map((g) => g.inclusive)).toEqual([true, false]);
    expect(f.grandTotalSatang).toBe(107_000 + 107_000);
  });
});

describe("what is not simply owed: credit notes and what was paid before", () => {
  it("a credit note is a row (หักลดหนี้), taken off the total", () => {
    const f = billingPaperFigures([invoice("1", [goods("ก", 1, 100_000)], { credited: 26_750 })], 0);
    expect(amounts(f.rows)).toMatchObject({ grand: 107_000, credited: 26_750, payable: 80_250 });
    expect(f.rows.some((r) => r.key === "earlier")).toBe(false);
  });

  it("what was paid before the note is a row (หักรับชำระแล้ว): the invoice's total less what it was billed for", () => {
    const f = billingPaperFigures([invoice("1", [goods("ก", 1, 100_000)], { paidBefore: 53_500 })], 0);
    expect(amounts(f.rows)).toMatchObject({ grand: 107_000, earlier: 53_500, payable: 53_500 });
    expect(labels(f.rows)).toContain("หักรับชำระแล้ว");
  });

  it("both at once, with withholding — and the last row is exactly what the note billed, less the withholding", () => {
    // services 1,000.00 (total 1,070.00) · credit note 107.00 · paid 321.00 before → billed 642.00 · 3 % of 642/963 of 900.00… worked below
    const inv = invoice("1", [service("ก", 1, 100_000)], { credited: 10_700, paidBefore: 32_100 });
    expect(inv.billedSatang).toBe(107_000 - 10_700 - 32_100);
    const f = billingPaperFigures([inv], 3);
    // net 963.00, service base stays 1,000.00 here (the caller shrinks it); 3 % × 642.00/963.00 × 1,000.00 = 20.00 (rounded half up at the satang)
    expect(f.whtSatang).toBe(Math.round((64_200 * 100_000 * 3) / (96_300 * 100)));
    expect(f.payableSatang).toBe(64_200 - f.whtSatang);
    expect(amounts(f.rows)).toMatchObject({ grand: 107_000, credited: 10_700, earlier: 32_100 });
  });

  it("a credit note made AFTER the note was billed: the paper shows what is owed now, not a stale larger amount", () => {
    // billed 1,070.00, then a credit note of 267.50 → net 802.50 → payable 802.50 (never a negative row)
    const inv = invoice("1", [goods("ก", 1, 100_000)], { credited: 26_750, billed: 107_000 });
    const f = billingPaperFigures([inv], 0);
    expect(f.payableSatang).toBe(80_250);
    expect(f.rows.some((r) => r.key === "earlier")).toBe(false);
    expect(f.rows.every((r) => r.amountSatang >= 0)).toBe(true);
  });
});

// v64 — the debit note adds to the ORIGINAL invoice (the owner, 2026-12-11): what it owes becomes total − credited + debited.
describe("a debit note (บวกเพิ่มหนี้): what an invoice's debit notes added", () => {
  it("is a row of its own, after หักลดหนี้ and before หักรับชำระแล้ว", () => {
    // 1,070.00 · credit note 267.50 · debit note 535.00 · 321.00 received before the note → net 1,337.50, billed 1,016.50
    const inv = invoice("1", [goods("ก", 1, 100_000)], { credited: 26_750, debited: 53_500, paidBefore: 32_100 });
    expect(inv.billedSatang).toBe(107_000 - 26_750 + 53_500 - 32_100);
    const f = billingPaperFigures([inv], 0);
    expect(labels(f.rows)).toEqual([
      "รวมเป็นเงิน", "มูลค่าที่ไม่มี/ยกเว้นภาษี", "มูลค่าที่คำนวณภาษี", "ภาษีมูลค่าเพิ่ม", "จำนวนเงินรวมทั้งสิ้น",
      "หักลดหนี้", "บวกเพิ่มหนี้", "หักรับชำระแล้ว", "หักภาษี ณ ที่จ่ายทั้งสิ้น", "ยอดจ่าย",
    ]);
    expect(f.rows.find((r) => r.key === "debited")).toEqual({ key: "debited", label: "บวกเพิ่มหนี้", amountSatang: 53_500 });
    expect(amounts(f.rows)).toMatchObject({ grand: 107_000, credited: 26_750, debited: 53_500, earlier: 32_100, payable: 101_650 });
    expect(f.debitedSatang).toBe(53_500);
  });

  it("with no credit note, it follows the grand total directly", () => {
    const f = billingPaperFigures([invoice("1", [goods("ก", 1, 100_000)], { debited: 53_500 })], 0);
    expect(labels(f.rows).slice(-4)).toEqual(["จำนวนเงินรวมทั้งสิ้น", "บวกเพิ่มหนี้", "หักภาษี ณ ที่จ่ายทั้งสิ้น", "ยอดจ่าย"]);
    // Nothing was paid before, so the note asks for the invoice and its debit note together.
    expect(f.payableSatang).toBe(107_000 + 53_500);
    expect(f.rows.some((r) => r.key === "earlier")).toBe(false);
  });

  it("earlier and payable add up: the grand total, less credit notes, plus debit notes, less what was paid before, less the withholding", () => {
    const inv = invoice("1", [service("ติดตั้ง", 1, 100_000)], { credited: 10_700, debited: 21_400, paidBefore: 32_100 });
    const f = billingPaperFigures([inv], 3);
    expect(f.earlierSatang).toBe(32_100);
    expect(f.grandTotalSatang - f.creditedSatang + f.debitedSatang - f.earlierSatang - f.whtSatang).toBe(f.payableSatang);
    expect(f.payableSatang).toBe(inv.billedSatang - f.whtSatang);
    expect(inv.billedSatang).toBe(107_000 - 10_700 + 21_400 - 32_100);
  });

  it("an invoice that had been paid in full is billed for its debit note alone", () => {
    // 1,070.00 paid, then a debit note of 535.00: the note asks for the 535.00.
    const inv = invoice("1", [goods("ก", 1, 100_000)], { debited: 53_500, paidBefore: 107_000 });
    const f = billingPaperFigures([inv], 0);
    expect(amounts(f.rows)).toMatchObject({ grand: 107_000, debited: 53_500, earlier: 107_000, payable: 53_500 });
  });

  it("no row when debited is 0 or absent — the rows are exactly what they were", () => {
    const absent = invoice("1", [goods("ก", 1, 100_000)], { credited: 26_750 });
    expect(absent).not.toHaveProperty("debitedSatang");
    const zero = invoice("1", [goods("ก", 1, 100_000)], { credited: 26_750, debited: 0 });
    expect(zero.debitedSatang).toBe(0);
    for (const inv of [absent, zero]) {
      const f = billingPaperFigures([inv], 0);
      expect(f.rows.some((r) => r.key === "debited")).toBe(false);
      expect(labels(f.rows)).not.toContain("บวกเพิ่มหนี้");
      expect(f.debitedSatang).toBe(0);
      expect(amounts(f.rows)).toMatchObject({ grand: 107_000, credited: 26_750, payable: 80_250 });
    }
    expect(billingPaperFigures([absent], 0).rows).toEqual(billingPaperFigures([zero], 0).rows);
  });

  it("several invoices: the row is the sum of their debit notes — and only the invoices that have one add to it", () => {
    const A = invoice("1", [goods("เครื่อง A", 1, 100_000)], { debited: 53_500 });
    const B = invoice("2", [goods("เครื่อง B", 1, 50_000)]);
    const C = invoice("3", [goods("เครื่อง C", 1, 20_000)], { debited: 10_700 });
    const f = billingPaperFigures([A, B, C], 0);
    expect(f.debitedSatang).toBe(53_500 + 10_700);
    expect(amounts(f.rows).debited).toBe(53_500 + 10_700);
    expect(f.payableSatang).toBe(107_000 + 53_500 + 53_500 + 10_700 + 21_400);
  });

  it("the grand total and the VAT rows are still the invoices' OWN figures — a debit note is not folded into them", () => {
    const f = billingPaperFigures([invoice("1", [goods("ก", 1, 100_000)], { debited: 53_500 })], 0);
    expect(amounts(f.rows)).toMatchObject({ subtotal: 100_000, taxable: 100_000, vat: 7_000, grand: 107_000 });
  });

  it("the withholding is worked out on the net with the debit note in it", () => {
    // services 1,000.00 (+ VAT = 1,070.00), debit note 535.00 → net 1,605.00, nothing paid → billed 1,605.00.
    // The caller's service base already includes the debit note's share here (1,500.00): 3 % of it = 45.00.
    const inv = { ...invoice("1", [service("ติดตั้ง", 1, 100_000)], { debited: 53_500 }), serviceBaseSatang: 150_000 };
    expect(inv.billedSatang).toBe(160_500);
    const f = billingPaperFigures([inv], 3);
    expect(f.whtSatang).toBe(4_500);
    expect(f.payableSatang).toBe(160_500 - 4_500);
  });

  it("200 random notes with credit and debit notes: every row chains to the payable figure, none negative", () => {
    let seed = 20261211;
    const next = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = (n: number) => Math.floor(next() * n);
    for (let n = 0; n < 200; n++) {
      const invoices: PaperInvoiceIn[] = Array.from({ length: 1 + pick(3) }, (_, k) => {
        const lines = Array.from({ length: 1 + pick(3) }, (_, j) => (pick(2) ? goods : service)(`รายการ ${k}-${j}`, 1 + pick(5), 100 + pick(900_000)));
        const base = invoice(String(k + 1), lines, { priceMode: pick(2) ? "inclusive" : "exclusive", vatRate: [0, 7][pick(2)] });
        const credited = pick(3) === 0 ? pick(Math.max(1, Math.floor(base.totalSatang / 3))) : 0;
        const debited = pick(2) === 0 ? pick(Math.max(1, Math.floor(base.totalSatang / 2))) : 0;
        const net = base.totalSatang - credited + debited;
        const paidBefore = pick(3) === 0 ? pick(Math.max(1, Math.floor(net / 2))) : 0;
        return { ...base, creditedSatang: credited, ...(debited > 0 || pick(2) ? { debitedSatang: debited } : {}), billedSatang: net - paidBefore };
      });
      const f = billingPaperFigures(invoices, [0, 3][pick(2)]);
      const billed = invoices.reduce((s, i) => s + i.billedSatang, 0);
      expect(f.payableSatang).toBe(billed - f.whtSatang);
      expect(f.grandTotalSatang - f.creditedSatang + f.debitedSatang - f.earlierSatang - f.whtSatang).toBe(f.payableSatang);
      expect(f.debitedSatang).toBe(invoices.reduce((s, i) => s + (i.debitedSatang ?? 0), 0));
      expect(f.rows.at(-1)).toMatchObject({ key: "payable", amountSatang: f.payableSatang });
      expect(f.rows.every((row) => row.amountSatang >= 0)).toBe(true);
      expect(f.rows.some((r) => r.key === "debited")).toBe(f.debitedSatang > 0);
    }
  });
});

// v64, step 3.2b — a debit note issued AFTER the note was made must not be printed as "บวกเพิ่มหนี้" and then taken straight
// off again as "หักรับชำระแล้ว": that is money nobody ever received. The paper shows the debit notes that existed when the
// note was made (or more, when it billed more than the invoice came to without them) — `paperDebitedSatang`.
describe("paperDebitedSatang — the debit notes the paper shows", () => {
  // The worked cases: an invoice of 1,000.00, nothing credited, ONE debit note of 100.00.
  const BASE = { totalSatang: 100_000, creditedSatang: 0, debitedSatang: 10_000 };

  it("case 1: the note was made before the debit note, 500.00 was paid earlier, it billed 500.00 → shows nothing", () => {
    expect(paperDebitedSatang({ ...BASE, debitedBeforeSatang: 0, billedSatang: 50_000 })).toBe(0);
  });

  it("case 2: the note was made after the debit note, billed 1,100.00 → shows the 100.00", () => {
    expect(paperDebitedSatang({ ...BASE, debitedBeforeSatang: 10_000, billedSatang: 110_000 })).toBe(10_000);
  });

  it("case 3: the note was made before the debit note, nothing paid, billed 1,000.00 → shows nothing", () => {
    expect(paperDebitedSatang({ ...BASE, debitedBeforeSatang: 0, billedSatang: 100_000 })).toBe(0);
  });

  it("case 4: the invoice was put on the note by an EDIT after the debit note, nothing paid, billed 1,100.00 → shows 100.00", () => {
    expect(paperDebitedSatang({ ...BASE, debitedBeforeSatang: 0, billedSatang: 110_000 })).toBe(10_000);
  });

  it("a credit note in the mix: what is billed is measured against total − credited", () => {
    const withCredit = { totalSatang: 100_000, creditedSatang: 20_000, debitedSatang: 10_000 };
    // Made before the debit note, nothing paid: it billed the 800.00 the invoice came to → shows nothing.
    expect(paperDebitedSatang({ ...withCredit, debitedBeforeSatang: 0, billedSatang: 80_000 })).toBe(0);
    // Made after the debit note: it billed 900.00 and the debit note existed → shows it.
    expect(paperDebitedSatang({ ...withCredit, debitedBeforeSatang: 10_000, billedSatang: 90_000 })).toBe(10_000);
    // Put on by an edit after the debit note: billed 900.00 against the 800.00 → the 100.00 is on the paper.
    expect(paperDebitedSatang({ ...withCredit, debitedBeforeSatang: 0, billedSatang: 90_000 })).toBe(10_000);
    // Partly: 850.00 billed = 50.00 more than the invoice came to → shows 50.00, not the whole 100.00.
    expect(paperDebitedSatang({ ...withCredit, debitedBeforeSatang: 0, billedSatang: 85_000 })).toBe(5_000);
  });

  it("two debit notes, one before the note and one after: shows the first, and what was billed beyond it", () => {
    const two = { totalSatang: 100_000, creditedSatang: 0, debitedSatang: 10_000 };
    expect(paperDebitedSatang({ ...two, debitedBeforeSatang: 6_000, billedSatang: 106_000 })).toBe(6_000);
    // It billed only 40.00 more than the invoice came to, less than the earlier debit note: the earlier one still shows.
    expect(paperDebitedSatang({ ...two, debitedBeforeSatang: 6_000, billedSatang: 104_000 })).toBe(6_000);
    // The earlier debit note was only 20.00, but the note billed 60.00 beyond the invoice: the paper never asks for less than that.
    expect(paperDebitedSatang({ ...two, debitedBeforeSatang: 2_000, billedSatang: 106_000 })).toBe(6_000);
  });

  it("never below 0 and never above everything that was debited", () => {
    // Nothing debited: nothing to show, whatever was billed.
    expect(paperDebitedSatang({ totalSatang: 100_000, creditedSatang: 0, debitedSatang: 0, debitedBeforeSatang: 0, billedSatang: 130_000 })).toBe(0);
    // A note billing far more than all the debit notes could add: capped at them.
    expect(paperDebitedSatang({ ...BASE, debitedBeforeSatang: 0, billedSatang: 900_000 })).toBe(10_000);
    // More issued "before" than there are now (one was voided since): capped at what is debited now.
    expect(paperDebitedSatang({ ...BASE, debitedBeforeSatang: 25_000, billedSatang: 110_000 })).toBe(10_000);
    // Garbage in (a negative sum, a note that billed nothing) is never a negative row.
    expect(paperDebitedSatang({ ...BASE, debitedBeforeSatang: -5_000, billedSatang: 0 })).toBe(0);
    expect(paperDebitedSatang({ ...BASE, debitedBeforeSatang: 0, billedSatang: 0 })).toBe(0);
  });

  it("200 random cases: in [0, debited]; never less than the earlier debit notes; and the paper never asks for less than was billed", () => {
    let seed = 20261212;
    const next = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = (n: number) => Math.floor(next() * n);
    for (let n = 0; n < 200; n++) {
      const totalSatang = 1_000 + pick(1_000_000);
      const creditedSatang = pick(3) === 0 ? pick(Math.floor(totalSatang / 2)) : 0;
      const debitedSatang = pick(4) === 0 ? 0 : 1 + pick(500_000);
      const debitedBeforeSatang = pick(3) === 0 ? 0 : pick(debitedSatang + 1);
      const owedWithout = totalSatang - creditedSatang;
      // What was billed: anywhere from nothing to the invoice with all its debit notes.
      const billedSatang = pick(owedWithout + debitedSatang + 1);
      const shown = paperDebitedSatang({ totalSatang, creditedSatang, debitedSatang, debitedBeforeSatang, billedSatang });
      expect(shown).toBeGreaterThanOrEqual(0);
      expect(shown).toBeLessThanOrEqual(debitedSatang);
      expect(shown).toBeGreaterThanOrEqual(Math.min(debitedBeforeSatang, debitedSatang));
      // The paper's net is never below what was billed (up to what the invoice owes in all).
      expect(owedWithout + shown).toBeGreaterThanOrEqual(Math.min(billedSatang, owedWithout + debitedSatang));
    }
  });
});

describe("the paper with a debit note issued after the note was made (worked case 1)", () => {
  // An invoice of 1,000.00 with no VAT, a debit note of 100.00 issued AFTER the note, 500.00 received before the note
  // → the note billed 500.00. The paper must say: 1,000.00 − 500.00 paid earlier = 500.00, with no debit-note row.
  const base = invoice("1", [goods("ก", 1, 100_000)], { vatRate: 0, paidBefore: 50_000 });
  const shown = paperDebitedSatang({ totalSatang: base.totalSatang, creditedSatang: 0, debitedSatang: 10_000, debitedBeforeSatang: 0, billedSatang: base.billedSatang });

  it("prints no บวกเพิ่มหนี้ row; หักรับชำระแล้ว is the 500.00 really received; the note asks for 500.00", () => {
    expect(base.totalSatang).toBe(100_000);
    expect(base.billedSatang).toBe(50_000);
    expect(shown).toBe(0);
    const f = billingPaperFigures([{ ...base, debitedSatang: shown }], 0);
    expect(f.rows.some((r) => r.key === "debited")).toBe(false);
    expect(labels(f.rows)).not.toContain("บวกเพิ่มหนี้");
    expect(amounts(f.rows)).toMatchObject({ grand: 100_000, earlier: 50_000, payable: 50_000 });
    expect(f.earlierSatang).toBe(50_000);
    expect(f.payableSatang).toBe(50_000);
    expect(f.grandTotalSatang - f.creditedSatang + f.debitedSatang - f.earlierSatang - f.whtSatang).toBe(f.payableSatang);
  });

  it("the paper printed with the invoice's CURRENT 100.00 would have taken the 100.00 off as 'received' — what this step stops", () => {
    // The old figure, for contrast: บวกเพิ่มหนี้ 100.00 and หักรับชำระแล้ว 600.00, though only 500.00 ever came in.
    const f = billingPaperFigures([{ ...base, debitedSatang: 10_000 }], 0);
    expect(amounts(f.rows)).toMatchObject({ debited: 10_000, earlier: 60_000 });
  });

  it("a note made AFTER the debit note (case 2) still prints the row and asks for the invoice and the debit note together", () => {
    const after = invoice("1", [goods("ก", 1, 100_000)], { vatRate: 0, debited: 10_000 });
    expect(after.billedSatang).toBe(110_000);
    const s = paperDebitedSatang({ totalSatang: after.totalSatang, creditedSatang: 0, debitedSatang: 10_000, debitedBeforeSatang: 10_000, billedSatang: after.billedSatang });
    const f = billingPaperFigures([{ ...after, debitedSatang: s }], 0);
    expect(amounts(f.rows)).toMatchObject({ debited: 10_000, payable: 110_000 });
    expect(f.rows.some((r) => r.key === "earlier")).toBe(false);
  });
});

describe("several invoices", () => {
  const A = invoice("1", [goods("เครื่อง A", 1, 100_000)]); // 1,070.00
  const B = invoice("2", [service("ติดตั้ง B", 1, 50_000)]); // 535.00, services 500.00
  const C = invoice("3", [goods("ยกเว้นภาษี", 1, 20_000)], { vatRate: 0 }); // 200.00, no VAT
  const f = billingPaperFigures([A, B, C], 3);

  it("one group per invoice in the note's order, the item numbers running on", () => {
    expect(f.groups.map((g) => g.docNo)).toEqual(["INV20261201", "INV20261202", "INV20261203"]);
    expect(f.groups.flatMap((g) => g.rows.map((r) => r.number))).toEqual([1, 2, 3]);
    expect(f.groups[2].rows[0].vatText).toBe("-");
  });

  it("an invoice without VAT goes to มูลค่าที่ไม่มี/ยกเว้นภาษี; the rest to มูลค่าที่คำนวณภาษี", () => {
    expect(amounts(f.rows)).toMatchObject({ subtotal: 100_000 + 50_000 + 20_000, exempt: 20_000, taxable: 150_000, vat: 10_500, grand: 107_000 + 53_500 + 20_000 });
  });

  it("the withholding is on the services only; the last row is the note's total less it", () => {
    expect(f.whtSatang).toBe(1_500);
    expect(f.payableSatang).toBe(107_000 + 53_500 + 20_000 - 1_500);
  });

  it("agrees with the figure the payment dialog suggests for paying the whole note", () => {
    const asBilled = [A, B, C].map((i): BilledInvoice => ({ id: i.id, totalSatang: i.totalSatang, vatSatang: i.vatSatang, paidSatang: 0, vatPaidSatang: 0, serviceBaseSatang: i.serviceBaseSatang, receiptIsTaxInvoice: true }));
    expect(f.whtSatang).toBe(suggestedBillingWhtSatang(asBilled, f.grandTotalSatang, 3));
  });
});

describe("it always reconciles to the satang", () => {
  // A small seeded generator: the same cases every run.
  function rng(seed: number) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  it("200 random notes: VAT split + exempt = the totals; every row chains; nothing negative", () => {
    const r = rng(20261207);
    const pick = (n: number) => Math.floor(r() * n);
    for (let n = 0; n < 200; n++) {
      const invoices: PaperInvoiceIn[] = Array.from({ length: 1 + pick(3) }, (_, k) => {
        const lines = Array.from({ length: 1 + pick(4) }, (_, j) => {
          const unit = 100 + pick(900_000);
          const qty = 1 + pick(5) + (pick(2) ? 0.5 : 0);
          const gross = Math.round(qty * unit);
          return (pick(2) ? goods : service)(`รายการ ${k}-${j}`, qty, unit, pick(3) === 0 ? pick(Math.max(1, gross)) : 0);
        });
        const subtotal = lines.reduce((s, l) => s + lineAmountSatang(l), 0);
        const priceMode = pick(2) ? "inclusive" : "exclusive";
        const vatRate = [0, 7, 7, 7.5][pick(4)];
        const discount = pick(3) === 0 ? pick(Math.max(1, Math.floor(subtotal / 4))) : 0;
        const deposit = pick(3) === 0 ? pick(Math.max(1, Math.floor(subtotal / 4))) : 0;
        const base = invoice(String(k + 1), lines, { priceMode, vatRate, discount, deposit });
        const credited = pick(3) === 0 ? pick(Math.max(1, Math.floor(base.totalSatang / 3))) : 0;
        const paidBefore = pick(3) === 0 ? pick(Math.max(1, Math.floor((base.totalSatang - credited) / 2))) : 0;
        return { ...base, creditedSatang: credited, billedSatang: base.totalSatang - credited - paidBefore };
      });
      const rate = [0, 1, 3, 5][pick(4)];
      const f = billingPaperFigures(invoices, rate);
      const total = invoices.reduce((s, i) => s + i.totalSatang, 0);
      const billed = invoices.reduce((s, i) => s + i.billedSatang, 0);
      expect(f.exemptSatang + f.taxableSatang + f.vatSatang).toBe(total);
      expect(f.grandTotalSatang).toBe(total);
      expect(f.payableSatang).toBe(billed - f.whtSatang);
      expect(f.grandTotalSatang - f.creditedSatang - f.earlierSatang - f.whtSatang).toBe(f.payableSatang);
      // The rows are the figures, and none is negative.
      expect(f.rows.at(-1)).toMatchObject({ key: "payable", amountSatang: f.payableSatang });
      expect(f.rows.every((row) => row.amountSatang >= 0)).toBe(true);
      // Exclusive-only notes: the printed rows chain to the taxable value.
      if (invoices.every((i) => i.priceMode === "exclusive")) {
        expect(f.subtotalSatang - f.discountSatang - f.depositSatang).toBe(f.exemptSatang + f.taxableSatang);
      }
    }
  });
});

describe("an invoice without lines (nothing to list)", () => {
  it("still counts — its figures are in the totals — and prints no rows under its heading", () => {
    const f = billingPaperFigures([{ ...invoice("1", [goods("ก", 1, 100_000)]), lines: [] }], 0);
    expect(f.groups[0].rows).toEqual([]);
    expect(f.grandTotalSatang).toBe(107_000);
    // รวมเป็นเงิน falls back to what the invoice itself says it comes to before its discounts.
    expect(f.subtotalSatang).toBe(100_000);
  });

  it("no invoices at all: all zero", () => {
    const f = billingPaperFigures([], 3);
    expect(f.groups).toEqual([]);
    expect(f.payableSatang).toBe(0);
    expect(f.rows.at(-1)).toMatchObject({ key: "payable", amountSatang: 0 });
  });
});

// The invoice's own paper (the owner's FlowAccount invoice sample) prints lines under an item's name — its serial numbers.
describe("an item's detail lines", () => {
  it("are passed through to its row, in order; an item with none has no detailLines at all", () => {
    const withDetail: PaperLineIn = { ...goods("เครื่อง Thickness", 1, 1_500_000), detailLines: ["S/N: A1, A2", "รับประกัน 12 เดือน"] };
    const f = billingPaperFigures([invoice("1", [withDetail, goods("ปากกา", 1, 10_000), { ...service("ค่าติดตั้ง", 1, 5_000), detailLines: [] }])], 0);
    const [a, b, c] = f.groups[0].rows;
    expect(a.detailLines).toEqual(["S/N: A1, A2", "รับประกัน 12 เดือน"]);
    expect(b).not.toHaveProperty("detailLines");
    expect(c).not.toHaveProperty("detailLines");
  });

  it("change nothing in the money", () => {
    const plain = billingPaperFigures([invoice("1", [goods("เครื่อง", 1, 1_500_000)])], 3);
    const detailed = billingPaperFigures([invoice("1", [{ ...goods("เครื่อง", 1, 1_500_000), detailLines: ["S/N: A1"] }])], 3);
    expect(detailed.rows).toEqual(plain.rows);
    expect(detailed.payableSatang).toBe(plain.payableSatang);
  });
});

// The quotation's paper (the owner's orange FlowAccount sample) prints an item's picture in a row of its own under the item.
describe("an item's picture (imageUrl)", () => {
  const PIC = "https://res.cloudinary.com/x/a.jpg";

  it("is passed through to its row; an item with none (absent, empty or only blanks) has no imageUrl key at all", () => {
    const f = billingPaperFigures(
      [
        invoice("1", [
          { ...goods("เครื่อง Thickness", 1, 1_500_000), imageUrl: PIC },
          { ...goods("ปากกา", 1, 10_000), imageUrl: "" },
          { ...service("ค่าติดตั้ง", 1, 5_000), imageUrl: "   " },
          goods("ไม้บรรทัด", 1, 2_000),
        ]),
      ],
      0,
    );
    const [a, b, c, d] = f.groups[0].rows;
    expect(a.imageUrl).toBe(PIC);
    for (const row of [b, c, d]) expect(row).not.toHaveProperty("imageUrl");
  });

  it("a picture's address is kept without the blanks around it", () => {
    const f = billingPaperFigures([invoice("1", [{ ...goods("เครื่อง", 1, 1_500_000), imageUrl: `  ${PIC}\n` }])], 0);
    expect(f.groups[0].rows[0].imageUrl).toBe(PIC);
  });

  it("changes nothing in the money, and nothing in a row that has none", () => {
    const plain = billingPaperFigures([invoice("1", [goods("เครื่อง", 1, 1_500_000)])], 3);
    const pictured = billingPaperFigures([invoice("1", [{ ...goods("เครื่อง", 1, 1_500_000), imageUrl: PIC }])], 3);
    expect(pictured.rows).toEqual(plain.rows);
    expect(pictured.payableSatang).toBe(plain.payableSatang);
    expect(pictured.groups[0].rows[0]).toEqual({ ...plain.groups[0].rows[0], imageUrl: PIC });
    expect(Object.keys(plain.groups[0].rows[0])).not.toContain("imageUrl");
  });
});
