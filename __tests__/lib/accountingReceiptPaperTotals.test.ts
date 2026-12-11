// @vitest-environment node
/**
 * The figures on the receipt's paper (lib/accounting/receiptPaperTotals.ts) — pure. The owner's FlowAccount receipt
 * sample (2026-12-10): a table of the DOCUMENTS the receipt pays (an invoice, several invoices of a billing note, or a
 * customer PO for a deposit), each with what it settles, the withholding and what arrives; under the table the totals
 * (จำนวนรวม, รวมเป็นเงิน, a light rule, มูลค่าที่ไม่มี/ยกเว้นภาษี, มูลค่าที่คำนวณภาษี, ภาษีมูลค่าเพิ่ม 7%,
 * จำนวนเงินรวมทั้งสิ้น, หักภาษี ณ ที่จ่ายทั้งสิ้น, ยอดชำระ). Every figure is worked out by hand; the three tax rows
 * must add up to the receipt's total to the satang.
 */
import { describe, it, expect } from "vitest";
import { receiptPaperFigures, type ReceiptPaysRef } from "@/app/lib/accounting/receiptPaperTotals";
import { vatShareSatang } from "@/app/lib/accounting/paymentRules";

type Doc = Parameters<typeof receiptPaperFigures>[0]["doc"];

const pay = (over: Partial<ReceiptPaysRef> = {}): ReceiptPaysRef => ({
  id: "inv1",
  docType: "INV",
  docNo: "INV202612080001",
  customerPoNo: "",
  issueDate: "2026-12-08",
  dueDate: "2027-01-07",
  vatRate: 7,
  totalSatang: 3_210_000,
  amountSatang: 3_210_000,
  whtSatang: 0,
  lines: [{ name: "เครื่อง Thickness", qty: 2, unit: "เครื่อง" }],
  ...over,
});

/** The sample: 2 × 15,000.00 + 7% VAT = 32,100.00, received in full. A plain receipt (goods: the invoice was the tax invoice). */
const SAMPLE_DOC: Doc = { isTaxInvoice: false, vatRate: 7, vatBaseSatang: 3_000_000, vatSatang: 210_000, totalSatang: 3_210_000 };

const row = (figures: ReturnType<typeof receiptPaperFigures>, key: string) => figures.rows.find((r) => r.key === key)!;
const amountOf = (figures: ReturnType<typeof receiptPaperFigures>, key: string) => row(figures, key).amountSatang;

describe("receiptPaperFigures — the sample (one goods invoice paid in full)", () => {
  const f = receiptPaperFigures({ doc: SAMPLE_DOC, pays: [pay()], payment: { whtSatang: 0 } });

  it("the totals, in the sample's order, with its words", () => {
    expect(f.rows.map((r) => [r.key, r.label])).toEqual([
      ["count", "จำนวนรวม"],
      ["subtotal", "รวมเป็นเงิน"],
      ["exempt", "มูลค่าที่ไม่มี/ยกเว้นภาษี"],
      ["taxable", "มูลค่าที่คำนวณภาษี"],
      ["vat", "ภาษีมูลค่าเพิ่ม 7%"],
      ["grand", "จำนวนเงินรวมทั้งสิ้น"],
      ["wht", "หักภาษี ณ ที่จ่ายทั้งสิ้น"],
      ["payable", "ยอดชำระ"],
    ]);
  });

  it("its amounts: 30,000.00 before VAT, nothing exempt, 30,000.00 taxed, 2,100.00 VAT, 32,100.00, nothing withheld, 32,100.00 to pay", () => {
    expect(f.rows.filter((r) => r.key !== "count").map((r) => [r.key, r.amountSatang])).toEqual([
      ["subtotal", 3_000_000],
      ["exempt", 0],
      ["taxable", 3_000_000],
      ["vat", 210_000],
      ["grand", 3_210_000],
      ["wht", 0],
      ["payable", 3_210_000],
    ]);
  });

  it("จำนวนรวม is a TEXT row: '1 รายการ', not an amount", () => {
    expect(row(f, "count")).toMatchObject({ text: "1 รายการ" });
    for (const r of f.rows.filter((r) => r.key !== "count")) expect(r.text, r.key).toBeUndefined();
  });

  it("the light rule is drawn once, before the exempt row — and no other row asks for one", () => {
    expect(f.rows.filter((r) => r.ruleBefore).map((r) => r.key)).toEqual(["exempt"]);
  });

  it("the one document: its number, its own number as the reference, both dates as DD/MM/YYYY, what it settles, the withholding and what arrives", () => {
    expect(f.documents).toEqual([
      { key: "inv1", number: 1, reference: "INV202612080001", date: "08/12/2026", dueDate: "07/01/2027", amountSatang: 3_210_000, whtSatang: 0, paidSatang: 3_210_000, details: [] },
    ]);
  });

  it("it is also a BillingPaperFigures — what SheetPaper needs: no items groups, the grand total (for the baht text), no discount / deposit / credit rows", () => {
    expect(f.groups).toEqual([]);
    expect(f.grandTotalSatang).toBe(3_210_000);
    expect(f.subtotalSatang).toBe(3_000_000);
    expect(f.exemptSatang).toBe(0);
    expect(f.taxableSatang).toBe(3_000_000);
    expect(f.vatSatang).toBe(210_000);
    expect(f.whtSatang).toBe(0);
    expect(f.payableSatang).toBe(3_210_000);
    expect(f.discountSatang).toBe(0);
    expect(f.depositSatang).toBe(0);
    expect(f.creditedSatang).toBe(0);
    expect(f.earlierSatang).toBe(0);
    expect(f.allInclusive).toBe(false);
  });
});

