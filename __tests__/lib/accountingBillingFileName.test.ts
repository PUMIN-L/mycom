// @vitest-environment node
/**
 * The name "Save as PDF" suggests for a billing note: {our company}_{number}_{customer},
 * Thai kept as it is (the sample: "บริษัท โปรฟิน แล็บสเกล จำกัด_BL202612070001_คุณสมใจ.pdf").
 */
import { describe, it, expect } from "vitest";
import { billingFileBase } from "@/app/lib/accounting/billingFileName";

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
