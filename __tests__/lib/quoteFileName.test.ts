/**
 * The file name a quotation goes by (app/quotation/quoteFileName.ts): the image
 * PDF saves as `<base>.pdf`, and the print dialog's "Save as PDF" suggests the
 * same base (it names the file after the page's title).
 */
import { describe, it, expect } from "vitest";
import { quoteFileBase } from "@/app/quotation/quoteFileName";

describe("quoteFileBase", () => {
  it("is Quotation-<number>", () => {
    expect(quoteFileBase("QT250926-7")).toBe("Quotation-QT250926-7");
    expect(quoteFileBase("QT031126-30v1")).toBe("Quotation-QT031126-30v1");
  });

  it("keeps letters, digits, dots, hyphens and underscores, and turns anything else into _", () => {
    expect(quoteFileBase("QT 12/3")).toBe("Quotation-QT_12_3");
    expect(quoteFileBase("a.b-c_d")).toBe("Quotation-a.b-c_d");
    expect(quoteFileBase('x:y*z?"<>|\\')).toBe("Quotation-x_y_z______");
  });

  it("falls back to 'document' with no number", () => {
    expect(quoteFileBase("")).toBe("Quotation-document");
    expect(quoteFileBase(undefined)).toBe("Quotation-document");
  });
});