describe("a receipt that is the tax invoice (services) lists the services it is for", () => {
  /** 19,000.00 of services + 1,330.00 VAT = 20,330.00; the customer withholds 3 % of the services: 570.00. */
  const doc: Doc = { isTaxInvoice: true, vatRate: 7, vatBaseSatang: 1_900_000, vatSatang: 133_000, totalSatang: 2_033_000 };
  const services = pay({ id: "inv2", docNo: "INV202611100001", issueDate: "2026-11-10", dueDate: "2026-12-10", totalSatang: 2_033_000, amountSatang: 2_033_000, whtSatang: 57_000, lines: [{ name: "สอบเทียบเครื่องชั่ง", qty: 1, unit: "งาน" }, { name: "ค่าเดินทาง", qty: 1.5, unit: "วัน" }] });

  it("each item is a detail line `{name} {qty} {unit}`, under its document", () => {
    const f = receiptPaperFigures({ doc, pays: [services], payment: { whtSatang: 57_000 } });
    expect(f.documents[0].details).toEqual(["สอบเทียบเครื่องชั่ง 1 งาน", "ค่าเดินทาง 1.5 วัน"]);
  });

  it("a plain receipt (not the tax invoice) lists no items — the invoice already did", () => {
    const f = receiptPaperFigures({ doc: { ...doc, isTaxInvoice: false }, pays: [services], payment: { whtSatang: 57_000 } });
    expect(f.documents[0].details).toEqual([]);
  });

  it("the withholding comes off: 570.00 withheld, 19,760.00 to pay — in the document's row and in the totals", () => {
    const f = receiptPaperFigures({ doc, pays: [services], payment: { whtSatang: 57_000 } });
    expect(f.documents[0]).toMatchObject({ amountSatang: 2_033_000, whtSatang: 57_000, paidSatang: 1_976_000 });
    expect(amountOf(f, "wht")).toBe(57_000);
    expect(amountOf(f, "payable")).toBe(1_976_000);
    expect(f.whtSatang).toBe(57_000);
    expect(f.payableSatang).toBe(1_976_000);
  });

  it("a quantity has at most two decimals and thousands separators; no unit leaves no trailing space", () => {
    const f = receiptPaperFigures({ doc, pays: [pay({ lines: [{ name: "น้ำยา", qty: 1234.567, unit: "ลิตร" }, { name: "ค่าบริการ", qty: 3, unit: "" }] })], payment: null });
    expect(f.documents[0].details).toEqual(["น้ำยา 1,234.57 ลิตร", "ค่าบริการ 3"]);
  });

  it("an item with no name is still a line (its quantity and unit)", () => {
    const f = receiptPaperFigures({ doc, pays: [pay({ lines: [{ name: "", qty: 1, unit: "งาน" }] })], payment: null });
    expect(f.documents[0].details).toEqual(["1 งาน"]);
  });
});

