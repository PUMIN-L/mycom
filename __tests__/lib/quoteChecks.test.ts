/**
 * What a quotation still lacks before it can go to a customer
 * (app/quotation/quoteChecks.ts). Pure: the builder's summary bar lists these,
 * and "บันทึก + ดาวน์โหลด PDF" asks before downloading when there are any.
 * The customer's two names are the exception (the owner, 2026-12-10): with either
 * blank nothing is saved, printed or downloaded — `missingPartyNames`.
 */
import { describe, it, expect } from "vitest";
import { missingPartyNames, quoteProblems, type QuoteCheckInput } from "@/app/quotation/quoteChecks";

/** A quotation with nothing missing. */
function complete(): QuoteCheckInput {
  return {
    customerContact: "คุณสมชาย",
    customerCompany: "บริษัท ตัวอย่าง จำกัด",
    items: [{ id: "a", name: "เครื่องชั่ง", qty: 2, unitPrice: 1500 }],
    sellerName: "คุณวิชัย",
    docNo: "QT031226-22",
    docDate: "2026-12-03",
  };
}

const texts = (q: QuoteCheckInput) => quoteProblems(q).map((p) => p.text);

describe("quoteProblems — a complete quotation", () => {
  it("has none", () => {
    expect(quoteProblems(complete())).toEqual([]);
  });

  it("the rule 'one name is enough' is REPLACED: only a contact, or only a company, is no longer complete", () => {
    expect(texts({ ...complete(), customerCompany: "" })).toEqual(["ยังไม่ได้ใส่ชื่อบริษัทลูกค้า"]);
    expect(texts({ ...complete(), customerContact: "" })).toEqual(["ยังไม่ได้ใส่ชื่อลูกค้า (ผู้ติดต่อ)"]);
  });

  it("a contact with the 'ไม่มีบริษัท' tick is complete", () => {
    expect(quoteProblems({ ...complete(), customerCompany: "", noCompany: true })).toEqual([]);
  });
});

describe("quoteProblems — the customer's two names (the old single 'customer' problem is replaced)", () => {
  it("both empty: two problems, the contact first, both aimed at the customer section", () => {
    const p = quoteProblems({ ...complete(), customerContact: "", customerCompany: "" });
    expect(p).toEqual([
      { key: "contact", text: "ยังไม่ได้ใส่ชื่อลูกค้า (ผู้ติดต่อ)", target: "customer" },
      { key: "company", text: "ยังไม่ได้ใส่ชื่อบริษัทลูกค้า", target: "customer" },
    ]);
  });

  it("only the contact missing, or only the company missing: that one alone", () => {
    expect(quoteProblems({ ...complete(), customerContact: "" })).toEqual([
      { key: "contact", text: "ยังไม่ได้ใส่ชื่อลูกค้า (ผู้ติดต่อ)", target: "customer" },
    ]);
    expect(quoteProblems({ ...complete(), customerCompany: "" })).toEqual([
      { key: "company", text: "ยังไม่ได้ใส่ชื่อบริษัทลูกค้า", target: "customer" },
    ]);
  });

  it("counts spaces-only names as empty", () => {
    expect(texts({ ...complete(), customerContact: "   ", customerCompany: "\t \n" })).toEqual([
      "ยังไม่ได้ใส่ชื่อลูกค้า (ผู้ติดต่อ)",
      "ยังไม่ได้ใส่ชื่อบริษัทลูกค้า",
    ]);
  });

  it("the tick takes only the company's problem away — the contact is still wanted", () => {
    expect(texts({ ...complete(), customerContact: "", customerCompany: "", noCompany: true })).toEqual([
      "ยังไม่ได้ใส่ชื่อลูกค้า (ผู้ติดต่อ)",
    ]);
    expect(texts({ ...complete(), customerContact: " ", customerCompany: "", noCompany: true })).toEqual([
      "ยังไม่ได้ใส่ชื่อลูกค้า (ผู้ติดต่อ)",
    ]);
  });

  it("only a ticked box (true) counts: false or anything else is the same as no key", () => {
    for (const noCompany of [false, undefined, "true" as never, 1 as never, null as never]) {
      expect(texts({ ...complete(), customerCompany: "", noCompany })).toEqual(["ยังไม่ได้ใส่ชื่อบริษัทลูกค้า"]);
    }
  });

  it("a tick with a company typed anyway changes nothing — the company is there", () => {
    expect(quoteProblems({ ...complete(), noCompany: true })).toEqual([]);
  });

  it("an old saved quotation lacking the fields altogether reads as blank names, without an error", () => {
    const old = { items: [], sellerName: "x", docNo: "QT1", docDate: "2026-01-01" } as unknown as QuoteCheckInput;
    expect(quoteProblems(old).map((p) => p.key)).toEqual(["contact", "company", "items"]);
    expect(missingPartyNames(old).map((p) => p.key)).toEqual(["contact", "company"]);
  });
});

