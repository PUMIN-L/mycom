/**
 * What a purchase order still lacks (app/purchase-order/poChecks.ts, step P.1) — the model is the quotation's `quoteChecks.ts`. Pure: the
 * builder's summary bar lists these (each a jump to its field). Only TWO things hold back a save, a print and a PDF (`poBlockers`, the
 * owner, 2026-12-17): no supplier name, or no items at all. Everything else (`poProblems` after those two) only warns — the payment and
 * delivery terms (printed in หมายเหตุ since 2026-12-17) and the approver's date included.
 *
 * A saved PO is client JSON of any age: a text key may be missing or not a string, an item may be null. Nothing here may throw.
 */
import { describe, it, expect } from "vitest";
import { poBlockers, poProblems, type PoCheckInput } from "@/app/purchase-order/poChecks";
import type { PoState } from "@/app/purchase-order/poTypes";
import type { QuoteProblem } from "@/app/quotation/quoteChecks";

/** A purchase order with nothing missing. */
function complete(): PoCheckInput {
  return {
    docNo: "PO171226-22",
    docDate: "2026-12-17",
    deliveryDate: "2026-12-30",
    issuedBy: "คุณวิชัย ยอดขาย",
    supplierCompany: "บริษัท ซัพพลาย จำกัด",
    supplierContact: "คุณสมใจ",
    supplierPhone: "0812345678",
    supplierAddress: "157,159 ซอยเอกชัย 85",
    supplierTaxId: "0105551132071",
    items: [{ id: "a", name: "เครื่องชั่ง", qty: 2, unitPrice: 1500 }],
    paymentTerms: "ชำระเงิน 100% ก่อนส่งมอบสินค้า",
    deliveryTerms: "30-45 วัน หลังยืนยันคำสั่งซื้อ",
    approvedDate: "2026-12-17",
  };
}

/** A saved PO of an older shape or a damaged one: whatever the test puts in `over`, cast through `unknown` (never `any`). */
const odd = (over: Record<string, unknown>): PoCheckInput => ({ ...complete(), ...over }) as unknown as PoCheckInput;
/** The same, with some keys REMOVED (an old PO simply lacks them). */
const without = (...keys: string[]): PoCheckInput => {
  const copy: Record<string, unknown> = { ...complete() };
  for (const key of keys) delete copy[key];
  return copy as unknown as PoCheckInput;
};

const texts = (p: PoCheckInput) => poProblems(p).map((x) => x.text);
const keys = (problems: QuoteProblem[]) => problems.map((x) => x.key);

const SUPPLIER: QuoteProblem = { key: "supplier", text: "ยังไม่ได้ใส่ชื่อผู้จำหน่าย", target: "supplier" };
const ITEMS: QuoteProblem = { key: "items", text: "ยังไม่มีรายการสินค้า", target: "items" };

describe("poBlockers — the only two things that hold a save, a print and a PDF back", () => {
  it("a complete PO has none", () => {
    expect(poBlockers(complete())).toEqual([]);
  });

  it("no supplier name: that one alone, aimed at the supplier section", () => {
    expect(poBlockers({ ...complete(), supplierCompany: "" })).toEqual([SUPPLIER]);
  });

  it("no items: that one alone, aimed at the items", () => {
    expect(poBlockers({ ...complete(), items: [] })).toEqual([ITEMS]);
  });

  it("both missing: the supplier first, then the items", () => {
    expect(poBlockers({ ...complete(), supplierCompany: "", items: [] })).toEqual([SUPPLIER, ITEMS]);
  });

  it("a supplier name of only spaces (a tab, a newline, a no-break space) is no name", () => {
    expect(poBlockers({ ...complete(), supplierCompany: "   \t\n\u00a0 " })).toEqual([SUPPLIER]);
  });

  it("items that are missing or not a list are no items", () => {
    expect(poBlockers(without("items"))).toEqual([ITEMS]);
    for (const items of [null, "x", 5, {}, true]) expect(poBlockers(odd({ items }))).toEqual([ITEMS]);
  });

  it("a supplier name that is missing or not text is no name", () => {
    expect(poBlockers(without("supplierCompany"))).toEqual([SUPPLIER]);
    for (const supplierCompany of [null, 0, 12, {}, ["บริษัท"], false]) expect(poBlockers(odd({ supplierCompany }))).toEqual([SUPPLIER]);
  });

  it("nothing else ever blocks: every other field empty, an item with nothing filled, no approved date", () => {
    expect(
      poBlockers({
        ...complete(),
        docNo: "",
        docDate: "",
        deliveryDate: "",
        issuedBy: "",
        supplierContact: "",
        supplierPhone: "",
        supplierAddress: "",
        supplierTaxId: "",
        paymentTerms: "",
        deliveryTerms: "",
        approvedDate: "",
        items: [{ id: "a", name: "", qty: 0, unitPrice: 0 }],
      }),
    ).toEqual([]);
  });

  it("never throws on a PO that is nothing at all", () => {
    expect(poBlockers({} as unknown as PoCheckInput)).toEqual([SUPPLIER, ITEMS]);
    expect(poBlockers(null as unknown as PoCheckInput)).toEqual([SUPPLIER, ITEMS]);
    expect(poBlockers(undefined as unknown as PoCheckInput)).toEqual([SUPPLIER, ITEMS]);
  });
});