describe("an invoice paid in part", () => {
  /** 21,400.00 invoice (20,000.00 + 1,400.00 VAT); 10,000.00 received: its VAT share is 654.21 (7/107, half up). */
  const total = 2_140_000;
  const amount = 1_000_000;
  const vat = vatShareSatang(amount, { totalSatang: total, vatSatang: 140_000 });
  const doc: Doc = { isTaxInvoice: false, vatRate: 7, vatBaseSatang: amount - vat, vatSatang: vat, totalSatang: amount };

  it("says so under the document: ชำระบางส่วน จากยอด {the invoice's total} บาท", () => {
    const f = receiptPaperFigures({ doc, pays: [pay({ totalSatang: total, amountSatang: amount })], payment: { whtSatang: 0 } });
    expect(f.documents[0].details).toEqual(["ชำระบางส่วน จากยอด 21,400.00 บาท"]);
    expect(f.documents[0].amountSatang).toBe(amount);
  });

  it("is worked out from the receipt's own figures: the share of the VAT, to the satang", () => {
    const f = receiptPaperFigures({ doc, pays: [pay({ totalSatang: total, amountSatang: amount })], payment: { whtSatang: 0 } });
    expect(vat).toBe(65_421);
    expect(amountOf(f, "subtotal")).toBe(934_579);
    expect(amountOf(f, "vat")).toBe(65_421);
    expect(amountOf(f, "exempt") + amountOf(f, "taxable") + amountOf(f, "vat")).toBe(amount);
    expect(amountOf(f, "grand")).toBe(amount);
  });

  it("an invoice paid in full says nothing of the kind", () => {
    const f = receiptPaperFigures({ doc: SAMPLE_DOC, pays: [pay()], payment: { whtSatang: 0 } });
    expect(f.documents[0].details).toEqual([]);
  });
});

describe("a deposit on a customer PO", () => {
  /** A 53,500.00 PO (50,000.00 + VAT); a 10,700.00 deposit received (10,000.00 + 700.00 VAT). */
  const po = pay({
    id: "so1", docType: "SO", docNo: null, customerPoNo: "PO-6611", issueDate: "2026-12-05", dueDate: null,
    totalSatang: 5_350_000, amountSatang: 1_070_000, lines: [{ name: "เครื่องวัดความหนา", qty: 1, unit: "เครื่อง" }],
  });
  const doc: Doc = { isTaxInvoice: false, vatRate: 7, vatBaseSatang: 1_000_000, vatSatang: 70_000, totalSatang: 1_070_000 };

  it("is named by its PO, as the customer wrote it when that already begins with PO: 'PO-6611' in the document column (not 'PO PO-6611'), no due date", () => {
    const f = receiptPaperFigures({ doc, pays: [po], payment: { whtSatang: 0 } });
    expect(f.documents[0]).toMatchObject({ reference: "PO-6611", date: "05/12/2026", dueDate: "", amountSatang: 1_070_000, paidSatang: 1_070_000 });
  });

  // The customer's numbers often begin with "PO" already: the paper says it once. "PO" followed by a letter is a word (POL-1, Polar-9), not the prefix.
  it.each([
    ["PO-6611", "PO-6611"],
    ["PO6611", "PO6611"],
    ["po 12", "po 12"],
    ["PO.55", "PO.55"],
    ["Po/77", "Po/77"],
    ["  PO-6611  ", "PO-6611"],
    ["PO", "PO"],
    ["POL-1", "PO POL-1"],
    ["Polar-9", "PO Polar-9"],
    ["6611", "PO 6611"],
    ["A-PO-1", "PO A-PO-1"],
    ["  6611 ", "PO 6611"],
  ])("a PO number of %j is named %j", (customerPoNo, reference) => {
    const f = receiptPaperFigures({ doc, pays: [{ ...po, customerPoNo }], payment: { whtSatang: 0 } });
    expect(f.documents[0].reference).toBe(reference);
  });

  it("a blank PO number keeps what it always was: just 'PO'", () => {
    for (const customerPoNo of ["", "   "]) {
      const f = receiptPaperFigures({ doc, pays: [{ ...po, customerPoNo }], payment: { whtSatang: 0 } });
      expect(f.documents[0].reference).toBe("PO");
    }
  });

  it("only a deposit's PO is named so: an invoice keeps its own number, whatever its PO number says", () => {
    const f = receiptPaperFigures({ doc: SAMPLE_DOC, pays: [pay({ customerPoNo: "PO-6611" })], payment: { whtSatang: 0 } });
    expect(f.documents[0].reference).toBe("INV202612080001");
  });

  it("says what it is: เงินมัดจำ ตาม PO ลูกค้า ลงวันที่ {date} (มูลค่า PO {value} บาท) — and is NOT called a part payment, though it is less than the PO", () => {
    const f = receiptPaperFigures({ doc, pays: [po], payment: { whtSatang: 0 } });
    expect(f.documents[0].details).toEqual(["เงินมัดจำ ตาม PO ลูกค้า ลงวันที่ 05/12/2026 (มูลค่า PO 53,500.00 บาท)"]);
  });

  it("the tax-invoice receipt of a deposit lists the PO's items after it", () => {
    const f = receiptPaperFigures({ doc: { ...doc, isTaxInvoice: true }, pays: [po], payment: { whtSatang: 0 } });
    expect(f.documents[0].details).toEqual(["เงินมัดจำ ตาม PO ลูกค้า ลงวันที่ 05/12/2026 (มูลค่า PO 53,500.00 บาท)", "เครื่องวัดความหนา 1 เครื่อง"]);
  });

  it("the totals are the deposit's: 10,000.00 + 700.00 = 10,700.00", () => {
    const f = receiptPaperFigures({ doc, pays: [po], payment: { whtSatang: 0 } });
    expect([amountOf(f, "subtotal"), amountOf(f, "taxable"), amountOf(f, "vat"), amountOf(f, "grand")]).toEqual([1_000_000, 1_000_000, 70_000, 1_070_000]);
  });
});

