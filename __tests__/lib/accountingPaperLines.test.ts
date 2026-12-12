// @vitest-environment node
/**
 * The items of a paper (lib/accounting/paperLines.ts) — pure. A document's lines become the paper's `PaperLineIn`s: the name's
 * line, and under it the lines the owner's FlowAccount samples print — the line's description (its line breaks kept), then
 * "S/N: A1, A2" for a machine. Moved out of InvoicePaper so the credit note's paper lays its items out the same way.
 */
import { describe, it, expect } from "vitest";
import { paperLinesOf } from "@/app/lib/accounting/paperLines";
import type { DocLineInput } from "@/app/lib/accounting/invoiceRules";

const line = (over: Partial<DocLineInput> = {}): DocLineInput => ({
  lineType: "goods",
  productId: "",
  name: "เครื่อง Thickness",
  qty: 2,
  unit: "เครื่อง",
  unitPriceSatang: 1_500_000,
  discountSatang: 0,
  isMachine: false,
  serials: "",
  warrantyMonths: null,
  ...over,
});

describe("paperLinesOf", () => {
  it("a plain line keeps its name, quantity, unit, price and discount — and has NO detailLines key at all", () => {
    const [l] = paperLinesOf([line({ discountSatang: 5_000 })]);
    expect(l).toEqual({ lineType: "goods", name: "เครื่อง Thickness", qty: 2, unit: "เครื่อง", unitPriceSatang: 1_500_000, discountSatang: 5_000 });
    expect("detailLines" in l).toBe(false);
  });

  it("the description comes first, line breaks kept, as ONE detail line", () => {
    const [l] = paperLinesOf([line({ description: "0.001 ความละเอียด\nรุ่นใหม่" })]);
    expect(l.detailLines).toEqual(["0.001 ความละเอียด\nรุ่นใหม่"]);
  });

  it("a machine's serial numbers follow on a line of their own: S/N: A1, A2 (comma- or line-separated, blanks dropped)", () => {
    const [l] = paperLinesOf([line({ isMachine: true, serials: "A1,\nA2 ,, " })]);
    expect(l.detailLines).toEqual(["S/N: A1, A2"]);
  });

  it("the description, THEN the serial numbers", () => {
    const [l] = paperLinesOf([line({ description: "0.001 ความละเอียด", isMachine: true, serials: "A1, A2" })]);
    expect(l.detailLines).toEqual(["0.001 ความละเอียด", "S/N: A1, A2"]);
  });

  it("a blank description gives no line (nothing, spaces, or line breaks only)", () => {
    for (const description of [undefined, "", "   ", "\n \n"]) {
      const [l] = paperLinesOf([line({ description })]);
      expect("detailLines" in l, JSON.stringify(description)).toBe(false);
    }
    // …and a machine with no serials has none either.
    const [m] = paperLinesOf([line({ description: "  ", isMachine: true, serials: " , " })]);
    expect("detailLines" in m).toBe(false);
  });

  it("a line that is not a machine ignores its serials", () => {
    const [l] = paperLinesOf([line({ isMachine: false, serials: "A1, A2" })]);
    expect("detailLines" in l).toBe(false);
    const [d] = paperLinesOf([line({ description: "ติดตั้ง", isMachine: false, serials: "A1" })]);
    expect(d.detailLines).toEqual(["ติดตั้ง"]);
  });

  it("the description is printed as it was typed (not trimmed)", () => {
    const [l] = paperLinesOf([line({ description: "  คำอธิบาย  " })]);
    expect(l.detailLines).toEqual(["  คำอธิบาย  "]);
  });

  it("keeps the lines in order, one result for each — and none for none", () => {
    const out = paperLinesOf([line({ name: "ก" }), line({ name: "ข", lineType: "service" }), line({ name: "ค" })]);
    expect(out.map((l) => [l.name, l.lineType])).toEqual([["ก", "goods"], ["ข", "service"], ["ค", "goods"]]);
    expect(paperLinesOf([])).toEqual([]);
  });

  it("carries only what the paper prints: no product id, serials, warranty or withholding rate", () => {
    const [l] = paperLinesOf([line({ productId: "p1", warrantyMonths: 12, isMachine: true, serials: "A1", whtPercent: 3 })]);
    expect(Object.keys(l).sort()).toEqual(["detailLines", "discountSatang", "lineType", "name", "qty", "unit", "unitPriceSatang"]);
  });
});