describe("poProblems — a complete PO", () => {
  it("has none", () => {
    expect(poProblems(complete())).toEqual([]);
  });

  it("the e-mail is optional and is NEVER flagged — filled, empty, missing or damaged", () => {
    for (const supplierEmail of [undefined, "", "   ", "somjai@supply.co.th", 5, null]) {
      expect(poProblems({ ...odd({ supplierEmail }) })).toEqual([]);
    }
    // …and it is not part of what the checks read at all
    expect(JSON.stringify(poProblems({} as unknown as PoCheckInput))).not.toContain("mail");
    expect(JSON.stringify(poProblems({} as unknown as PoCheckInput))).not.toContain("อีเมล");
  });

  it("the approver PERSON is never flagged: no person means a hand-signed PO, which is valid", () => {
    expect(poProblems(odd({ approverId: undefined, approverName: undefined, approverSignatureUrl: undefined }))).toEqual([]);
    expect(poProblems(odd({ approverName: "" }))).toEqual([]);
  });
});

describe("poProblems — a PO with nothing in it", () => {
  it("lists everything, in the order the form is read: the two blockers first, then the rest", () => {
    const empty = {
      docNo: "",
      docDate: "",
      deliveryDate: "",
      issuedBy: "",
      supplierCompany: "",
      supplierContact: "",
      supplierPhone: "",
      supplierAddress: "",
      supplierTaxId: "",
      paymentTerms: "",
      deliveryTerms: "",
      items: [],
    } satisfies PoCheckInput;
    expect(poProblems(empty)).toEqual([
      { key: "supplier", text: "ยังไม่ได้ใส่ชื่อผู้จำหน่าย", target: "supplier" },
      { key: "items", text: "ยังไม่มีรายการสินค้า", target: "items" },
      { key: "document", text: "ยังไม่มีเลขที่หรือวันที่", target: "document" },
      { key: "deliveryDate", text: "ยังไม่ได้ใส่วันที่ต้องการรับสินค้า", target: "document" },
      { key: "issuedBy", text: "ยังไม่ได้ใส่ชื่อผู้สั่งซื้อ", target: "document" },
      { key: "supplierContact", text: "ยังไม่ได้ใส่ชื่อผู้ติดต่อของผู้จำหน่าย", target: "supplier" },
      { key: "supplierPhone", text: "ยังไม่ได้ใส่เบอร์โทรผู้จำหน่าย", target: "supplier" },
      { key: "supplierAddress", text: "ยังไม่ได้ใส่ที่อยู่ผู้จำหน่าย", target: "supplier" },
      { key: "supplierTaxId", text: "ยังไม่ได้ใส่เลขผู้เสียภาษีของผู้จำหน่าย", target: "supplier" },
      { key: "paymentTerms", text: "ยังไม่ได้ใส่เงื่อนไขการชำระเงิน", target: "terms" },
      { key: "deliveryTerms", text: "ยังไม่ได้ใส่เงื่อนไขการส่งมอบ", target: "terms" },
      { key: "approvedDate", text: "ยังไม่ได้ใส่วันที่อนุมัติ", target: "approver" },
    ]);
  });

  it("the blockers are the first entries of poProblems, exactly as poBlockers gives them", () => {
    const p: PoCheckInput = { ...complete(), supplierCompany: " ", items: [], docNo: "" };
    const all = poProblems(p);
    expect(all.slice(0, 2)).toEqual(poBlockers(p));
    expect(keys(all)).toEqual(["supplier", "items", "document"]);
  });

  it("every problem's key is unique", () => {
    const all = poProblems({} as unknown as PoCheckInput);
    expect(new Set(keys(all)).size).toBe(all.length);
  });
});