describe("a billing note's receipt: several invoices, one of them without VAT", () => {
  /**
   * A: 1,070.00 in full (1,000.00 + 70.00 VAT).  B: 500.00, no VAT.  C: 2,140.00 of which 1,000.00 is paid (VAT share 65.42).
   * The receipt: 1,070.00 + 500.00 + 1,000.00 = 2,570.00; its VAT 70.00 + 0 + 65.42 = 135.42; its base 2,434.58.
   */
  const a = pay({ id: "A", docNo: "INV202612010001", totalSatang: 107_000, amountSatang: 107_000, lines: [{ name: "ค่าบริการ", qty: 1, unit: "งาน" }] });
  const b = pay({ id: "B", docNo: "INV202612010002", issueDate: "2026-12-02", dueDate: null, vatRate: 0, totalSatang: 50_000, amountSatang: 50_000, whtSatang: 4_500, lines: [{ name: "ค่าขนส่ง", qty: 1, unit: "ครั้ง" }] });
  const c = pay({ id: "C", docNo: "INV202612010003", issueDate: "2026-12-03", dueDate: "2027-01-02", totalSatang: 214_000, amountSatang: 100_000, lines: [{ name: "ปั๊มน้ำ", qty: 2, unit: "ชิ้น" }] });
  const vatC = vatShareSatang(100_000, { totalSatang: 214_000, vatSatang: 14_000 });
  const total = 107_000 + 50_000 + 100_000;
  const vat = 7_000 + 0 + vatC;
  const doc: Doc = { isTaxInvoice: true, vatRate: 7, vatBaseSatang: total - vat, vatSatang: vat, totalSatang: total };
  const billing = { docNo: "BN202612100001", issueDate: "2026-12-10" };
  const f = receiptPaperFigures({ doc, pays: [a, b, c], payment: { whtSatang: 4_500 }, billing });
  // 4,500 withheld in all — 45.00 on the invoice without VAT (3 % of its 1,500.00 of services, say).

  it("one row per invoice, numbered in the order they were paid", () => {
    expect(f.documents.map((d) => [d.number, d.reference, d.amountSatang, d.paidSatang])).toEqual([
      [1, "INV202612010001", 107_000, 107_000],
      [2, "INV202612010002", 50_000, 45_500],
      [3, "INV202612010003", 100_000, 100_000],
    ]);
    expect(row(f, "count").text).toBe("3 รายการ");
  });

  it("the first invoice says which billing note it came with; the others do not", () => {
    expect(f.documents[0].details[0]).toBe("ตามใบวางบิล เลขที่ BN202612100001 ลงวันที่ 10/12/2026");
    for (const d of f.documents.slice(1)) expect(d.details.join("\n")).not.toContain("ตามใบวางบิล");
  });

  it("each invoice's own details follow, in order: the billing note (first one), a part payment, then its items", () => {
    expect(f.documents[0].details).toEqual(["ตามใบวางบิล เลขที่ BN202612100001 ลงวันที่ 10/12/2026", "ค่าบริการ 1 งาน"]);
    expect(f.documents[1].details).toEqual(["ค่าขนส่ง 1 ครั้ง"]);
    expect(f.documents[2].details).toEqual(["ชำระบางส่วน จากยอด 2,140.00 บาท", "ปั๊มน้ำ 2 ชิ้น"]);
  });

  it("the exempt row is the amount of the invoice without VAT; the taxed row is the rest of the base — and they add up to the total with the VAT, to the satang", () => {
    expect(vat).toBe(7_000 + 6_542);
    expect(amountOf(f, "subtotal")).toBe(total - vat);
    expect(amountOf(f, "exempt")).toBe(50_000);
    expect(amountOf(f, "taxable")).toBe(total - vat - 50_000);
    expect(amountOf(f, "vat")).toBe(vat);
    expect(amountOf(f, "grand")).toBe(total);
    expect(amountOf(f, "exempt") + amountOf(f, "taxable") + amountOf(f, "vat")).toBe(total);
  });

  it("the withholding is the rows' sum (here one row's); what is to be paid is the total less it — and the rows' ยอดชำระ add up to it", () => {
    expect(amountOf(f, "wht")).toBe(4_500);
    expect(amountOf(f, "payable")).toBe(total - 4_500);
    expect(f.documents.reduce((s, d) => s + d.paidSatang, 0)).toBe(amountOf(f, "payable"));
  });

  it("without a billing note (an invoice's own receipt) no row says 'ตามใบวางบิล'", () => {
    const g = receiptPaperFigures({ doc, pays: [a, b, c], payment: { whtSatang: 0 } });
    expect(g.documents.flatMap((d) => d.details).join("\n")).not.toContain("ตามใบวางบิล");
  });
});

