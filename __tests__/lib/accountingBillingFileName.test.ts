// @vitest-environment node
/**
 * The name "Save as PDF" suggests for a billing note: {our company}_{number}_{customer},
 * Thai kept as it is (the sample: "บริษัท โปรฟิน แล็บสเกล จำกัด_BL202612070001_คุณสมใจ.pdf").
 */
import { describe, it, expect } from "vitest";
import { billingFileBase, paperFileBase } from "@/app/lib/accounting/billingFileName";

describe("billingFileBase", () => {
  it("is our name, the number and the customer's name, joined by _", () => {
    expect(billingFileBase({ sellerName: "บริษัท โปรฟิน แล็บสเกล จำกัด", docNo: "BN2026120001", buyerName: "คุณสมใจ" })).toBe("บริษัท โปรฟิน แล็บสเกล จำกัด_BN2026120001_คุณสมใจ");
  });

  it("takes out what a file name may not hold — / \ : * ? \" < > | and line breaks — and squeezes the spaces they leave", () => {
    expect(billingFileBase({ sellerName: "A/B Co.: \"Lab\"", docNo: "BN1", buyerName: "ร้าน <ใหม่>\n| ?*" })).toBe("A B Co. Lab_BN1_ร้าน ใหม่");
  });

  it("leaves out a part that is empty rather than printing __", () => {
    expect(billingFileBase({ sellerName: "", docNo: "BN1", buyerName: "คุณสมใจ" })).toBe("BN1_คุณสมใจ");
    expect(billingFileBase({ sellerName: "เรา", docNo: null, buyerName: "" })).toBe("เรา");
  });

  it("never ends in a dot or a space (Windows would not keep it), and is never empty", () => {
    expect(billingFileBase({ sellerName: "เรา จำกัด.", docNo: "BN1", buyerName: "ลูกค้า." })).toBe("เรา จำกัด_BN1_ลูกค้า");
    expect(billingFileBase({ sellerName: "", docNo: null, buyerName: "" })).toBe("ใบวางบิล");
  });

  it("is kept to a length a file system takes (the long name of a customer is cut, the number is not)", () => {
    const name = billingFileBase({ sellerName: "ก".repeat(300), docNo: "BN2026120001", buyerName: "ข".repeat(300) });
    expect(name.length).toBeLessThanOrEqual(150);
    expect(name).toContain("BN2026120001");
  });
});

/** The invoice's file — the owner's FlowAccount sample: "บริษัท โปรฟิน แล็บสเกล จำกัด_INV202612080001_คุณสมใจ_เทสโปรเจค (เทสรายละเอียด ).pdf". */
describe("paperFileBase", () => {
  const SELLER = "บริษัท โปรฟิน แล็บสเกล จำกัด";

  it("is {our company}_{number}_{customer}_{ชื่องาน}", () => {
    expect(paperFileBase({ sellerName: SELLER, docNo: "INV202612080001", buyerName: "คุณสมใจ", projectName: "เทสโปรเจค (เทสรายละเอียด )", fallback: "ใบแจ้งหนี้" })).toBe(
      "บริษัท โปรฟิน แล็บสเกล จำกัด_INV202612080001_คุณสมใจ_เทสโปรเจค (เทสรายละเอียด )"
    );
  });

  it("leaves the project out when it is blank, missing or only spaces", () => {
    const base = { sellerName: SELLER, docNo: "INV1", buyerName: "คุณสมใจ", fallback: "ใบแจ้งหนี้" };
    expect(paperFileBase({ ...base, projectName: "" })).toBe(`${SELLER}_INV1_คุณสมใจ`);
    expect(paperFileBase({ ...base, projectName: "   " })).toBe(`${SELLER}_INV1_คุณสมใจ`);
    expect(paperFileBase({ ...base })).toBe(`${SELLER}_INV1_คุณสมใจ`);
    expect(paperFileBase({ ...base, projectName: null })).toBe(`${SELLER}_INV1_คุณสมใจ`);
  });

  it("cleans the project as it cleans the names, and cuts a long one at 60 characters", () => {
    expect(paperFileBase({ sellerName: "เรา", docNo: "INV1", buyerName: "ลูกค้า", projectName: "งาน A/B: <ใหม่>?", fallback: "x" })).toBe("เรา_INV1_ลูกค้า_งาน A B ใหม่");
    const name = paperFileBase({ sellerName: "เรา", docNo: "INV1", buyerName: "ลูกค้า", projectName: "ง".repeat(300), fallback: "x" });
    expect(name).toBe(`เรา_INV1_ลูกค้า_${"ง".repeat(60)}`);
  });

  it("is never empty: with every part blank it is the fallback it is given", () => {
    expect(paperFileBase({ sellerName: "", docNo: null, buyerName: "", projectName: "", fallback: "ใบแจ้งหนี้" })).toBe("ใบแจ้งหนี้");
    expect(paperFileBase({ sellerName: "", docNo: null, buyerName: "", fallback: "ใบวางบิล" })).toBe("ใบวางบิล");
  });

  it("billingFileBase is the same thing with no project and the fallback ใบวางบิล", () => {
    expect(billingFileBase({ sellerName: SELLER, docNo: "BL1", buyerName: "คุณสมใจ" })).toBe(paperFileBase({ sellerName: SELLER, docNo: "BL1", buyerName: "คุณสมใจ", fallback: "ใบวางบิล" }));
    expect(billingFileBase({ sellerName: "", docNo: null, buyerName: "" })).toBe("ใบวางบิล");
  });
});