describe("poProblems — one field at a time", () => {
  const only = (over: Record<string, unknown>) => poProblems(odd(over));

  it("เลขที่ OR วันที่ blank: ONE 'document' problem (not two)", () => {
    const expected = [{ key: "document", text: "ยังไม่มีเลขที่หรือวันที่", target: "document" }];
    expect(only({ docNo: "" })).toEqual(expected);
    expect(only({ docDate: "" })).toEqual(expected);
    expect(only({ docNo: "", docDate: "" })).toEqual(expected);
  });

  it("วันที่ต้องการรับสินค้า blank", () => {
    expect(only({ deliveryDate: "" })).toEqual([{ key: "deliveryDate", text: "ยังไม่ได้ใส่วันที่ต้องการรับสินค้า", target: "document" }]);
  });

  it("ผู้สั่งซื้อ blank", () => {
    expect(only({ issuedBy: "" })).toEqual([{ key: "issuedBy", text: "ยังไม่ได้ใส่ชื่อผู้สั่งซื้อ", target: "document" }]);
  });

  it("the supplier's contact, phone, address and tax id — each its own problem, aimed at the supplier section", () => {
    expect(only({ supplierContact: "" })).toEqual([{ key: "supplierContact", text: "ยังไม่ได้ใส่ชื่อผู้ติดต่อของผู้จำหน่าย", target: "supplier" }]);
    expect(only({ supplierPhone: "" })).toEqual([{ key: "supplierPhone", text: "ยังไม่ได้ใส่เบอร์โทรผู้จำหน่าย", target: "supplier" }]);
    expect(only({ supplierAddress: "" })).toEqual([{ key: "supplierAddress", text: "ยังไม่ได้ใส่ที่อยู่ผู้จำหน่าย", target: "supplier" }]);
    expect(only({ supplierTaxId: "" })).toEqual([{ key: "supplierTaxId", text: "ยังไม่ได้ใส่เลขผู้เสียภาษีของผู้จำหน่าย", target: "supplier" }]);
  });

  it("เงื่อนไขการชำระเงิน blank: a warning aimed at the terms — never a blocker", () => {
    expect(only({ paymentTerms: "" })).toEqual([{ key: "paymentTerms", text: "ยังไม่ได้ใส่เงื่อนไขการชำระเงิน", target: "terms" }]);
    expect(poBlockers(odd({ paymentTerms: "" }))).toEqual([]);
  });

  it("เงื่อนไขการส่งมอบ blank: a warning aimed at the terms — never a blocker", () => {
    expect(only({ deliveryTerms: "" })).toEqual([{ key: "deliveryTerms", text: "ยังไม่ได้ใส่เงื่อนไขการส่งมอบ", target: "terms" }]);
    expect(poBlockers(odd({ deliveryTerms: "" }))).toEqual([]);
  });

  it("both terms blank: two warnings, the payment's first, both aimed at the same place", () => {
    const both = only({ paymentTerms: "", deliveryTerms: "" });
    expect(keys(both)).toEqual(["paymentTerms", "deliveryTerms"]);
    expect(both.map((p) => p.target)).toEqual(["terms", "terms"]);
  });

  it("วันที่อนุมัติ blank: a warning aimed at the approver section — never a blocker", () => {
    expect(only({ approvedDate: "" })).toEqual([{ key: "approvedDate", text: "ยังไม่ได้ใส่วันที่อนุมัติ", target: "approver" }]);
    expect(poBlockers(odd({ approvedDate: "" }))).toEqual([]);
  });

  it("spaces only count as blank, for every field", () => {
    const spaces = "  \t\n\u00a0 ";
    const fields = ["docNo", "docDate", "deliveryDate", "issuedBy", "supplierContact", "supplierPhone", "supplierAddress", "supplierTaxId", "paymentTerms", "deliveryTerms", "approvedDate"];
    for (const field of fields) expect(only({ [field]: spaces }), field).toHaveLength(1);
    expect(only({ supplierCompany: spaces })).toEqual([SUPPLIER]);
  });

  it("a key that is missing (an old PO) is blank too — each one reads as the problem and nothing throws", () => {
    expect(poProblems(without("deliveryDate", "paymentTerms", "deliveryTerms", "approvedDate"))).toEqual([
      { key: "deliveryDate", text: "ยังไม่ได้ใส่วันที่ต้องการรับสินค้า", target: "document" },
      { key: "paymentTerms", text: "ยังไม่ได้ใส่เงื่อนไขการชำระเงิน", target: "terms" },
      { key: "deliveryTerms", text: "ยังไม่ได้ใส่เงื่อนไขการส่งมอบ", target: "terms" },
      { key: "approvedDate", text: "ยังไม่ได้ใส่วันที่อนุมัติ", target: "approver" },
    ]);
  });

  it("a value that is not text (a number, null, an object, a list) is blank", () => {
    for (const value of [0, 12, null, {}, ["x"], false, true]) {
      expect(only({ issuedBy: value }), String(value)).toEqual([{ key: "issuedBy", text: "ยังไม่ได้ใส่ชื่อผู้สั่งซื้อ", target: "document" }]);
    }
  });

  it("one problem for each field missing, in the documented order", () => {
    expect(keys(only({ approvedDate: "", deliveryTerms: "", paymentTerms: "", supplierTaxId: "", supplierPhone: "", issuedBy: "", docDate: "" }))).toEqual([
      "document",
      "issuedBy",
      "supplierPhone",
      "supplierTaxId",
      "paymentTerms",
      "deliveryTerms",
      "approvedDate",
    ]);
  });
});