describe("missingPartyNames", () => {
  it("is the two name problems alone — nothing about lines, salesperson or number", () => {
    const bare = { customerContact: "", customerCompany: "", items: [], sellerName: "", docNo: "", docDate: "" };
    expect(missingPartyNames(bare).map((p) => p.key)).toEqual(["contact", "company"]);
    expect(missingPartyNames(complete())).toEqual([]);
  });

  it("is exactly what quoteProblems starts with", () => {
    const q = { ...complete(), customerContact: "", customerCompany: "", items: [], sellerName: "" };
    expect(quoteProblems(q).slice(0, 2)).toEqual(missingPartyNames(q));
  });

  it("accepts just the three fields it reads", () => {
    expect(missingPartyNames({ customerContact: "ก", customerCompany: "", noCompany: true })).toEqual([]);
    expect(missingPartyNames({ customerContact: "ก", customerCompany: "" }).map((p) => p.key)).toEqual(["company"]);
  });

  it("does not change what it is given", () => {
    const q = { customerContact: "", customerCompany: "", noCompany: true as boolean | undefined };
    const before = JSON.stringify(q);
    missingPartyNames(q);
    expect(JSON.stringify(q)).toBe(before);
  });
});

describe("quoteProblems — the items", () => {
  it("says there are none, and names no line", () => {
    const p = quoteProblems({ ...complete(), items: [] });
    expect(p).toEqual([{ key: "items", text: "ยังไม่มีรายการสินค้า", target: "items" }]);
  });

  it("a nameless line (blank or only spaces) targets that line's card", () => {
    const q = { ...complete(), items: [{ id: "x1", name: "  ", qty: 1, unitPrice: 10 }] };
    const p = quoteProblems(q);
    expect(p.map((x) => x.text)).toEqual(["รายการที่ 1: ยังไม่มีชื่อ"]);
    expect(p[0].target).toBe("item:x1");
    expect(quoteProblems({ ...q, items: [{ id: "x1", name: "", qty: 1, unitPrice: 10 }] })).toHaveLength(1);
  });

  it("a quantity of 0 (or below, or not a number) is reported", () => {
    for (const qty of [0, -1, Number.NaN]) {
      const q = { ...complete(), items: [{ id: "x1", name: "เครื่อง", qty, unitPrice: 10 }] };
      expect(texts(q)).toEqual(["รายการที่ 1: จำนวนเป็น 0"]);
    }
    const ok = { ...complete(), items: [{ id: "x1", name: "เครื่อง", qty: 0.5, unitPrice: 10 }] };
    expect(quoteProblems(ok)).toEqual([]);
  });

  it("a price of 0 (or below, or not a number) is reported", () => {
    for (const unitPrice of [0, -5, Number.NaN]) {
      const q = { ...complete(), items: [{ id: "x1", name: "เครื่อง", qty: 1, unitPrice }] };
      const p = quoteProblems(q);
      expect(p.map((x) => x.text)).toEqual(["รายการที่ 1: ราคาเป็น 0"]);
      expect(p[0].target).toBe("item:x1");
    }
  });

  it("a line with everything wrong gives three problems, name then quantity then price", () => {
    const q = { ...complete(), items: [{ id: "z", name: "", qty: 0, unitPrice: 0 }] };
    expect(texts(q)).toEqual(["รายการที่ 1: ยังไม่มีชื่อ", "รายการที่ 1: จำนวนเป็น 0", "รายการที่ 1: ราคาเป็น 0"]);
  });

  it("numbers lines from 1 in their order, and skips the good ones", () => {
    const q = {
      ...complete(),
      items: [
        { id: "a", name: "ดี", qty: 1, unitPrice: 10 },
        { id: "b", name: "", qty: 1, unitPrice: 10 },
        { id: "c", name: "ดี", qty: 1, unitPrice: 10 },
        { id: "d", name: "ดี", qty: 1, unitPrice: 0 },
      ],
    };
    const p = quoteProblems(q);
    expect(p.map((x) => [x.text, x.target])).toEqual([
      ["รายการที่ 2: ยังไม่มีชื่อ", "item:b"],
      ["รายการที่ 4: ราคาเป็น 0", "item:d"],
    ]);
  });

  it("every problem has its own key", () => {
    const q = {
      ...complete(),
      customerContact: "",
      customerCompany: "",
      sellerName: "",
      docNo: "",
      items: [
        { id: "a", name: "", qty: 0, unitPrice: 0 },
        { id: "b", name: "", qty: 0, unitPrice: 0 },
      ],
    };
    const keys = quoteProblems(q).map((p) => p.key);
    expect(keys.length).toBe(10);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("quoteProblems — the salesperson and the document", () => {
  it("a blank salesperson is reported", () => {
    expect(quoteProblems({ ...complete(), sellerName: " " })).toEqual([
      { key: "seller", text: "ยังไม่ได้ใส่ชื่อพนักงานขาย", target: "seller" },
    ]);
  });

  it("a blank number, or a blank date, is ONE problem", () => {
    const one = [{ key: "document", text: "ยังไม่มีเลขที่หรือวันที่", target: "document" }];
    expect(quoteProblems({ ...complete(), docNo: "  " })).toEqual(one);
    expect(quoteProblems({ ...complete(), docDate: "" })).toEqual(one);
    expect(quoteProblems({ ...complete(), docNo: "", docDate: "" })).toEqual(one);
  });
});

describe("quoteProblems — order", () => {
  it("the contact, the company, items, each line, salesperson, document", () => {
    const q: QuoteCheckInput = {
      customerContact: "",
      customerCompany: "",
      items: [{ id: "a", name: "", qty: 1, unitPrice: 1 }],
      sellerName: "",
      docNo: "",
      docDate: "",
    };
    expect(texts(q)).toEqual([
      "ยังไม่ได้ใส่ชื่อลูกค้า (ผู้ติดต่อ)",
      "ยังไม่ได้ใส่ชื่อบริษัทลูกค้า",
      "รายการที่ 1: ยังไม่มีชื่อ",
      "ยังไม่ได้ใส่ชื่อพนักงานขาย",
      "ยังไม่มีเลขที่หรือวันที่",
    ]);
    expect(texts({ ...q, items: [] })).toEqual([
      "ยังไม่ได้ใส่ชื่อลูกค้า (ผู้ติดต่อ)",
      "ยังไม่ได้ใส่ชื่อบริษัทลูกค้า",
      "ยังไม่มีรายการสินค้า",
      "ยังไม่ได้ใส่ชื่อพนักงานขาย",
      "ยังไม่มีเลขที่หรือวันที่",
    ]);
  });

  it("does not change what it is given", () => {
    const q = { ...complete(), customerContact: "", items: [{ id: "a", name: "", qty: 0, unitPrice: 0 }] };
    const before = JSON.stringify(q);
    quoteProblems(q);
    expect(JSON.stringify(q)).toBe(before);
  });
});
