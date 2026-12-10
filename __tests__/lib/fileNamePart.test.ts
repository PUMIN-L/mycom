// @vitest-environment node
/**
 * One piece of a file name (app/lib/fileNamePart.ts) — shared by the billing note / invoice's name
 * (billingFileName.ts) and the quotation's (quoteFileName.ts): Thai kept as it is, what a file name may not
 * hold turned into a space, never ending in a dot or a space, cut at `max` — and never cut through an emoji.
 */
import { describe, it, expect } from "vitest";
import { safeFileNamePart } from "@/app/lib/fileNamePart";

describe("safeFileNamePart", () => {
  it("keeps Thai, letters, digits and the usual punctuation as they are", () => {
    expect(safeFileNamePart("บริษัท โปรฟิน แล็บสเกล จำกัด", 60)).toBe("บริษัท โปรฟิน แล็บสเกล จำกัด");
    expect(safeFileNamePart("QT101226-1 (v2), ราคา 3.5 กก.", 60)).toBe("QT101226-1 (v2), ราคา 3.5 กก");
  });

  it("turns / \\ : * ? \" < > | and control characters (line breaks, tabs) into a space, and squeezes the spaces", () => {
    expect(safeFileNamePart("A/B Co.: \"Lab\"", 60)).toBe("A B Co. Lab");
    expect(safeFileNamePart("ร้าน <ใหม่>\n| ?*", 60)).toBe("ร้าน ใหม่");
    expect(safeFileNamePart("a\tb\r\nc\u0000d", 60)).toBe("a b c d");
    expect(safeFileNamePart("  many    spaces   here ", 60)).toBe("many spaces here");
  });

  it("never ends in a dot or a space (Windows would drop it), but keeps the dots inside", () => {
    expect(safeFileNamePart("บริษัท เอ จำกัด.", 60)).toBe("บริษัท เอ จำกัด");
    expect(safeFileNamePart("Co., Ltd.", 60)).toBe("Co., Ltd");
    expect(safeFileNamePart("x . . .", 60)).toBe("x");
    expect(safeFileNamePart("...", 60)).toBe("");
  });

  it("is empty for nothing at all — null, undefined, blank, only unsafe characters", () => {
    expect(safeFileNamePart(null, 60)).toBe("");
    expect(safeFileNamePart(undefined, 60)).toBe("");
    expect(safeFileNamePart("", 60)).toBe("");
    expect(safeFileNamePart("   ", 60)).toBe("");
    expect(safeFileNamePart('/\\:*?"<>|', 60)).toBe("");
  });

  it("is cut at max, and the cut never leaves a dot or a space at the end", () => {
    expect(safeFileNamePart("ก".repeat(200), 60)).toBe("ก".repeat(60));
    expect(safeFileNamePart("abc def", 4)).toBe("abc");
    expect(safeFileNamePart("abc.def", 4)).toBe("abc");
  });

  it("never leaves half an emoji at the cut (a lone high surrogate is dropped)", () => {
    // 59 letters + one emoji (two UTF-16 units): a cut at 60 would keep only its first half.
    const text = "ก".repeat(59) + "😀" + "ข".repeat(10);
    const cut = safeFileNamePart(text, 60);
    expect(cut).toBe("ก".repeat(59));
    // No lone surrogate anywhere in the result.
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(cut)).toBe(false);
    // The same emoji, when it fits whole, stays whole.
    expect(safeFileNamePart("ก".repeat(58) + "😀" + "ข".repeat(10), 60)).toBe("ก".repeat(58) + "😀");
    // An emoji that ends the text is not cut at all.
    expect(safeFileNamePart("ราคา 😀", 60)).toBe("ราคา 😀");
  });

  it("a cut through an emoji that leaves a space or a dot behind it drops those as well", () => {
    expect(safeFileNamePart("ab " + "😀", 4)).toBe("ab");
    expect(safeFileNamePart("ab." + "😀", 4)).toBe("ab");
  });

  it("takes a number as text (an old record may hold one)", () => {
    expect(safeFileNamePart(101226 as never, 40)).toBe("101226");
  });
});