describe("poProblems — the items, one by one (numbered from 1, as the paper numbers them)", () => {
  const withItems = (items: unknown): PoCheckInput => odd({ items });

  it("an item with no name: 'รายการที่ n: ยังไม่มีชื่อ', key name:<id>, target item:<id>", () => {
    expect(poProblems(withItems([{ id: "a", name: "", qty: 1, unitPrice: 10 }]))).toEqual([
      { key: "name:a", text: "รายการที่ 1: ยังไม่มีชื่อ", target: "item:a" },
    ]);
  });

  it("a quantity that is 0: 'รายการที่ n: จำนวนเป็น 0', key qty:<id>", () => {
    expect(poProblems(withItems([{ id: "a", name: "x", qty: 0, unitPrice: 10 }]))).toEqual([
      { key: "qty:a", text: "รายการที่ 1: จำนวนเป็น 0", target: "item:a" },
    ]);
  });

  it("a price that is 0: 'รายการที่ n: ราคาเป็น 0', key price:<id>", () => {
    expect(poProblems(withItems([{ id: "a", name: "x", qty: 1, unitPrice: 0 }]))).toEqual([
      { key: "price:a", text: "รายการที่ 1: ราคาเป็น 0", target: "item:a" },
    ]);
  });

  it("an item with nothing filled has the three problems, name then quantity then price", () => {
    expect(poProblems(withItems([{ id: "a", name: "", qty: 0, unitPrice: 0 }]))).toEqual([
      { key: "name:a", text: "รายการที่ 1: ยังไม่มีชื่อ", target: "item:a" },
      { key: "qty:a", text: "รายการที่ 1: จำนวนเป็น 0", target: "item:a" },
      { key: "price:a", text: "รายการที่ 1: ราคาเป็น 0", target: "item:a" },
    ]);
  });

  it("the items come in the list's order, each with its own number; the supplier, document… come before, the terms and the approved date after", () => {
    const all = poProblems(
      odd({
        supplierTaxId: "",
        paymentTerms: "",
        deliveryTerms: "",
        approvedDate: "",
        items: [
          { id: "a", name: "x", qty: 1, unitPrice: 10 },
          { id: "b", name: "", qty: 1, unitPrice: 10 },
          { id: "c", name: "z", qty: 1, unitPrice: 0 },
        ],
      }),
    );
    expect(keys(all)).toEqual(["supplierTaxId", "name:b", "price:c", "paymentTerms", "deliveryTerms", "approvedDate"]);
    expect(all[1].text).toBe("รายการที่ 2: ยังไม่มีชื่อ");
    expect(all[2].text).toBe("รายการที่ 3: ราคาเป็น 0");
  });

  it("the same texts and keys as the quotation's checks give", async () => {
    const { quoteProblems } = await import("@/app/quotation/quoteChecks");
    const items = [
      { id: "a", name: "", qty: 0, unitPrice: 0 },
      { id: "b", name: "ok", qty: 1, unitPrice: 5 },
    ];
    // Everything else filled in on both sides: what is left is the items' problems alone, and they must be the very same.
    // (The quotation's own หมายเหตุ is filled too: an empty one is a problem of the quotation's alone since 2026-12-19, the PO has no such check.)
    const fromQuote = quoteProblems({ customerContact: "x", customerCompany: "x", items, sellerName: "x", docNo: "x", docDate: "x", note: "x" });
    expect(fromQuote).toHaveLength(3);
    expect(poProblems(withItems(items))).toEqual(fromQuote);
  });

  it("a name of only spaces is no name", () => {
    expect(keys(poProblems(withItems([{ id: "a", name: "  \u00a0 ", qty: 1, unitPrice: 1 }])))).toEqual(["name:a"]);
  });

  it("a negative quantity or price is not above zero: flagged", () => {
    expect(keys(poProblems(withItems([{ id: "a", name: "x", qty: -1, unitPrice: -5 }])))).toEqual(["qty:a", "price:a"]);
  });

  it("a quantity or price that is NaN or missing is flagged (`<= 0` would let them through)", () => {
    expect(keys(poProblems(withItems([{ id: "a", name: "x", qty: NaN, unitPrice: NaN }])))).toEqual(["qty:a", "price:a"]);
    expect(keys(poProblems(withItems([{ id: "a", name: "x" }])))).toEqual(["qty:a", "price:a"]);
    expect(keys(poProblems(withItems([{ id: "a", name: "x", qty: undefined, unitPrice: null }])))).toEqual(["qty:a", "price:a"]);
    expect(keys(poProblems(withItems([{ id: "a", name: "x", qty: "abc", unitPrice: {} }])))).toEqual(["qty:a", "price:a"]);
  });

  it("a small positive quantity or price (0.001) and a number typed as text ('3') count as filled", () => {
    expect(poProblems(withItems([{ id: "a", name: "x", qty: 0.001, unitPrice: 0.01 }]))).toEqual([]);
    expect(poProblems(withItems([{ id: "a", name: "x", qty: "3", unitPrice: "10" }]))).toEqual([]);
  });

  it("an item's description, unit and discount are never read", () => {
    expect(poProblems(withItems([{ id: "a", name: "x", qty: 1, unitPrice: 1, description: "", unit: "", discount: 0 }]))).toEqual([]);
  });
});