describe("the VAT row and the exempt row when there is no VAT", () => {
  it("a receipt without VAT: the VAT row has no rate, everything is exempt, nothing is taxed", () => {
    const doc: Doc = { isTaxInvoice: false, vatRate: 0, vatBaseSatang: 50_000, vatSatang: 0, totalSatang: 50_000 };
    const f = receiptPaperFigures({ doc, pays: [pay({ vatRate: 0, totalSatang: 50_000, amountSatang: 50_000 })], payment: { whtSatang: 0 } });
    expect(row(f, "vat").label).toBe("ภาษีมูลค่าเพิ่ม");
    expect([amountOf(f, "subtotal"), amountOf(f, "exempt"), amountOf(f, "taxable"), amountOf(f, "vat"), amountOf(f, "grand")]).toEqual([50_000, 50_000, 0, 0, 50_000]);
  });

  it("a rate on the document but no VAT in the receipt (a settling share of nothing): still no rate on the row, everything exempt", () => {
    const doc: Doc = { isTaxInvoice: false, vatRate: 7, vatBaseSatang: 100, vatSatang: 0, totalSatang: 100 };
    const f = receiptPaperFigures({ doc, pays: [pay({ totalSatang: 107_000, amountSatang: 100 })], payment: null });
    expect(row(f, "vat").label).toBe("ภาษีมูลค่าเพิ่ม");
    expect(amountOf(f, "exempt")).toBe(100);
    expect(amountOf(f, "taxable")).toBe(0);
  });

  it("the rate is written as it is, no space: 7%, 10%, 7.5%", () => {
    for (const rate of [7, 10, 7.5]) {
      const doc: Doc = { isTaxInvoice: false, vatRate: rate, vatBaseSatang: 100_000, vatSatang: 7_000, totalSatang: 107_000 };
      expect(row(receiptPaperFigures({ doc, pays: [pay({ vatRate: rate })], payment: null }), "vat").label).toBe(`ภาษีมูลค่าเพิ่ม ${rate}%`);
    }
  });

  it("the exempt row is never more than the base — however the invoices' amounts add up", () => {
    // Invoices without VAT whose amounts come to MORE than the receipt's base (an inconsistent receipt): capped, never a negative taxed row.
    const doc: Doc = { isTaxInvoice: false, vatRate: 7, vatBaseSatang: 30_000, vatSatang: 2_100, totalSatang: 32_100 };
    const f = receiptPaperFigures({ doc, pays: [pay({ vatRate: 0, amountSatang: 40_000, totalSatang: 40_000 })], payment: null });
    expect(amountOf(f, "exempt")).toBe(30_000);
    expect(amountOf(f, "taxable")).toBe(0);
    expect(amountOf(f, "exempt") + amountOf(f, "taxable") + amountOf(f, "vat")).toBe(32_100);
  });
});

