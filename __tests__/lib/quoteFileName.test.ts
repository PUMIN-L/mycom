// @vitest-environment node
/**
 * The file name a quotation goes by (app/quotation/quoteFileName.ts): `{number}_{item}_{customer's company}`
 * (the owner, 2026-12-10). The image PDF saves as `<base>.pdf`, and the print dialog's "Save as PDF" suggests
 * the same base (Chrome names the file after the page's title).
 */
import { describe, it, expect } from "vitest";
import { quoteFileBase } from "@/app/quotation/quoteFileName";

const line = (name: string) => ({ name });

describe("quoteFileBase", () => {
  it("is the owner's example: number, then the first item and how many more, then the company", () => {
    expect(
      quoteFileBase({
        docNo: "QT101226-1",
        items: [line("เครื่องวัดความหนา"), line("เครื่องชั่ง"), line("ตุ้มน้ำหนัก")],
        customerCompany: "บริษัท เอ จำกัด",
        customerContact: "คุณสมชาย",
      })
    ).toBe("QT101226-1_เครื่องวัดความหนา และอีก 2 รายการ_บริษัท เอ จำกัด");
  });

  it("one item: just its name — no 'และอีก'", () => {
    expect(quoteFileBase({ docNo: "QT101226-1", items: [line("เครื่องวัดความหนา")], customerCompany: "บริษัท เอ จำกัด", customerContact: "" })).toBe(
      "QT101226-1_เครื่องวัดความหนา_บริษัท เอ จำกัด"
    );
  });

  it("two items: และอีก 1 รายการ", () => {
    expect(quoteFileBase({ docNo: "QT1", items: [line("A"), line("B")], customerCompany: "C", customerContact: "" })).toBe("QT1_A และอีก 1 รายการ_C");
  });

  it("counts only the lines that have a name — blank ones between named ones are skipped, not counted", () => {
    expect(
      quoteFileBase({
        docNo: "QT1",
        items: [line(""), line("เครื่องชั่ง"), line("   "), line("ตุ้ม"), line("\n"), line("ถาด")],
        customerCompany: "บริษัท เอ จำกัด",
      })
    ).toBe("QT1_เครื่องชั่ง และอีก 2 รายการ_บริษัท เอ จำกัด");
    // A name that is blank only after cleaning (nothing a file name may hold) is blank too.
    expect(quoteFileBase({ docNo: "QT1", items: [line('/:*?"'), line("ตุ้ม")], customerCompany: "ก" })).toBe("QT1_ตุ้ม_ก");
    // Only one named line out of several → no 'และอีก'.
    expect(quoteFileBase({ docNo: "QT1", items: [line(""), line(""), line("ตุ้ม")], customerCompany: "ก" })).toBe("QT1_ตุ้ม_ก");
  });

  it("no items, no named item, or items that are not an array: the item part is left out", () => {
    expect(quoteFileBase({ docNo: "QT1", items: [], customerCompany: "ก" })).toBe("QT1_ก");
    expect(quoteFileBase({ docNo: "QT1", items: [line(""), line("  ")], customerCompany: "ก" })).toBe("QT1_ก");
    expect(quoteFileBase({ docNo: "QT1", customerCompany: "ก" })).toBe("QT1_ก");
    expect(quoteFileBase({ docNo: "QT1", items: null, customerCompany: "ก" })).toBe("QT1_ก");
    expect(quoteFileBase({ docNo: "QT1", items: "เครื่องชั่ง" as never, customerCompany: "ก" })).toBe("QT1_ก");
    expect(quoteFileBase({ docNo: "QT1", items: { 0: line("x"), length: 1 } as never, customerCompany: "ก" })).toBe("QT1_ก");
    // A damaged line inside the array is skipped, not a crash.
    expect(quoteFileBase({ docNo: "QT1", items: [null, undefined, 5, {}, line("ตุ้ม")] as never, customerCompany: "ก" })).toBe("QT1_ตุ้ม_ก");
  });

  it("no company: the contact's name stands in; the company wins when there is one", () => {
    expect(quoteFileBase({ docNo: "QT1", items: [line("ตุ้ม")], customerCompany: "", customerContact: "คุณสมชาย" })).toBe("QT1_ตุ้ม_คุณสมชาย");
    expect(quoteFileBase({ docNo: "QT1", items: [line("ตุ้ม")], customerCompany: "   ", customerContact: "คุณสมชาย" })).toBe("QT1_ตุ้ม_คุณสมชาย");
    expect(quoteFileBase({ docNo: "QT1", items: [line("ตุ้ม")], customerCompany: null, customerContact: "คุณสมชาย" })).toBe("QT1_ตุ้ม_คุณสมชาย");
    expect(quoteFileBase({ docNo: "QT1", items: [line("ตุ้ม")], customerCompany: "บริษัท เอ", customerContact: "คุณสมชาย" })).toBe("QT1_ตุ้ม_บริษัท เอ");
    // A company that is only unsafe characters is no company.
    expect(quoteFileBase({ docNo: "QT1", items: [line("ตุ้ม")], customerCompany: "/?", customerContact: "คุณสมชาย" })).toBe("QT1_ตุ้ม_คุณสมชาย");
  });

  it("neither company nor contact: the customer part is left out", () => {
    expect(quoteFileBase({ docNo: "QT1", items: [line("ตุ้ม")], customerCompany: "", customerContact: "" })).toBe("QT1_ตุ้ม");
    expect(quoteFileBase({ docNo: "QT1", items: [line("ตุ้ม")] })).toBe("QT1_ตุ้ม");
    expect(quoteFileBase({ docNo: "QT1", items: [line("ตุ้ม")], customerCompany: null, customerContact: null })).toBe("QT1_ตุ้ม");
  });

  it("no number: ใบเสนอราคา stands in, and the rest follows", () => {
    expect(quoteFileBase({ docNo: "", items: [line("ตุ้ม")], customerCompany: "บริษัท เอ" })).toBe("ใบเสนอราคา_ตุ้ม_บริษัท เอ");
    expect(quoteFileBase({ docNo: null, items: [line("ตุ้ม")], customerCompany: "บริษัท เอ" })).toBe("ใบเสนอราคา_ตุ้ม_บริษัท เอ");
    expect(quoteFileBase({ items: [], customerCompany: "บริษัท เอ" })).toBe("ใบเสนอราคา_บริษัท เอ");
  });

  it("everything missing: just ใบเสนอราคา — never empty, never 'Quotation-'", () => {
    expect(quoteFileBase({})).toBe("ใบเสนอราคา");
    expect(quoteFileBase({ docNo: "", items: [], customerCompany: "", customerContact: "" })).toBe("ใบเสนอราคา");
    expect(quoteFileBase({ docNo: null, items: null, customerCompany: null, customerContact: null })).toBe("ใบเสนอราคา");
  });

  it("takes out what a file name may not hold — in the number, an item and the customer — and the line breaks", () => {
    expect(quoteFileBase({ docNo: "QT 12/3", items: [line("เครื่อง A/B: <รุ่น>\nใหม่ | ?*")], customerCompany: "ร้าน \"ก\"\r\nสาขา 2" })).toBe(
      "QT 12 3_เครื่อง A B รุ่น ใหม่_ร้าน ก สาขา 2"
    );
    expect(quoteFileBase({ docNo: 'x:y*z?"<>|\\' })).toBe("x y z");
  });

  it("an item name or a company ending in a dot loses the dot only at the end ('Co., Ltd.' keeps its comma and inner dots)", () => {
    expect(quoteFileBase({ docNo: "QT1", items: [line("เครื่องชั่ง 3.5 กก.")], customerCompany: "A Co., Ltd." })).toBe("QT1_เครื่องชั่ง 3.5 กก_A Co., Ltd");
    expect(quoteFileBase({ docNo: "QT1.", customerContact: "คุณสมชาย." })).toBe("QT1_คุณสมชาย");
  });

  it("a long name is cut at 60 and the 'และอีก N รายการ' after it is never cut", () => {
    const long = "ก".repeat(200);
    const name = quoteFileBase({ docNo: "QT1", items: [line(long), line("ข"), line("ค")], customerCompany: "บริษัท เอ" });
    expect(name).toBe(`QT1_${"ก".repeat(60)} และอีก 2 รายการ_บริษัท เอ`);
    // One item only: cut at 60, nothing after it.
    expect(quoteFileBase({ docNo: "QT1", items: [line(long)], customerCompany: "บริษัท เอ" })).toBe(`QT1_${"ก".repeat(60)}_บริษัท เอ`);
  });

  it("a long company is cut at 60, a long number at 40, and the whole name stays well inside what a file system takes", () => {
    const name = quoteFileBase({ docNo: "N".repeat(100), items: [line("ก".repeat(200)), line("ข")], customerCompany: "ค".repeat(300) });
    expect(name).toBe(`${"N".repeat(40)}_${"ก".repeat(60)} และอีก 1 รายการ_${"ค".repeat(60)}`);
    expect(name.length).toBeLessThanOrEqual(200);
  });

  it("an emoji at the cut is dropped whole rather than left as half (a name with a lone surrogate is not a valid file name)", () => {
    const itemName = "ก".repeat(59) + "😀" + "ข".repeat(5);
    const name = quoteFileBase({ docNo: "QT1", items: [line(itemName), line("x")], customerCompany: "ก".repeat(59) + "😀" });
    expect(name).toBe(`QT1_${"ก".repeat(59)} และอีก 1 รายการ_${"ก".repeat(59)}`);
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(name)).toBe(false);
  });

  it("the same data gives the same name every time (the page calls it on every keystroke)", () => {
    const q = { docNo: "QT1", items: [line("ตุ้ม"), line("ถาด")], customerCompany: "บริษัท เอ", customerContact: "" };
    expect(quoteFileBase(q)).toBe(quoteFileBase(q));
    // …and it does not change what it was given.
    expect(q.items).toEqual([line("ตุ้ม"), line("ถาด")]);
  });
});