describe("poProblems — a damaged or old saved PO never throws", () => {
  it("null, number and text entries in the list are items with nothing filled", () => {
    const all = poProblems(odd({ items: [null, 7, "x", undefined] }));
    // Four items, three problems each.
    expect(all).toHaveLength(12);
    expect(all[0]).toEqual({ key: "name:#1", text: "รายการที่ 1: ยังไม่มีชื่อ", target: "item:#1" });
    expect(all[1]).toEqual({ key: "qty:#1", text: "รายการที่ 1: จำนวนเป็น 0", target: "item:#1" });
    expect(all[2]).toEqual({ key: "price:#1", text: "รายการที่ 1: ราคาเป็น 0", target: "item:#1" });
    expect(all[9].key).toBe("name:#4");
    expect(all[9].text).toBe("รายการที่ 4: ยังไม่มีชื่อ");
  });

  it("an item with no id (or an id that is not text) is keyed by its row number — '#n' — so keys stay unique", () => {
    const all = poProblems(
      odd({
        items: [
          { name: "", qty: 1, unitPrice: 1 },
          { id: 5, name: "", qty: 1, unitPrice: 1 },
          { id: "", name: "", qty: 1, unitPrice: 1 },
          { id: null, name: "", qty: 1, unitPrice: 1 },
        ],
      }),
    );
    expect(keys(all)).toEqual(["name:#1", "name:#2", "name:#3", "name:#4"]);
    expect(all.map((p) => p.target)).toEqual(["item:#1", "item:#2", "item:#3", "item:#4"]);
  });

  it("a real id on one item and none on the next: the real one keeps its own key", () => {
    const all = poProblems(
      odd({
        items: [
          { id: "a", name: "", qty: 1, unitPrice: 1 },
          { name: "", qty: 1, unitPrice: 1 },
        ],
      }),
    );
    expect(keys(all)).toEqual(["name:a", "name:#2"]);
  });

  it("two items that share an id (a damaged PO) still give unique keys: the second is keyed by its row number", () => {
    const all = poProblems(
      odd({
        items: [
          { id: "a", name: "", qty: 0, unitPrice: 0 },
          { id: "a", name: "", qty: 0, unitPrice: 0 },
        ],
      }),
    );
    expect(keys(all)).toEqual(["name:a", "qty:a", "price:a", "name:#2", "qty:#2", "price:#2"]);
    expect(new Set(keys(all)).size).toBe(all.length);
  });

  it("every key is unique in a PO full of damage", () => {
    const all = poProblems(odd({ supplierCompany: null, items: [null, null, {}, { id: "x" }, { id: "x" }, 3, []] }));
    expect(new Set(keys(all)).size).toBe(all.length);
  });

  it("an old PO that lacks keys altogether (an empty object) lists everything and never throws", () => {
    const all = poProblems({} as unknown as PoCheckInput);
    expect(keys(all)).toEqual([
      "supplier",
      "items",
      "document",
      "deliveryDate",
      "issuedBy",
      "supplierContact",
      "supplierPhone",
      "supplierAddress",
      "supplierTaxId",
      "paymentTerms",
      "deliveryTerms",
      "approvedDate",
    ]);
  });

  it("null / undefined as the whole PO gives the same list as an empty one", () => {
    const empty = poProblems({} as unknown as PoCheckInput);
    expect(poProblems(null as unknown as PoCheckInput)).toEqual(empty);
    expect(poProblems(undefined as unknown as PoCheckInput)).toEqual(empty);
  });

  it("a real PoState fits the input type (structural)", () => {
    const po: PoState = {
      id: "p1",
      docNo: "PO1",
      docDate: "2026-12-17",
      deliveryDate: "2026-12-30",
      issuedBy: "คุณวิชัย",
      companyTaxId: "",
      supplierCompany: "บริษัท ซัพพลาย จำกัด",
      supplierContact: "คุณสมใจ",
      supplierPhone: "0812345678",
      supplierAddress: "ที่อยู่",
      supplierTaxId: "0105551132071",
      items: [{ id: "a", name: "เครื่องชั่ง", description: "", qty: 1, unit: "เครื่อง", unitPrice: 100 }],
      discount: 0,
      discountType: "amount",
      vatEnabled: true,
      paymentTerms: "ชำระเงิน 100% ก่อนส่งมอบสินค้า",
      deliveryTerms: "30-45 วัน",
      note: "",
    };
    expect(poProblems(po)).toEqual([{ key: "approvedDate", text: "ยังไม่ได้ใส่วันที่อนุมัติ", target: "approver" }]);
    expect(poBlockers(po)).toEqual([]);
    expect(texts({ ...po, approvedDate: "2026-12-17" })).toEqual([]);
  });
});