describe("no payment recorded (an old receipt, or one whose payment is gone)", () => {
  it("nothing is withheld, the whole total is to be paid", () => {
    const f = receiptPaperFigures({ doc: SAMPLE_DOC, pays: [pay()], payment: null });
    expect(amountOf(f, "wht")).toBe(0);
    expect(amountOf(f, "payable")).toBe(3_210_000);
  });

  it("the withholding the documents carry is used when the payment is not given", () => {
    const f = receiptPaperFigures({ doc: SAMPLE_DOC, pays: [pay({ whtSatang: 96_300 })], payment: null });
    expect(amountOf(f, "wht")).toBe(96_300);
    expect(amountOf(f, "payable")).toBe(3_210_000 - 96_300);
  });

  it("no documents at all (a receipt whose invoice is gone): an empty table, '0 รายการ', the totals still the receipt's own", () => {
    const f = receiptPaperFigures({ doc: SAMPLE_DOC, pays: [], payment: null });
    expect(f.documents).toEqual([]);
    expect(row(f, "count").text).toBe("0 รายการ");
    expect(amountOf(f, "grand")).toBe(3_210_000);
  });
});

// The table's หัก ณ ที่จ่าย column and the totals' หักภาษี ณ ที่จ่ายทั้งสิ้น are ONE figure: the rows' sum. The payment's own
// withholding (receiptDetail sums it from the same payments the rows come from) can never make the two differ — even
// if it were handed something else, the paper never says two withholdings.
describe("the withholding is ONE figure: the table's column and the totals agree", () => {
  const sumWht = (f: ReturnType<typeof receiptPaperFigures>) => f.documents.reduce((s, d) => s + d.whtSatang, 0);
  const cases: { name: string; doc: Doc; pays: ReceiptPaysRef[]; billing?: { docNo: string; issueDate: string } }[] = [
    { name: "an invoice", doc: { isTaxInvoice: true, vatRate: 7, vatBaseSatang: 1_900_000, vatSatang: 133_000, totalSatang: 2_033_000 }, pays: [pay({ totalSatang: 2_033_000, amountSatang: 2_033_000, whtSatang: 57_000 })] },
    {
      name: "a billing note's invoices",
      doc: { isTaxInvoice: true, vatRate: 7, vatBaseSatang: 2_000_000, vatSatang: 140_000, totalSatang: 2_140_000 },
      pays: [pay({ id: "A", amountSatang: 1_070_000, totalSatang: 1_070_000, whtSatang: 30_000 }), pay({ id: "B", amountSatang: 1_070_000, totalSatang: 1_070_000, whtSatang: 15_000 })],
      billing: { docNo: "BN202612100001", issueDate: "2026-12-10" },
    },
    {
      name: "a deposit",
      doc: { isTaxInvoice: false, vatRate: 7, vatBaseSatang: 1_000_000, vatSatang: 70_000, totalSatang: 1_070_000 },
      pays: [pay({ id: "so1", docType: "SO", docNo: null, customerPoNo: "PO-1", dueDate: null, totalSatang: 5_350_000, amountSatang: 1_070_000, whtSatang: 30_000 })],
    },
  ];

  it.each(cases)("$name: the total is the rows' sum — the payment's own figure is not read while there are rows, whatever it says", ({ doc, pays, billing }) => {
    for (const given of [{ whtSatang: sumWht(receiptPaperFigures({ doc, pays, payment: null, billing })) }, { whtSatang: 999_999 }, { whtSatang: 0 }, null]) {
      const f = receiptPaperFigures({ doc, pays, payment: given, billing });
      expect(amountOf(f, "wht")).toBe(sumWht(f));
      expect(f.whtSatang).toBe(sumWht(f));
      expect(amountOf(f, "payable")).toBe(doc.totalSatang - sumWht(f));
      expect(f.documents.reduce((s, d) => s + d.paidSatang, 0)).toBe(amountOf(f, "payable"));
    }
  });

  it("a receipt with no row to list at all falls back on the payment's withholding (and on nothing without one)", () => {
    expect(amountOf(receiptPaperFigures({ doc: SAMPLE_DOC, pays: [], payment: { whtSatang: 12_300 } }), "wht")).toBe(12_300);
    expect(amountOf(receiptPaperFigures({ doc: SAMPLE_DOC, pays: [], payment: { whtSatang: 12_300 } }), "payable")).toBe(3_210_000 - 12_300);
    expect(amountOf(receiptPaperFigures({ doc: SAMPLE_DOC, pays: [], payment: null }), "wht")).toBe(0);
  });
});

describe("the arithmetic always adds up, in whole satang", () => {
  const cases: { name: string; doc: Doc; pays: ReceiptPaysRef[]; wht: number }[] = [
    { name: "the sample", doc: SAMPLE_DOC, pays: [pay()], wht: 0 },
    { name: "an odd satang of VAT", doc: { isTaxInvoice: true, vatRate: 7, vatBaseSatang: 934_579, vatSatang: 65_421, totalSatang: 1_000_000 }, pays: [pay({ amountSatang: 1_000_000, totalSatang: 2_140_000, whtSatang: 28_037 })], wht: 28_037 },
    { name: "no VAT", doc: { isTaxInvoice: false, vatRate: 0, vatBaseSatang: 12_345, vatSatang: 0, totalSatang: 12_345 }, pays: [pay({ vatRate: 0, amountSatang: 12_345, totalSatang: 12_345 })], wht: 0 },
    { name: "two invoices, one without VAT", doc: { isTaxInvoice: true, vatRate: 7, vatBaseSatang: 150_000, vatSatang: 7_000, totalSatang: 157_000 }, pays: [pay({ amountSatang: 107_000, totalSatang: 107_000, whtSatang: 1_000 }), pay({ id: "n", vatRate: 0, amountSatang: 50_000, totalSatang: 50_000, whtSatang: 500 })], wht: 1_500 },
    { name: "the tiniest receipt", doc: { isTaxInvoice: false, vatRate: 7, vatBaseSatang: 1, vatSatang: 0, totalSatang: 1 }, pays: [pay({ amountSatang: 1 })], wht: 0 },
  ];
  it.each(cases)("$name: exempt + taxed + VAT = the total; to pay = total − withholding; every figure a whole number", ({ doc, pays, wht }) => {
    const f = receiptPaperFigures({ doc, pays, payment: { whtSatang: wht } });
    expect(amountOf(f, "exempt") + amountOf(f, "taxable") + amountOf(f, "vat")).toBe(doc.totalSatang);
    expect(amountOf(f, "payable")).toBe(doc.totalSatang - wht);
    for (const r of f.rows) expect(Number.isInteger(r.amountSatang), r.key).toBe(true);
    for (const d of f.documents) {
      expect(Number.isInteger(d.amountSatang)).toBe(true);
      expect(d.paidSatang).toBe(d.amountSatang - d.whtSatang);
    }
    expect(amountOf(f, "exempt")).toBeGreaterThanOrEqual(0);
    expect(amountOf(f, "taxable")).toBeGreaterThanOrEqual(0);
    // What arrives, row by row, is what arrives in all.
    expect(f.documents.reduce((s, d) => s + d.paidSatang, 0)).toBe(amountOf(f, "payable"));
  });

  it("is the same whatever it is given twice (pure — nothing shared between calls, the input never changed)", () => {
    const pays = [pay()];
    const before = JSON.stringify(pays);
    const first = receiptPaperFigures({ doc: SAMPLE_DOC, pays, payment: { whtSatang: 0 } });
    const second = receiptPaperFigures({ doc: SAMPLE_DOC, pays, payment: { whtSatang: 0 } });
    expect(second).toEqual(first);
    expect(JSON.stringify(pays)).toBe(before);
  });
});
