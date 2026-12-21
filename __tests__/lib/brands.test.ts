// @vitest-environment node
/**
 * The brands the shop carries (app/lib/brands.ts) and the split of a title line
 * into "brand" and "the rest". The database has no brand field, so the home
 * page's product cards read the brand off the start of the product's title.
 */
import { describe, it, expect } from "vitest";
import { BRANDS, MISSPELLINGS, correctBrandSpelling, splitBrand } from "@/app/lib/brands";

describe("BRANDS", () => {
  it("is the 18 brands, in this order", () => {
    expect([...BRANDS]).toEqual([
      "OHAUS",
      "A&D",
      "Mitutoyo",
      "IMADA",
      "Memmert",
      "Binder",
      "YASUDA",
      "GBPI",
      "NEXTECH",
      "SUMSPRING",
      "3NH",
      "COMETECH",
      "GESTER",
      "LONROY",
      "CanNeed",
      "MI-TECH",
      "Shounuo",
      "Yuanyao",
    ]);
    expect(BRANDS).toHaveLength(18);
  });
});

describe("MISSPELLINGS", () => {
  it("is the one misspelling that is in the data, each with a brand from BRANDS", () => {
    expect(MISSPELLINGS.map((pair) => [...pair])).toEqual([["OHUAS", "OHAUS"]]);
    for (const [, right] of MISSPELLINGS) expect(BRANDS as readonly string[]).toContain(right);
  });
});

describe("correctBrandSpelling", () => {
  it("writes the right spelling in place of a known misspelling, whatever the letter case", () => {
    expect(correctBrandSpelling("OHUAS Pioneer™ Analytical")).toBe("OHAUS Pioneer™ Analytical");
    expect(correctBrandSpelling("ohuas mb120")).toBe("OHAUS mb120");
    expect(correctBrandSpelling("Ohuas")).toBe("OHAUS");
  });

  it("only as a whole word: never inside a longer word", () => {
    expect(correctBrandSpelling("OHUASX")).toBe("OHUASX");
    expect(correctBrandSpelling("XOHUAS")).toBe("XOHUAS");
    expect(correctBrandSpelling("OHUAS2")).toBe("OHUAS2");
    expect(correctBrandSpelling("OHUASเครื่องชั่ง")).toBe("OHUASเครื่องชั่ง");
    expect(correctBrandSpelling("เครื่องชั่งOHUAS")).toBe("เครื่องชั่งOHUAS");
  });

  it("a word is whole when punctuation or a space is next to it, and every one is corrected", () => {
    expect(correctBrandSpelling("OHUAS-PR")).toBe("OHAUS-PR");
    expect(correctBrandSpelling("(OHUAS)")).toBe("(OHAUS)");
    expect(correctBrandSpelling("OHUAS OHUAS")).toBe("OHAUS OHAUS");
    expect(correctBrandSpelling("OHUAS/OHUAS™")).toBe("OHAUS/OHAUS™");
  });

  it("leaves everything else exactly as it is", () => {
    expect(correctBrandSpelling("OHAUS PR")).toBe("OHAUS PR");
    expect(correctBrandSpelling("")).toBe("");
    expect(correctBrandSpelling("เครื่องชั่ง")).toBe("เครื่องชั่ง");
  });
});

describe("splitBrand", () => {
  it("takes the brand off the start of the line", () => {
    expect(splitBrand("OHAUS PR Series")).toEqual({ brand: "OHAUS", rest: "PR Series" });
    expect(splitBrand("IMADA DTXS (0.5 N⋅m - 10 N⋅m)")).toEqual({ brand: "IMADA", rest: "DTXS (0.5 N⋅m - 10 N⋅m)" });
    expect(splitBrand("3NH Colorimeter")).toEqual({ brand: "3NH", rest: "Colorimeter" });
  });

  it("gives the brand as spelled in the list, whatever the letter case of the line", () => {
    expect(splitBrand("ohaus pr")).toEqual({ brand: "OHAUS", rest: "pr" });
    expect(splitBrand("MITUTOYO Series 547")).toEqual({ brand: "Mitutoyo", rest: "Series 547" });
    expect(splitBrand("canneed X")).toEqual({ brand: "CanNeed", rest: "X" });
  });

  it("a line that is only the brand leaves an empty rest", () => {
    expect(splitBrand("Mitutoyo")).toEqual({ brand: "Mitutoyo", rest: "" });
  });

  it("drops the spaces and separators between the brand and the rest", () => {
    expect(splitBrand("OHAUS   PR")).toEqual({ brand: "OHAUS", rest: "PR" });
    expect(splitBrand("Binder - FD Series")).toEqual({ brand: "Binder", rest: "FD Series" });
    expect(splitBrand("Binder: FD Series")).toEqual({ brand: "Binder", rest: "FD Series" });
    expect(splitBrand("A&D | EK-i Series")).toEqual({ brand: "A&D", rest: "EK-i Series" });
    expect(splitBrand("Memmert, WTB")).toEqual({ brand: "Memmert", rest: "WTB" });
    expect(splitBrand("OHAUS® Defender 3000")).toEqual({ brand: "OHAUS", rest: "Defender 3000" });
  });

  it("a brand with a hyphen or an ampersand in it is still found", () => {
    expect(splitBrand("MI-TECH XYZ")).toEqual({ brand: "MI-TECH", rest: "XYZ" });
    expect(splitBrand("A&D EK-i")).toEqual({ brand: "A&D", rest: "EK-i" });
  });

  it("never when the brand is followed by another letter or a digit", () => {
    expect(splitBrand("Binderoid X")).toEqual({ brand: null, rest: "Binderoid X" });
    expect(splitBrand("OHAUS2 PR")).toEqual({ brand: null, rest: "OHAUS2 PR" });
    expect(splitBrand("3NHX")).toEqual({ brand: null, rest: "3NHX" });
    expect(splitBrand("OHAUSเครื่องชั่ง")).toEqual({ brand: null, rest: "OHAUSเครื่องชั่ง" });
  });

  // 13 of the shop's 14 OHAUS products are spelled "OHUAS" in the data, the way the
  // admin typed them. Until the titles are corrected by hand, the brand is read
  // through a small table of known misspellings, with the same word-boundary rule.
  it("reads the misspelling that really is in the data as the right brand", () => {
    expect(splitBrand("OHUAS  Defender™ 3000 Washdown - i-D33")).toEqual({
      brand: "OHAUS",
      rest: "Defender™ 3000 Washdown - i-D33",
    });
    expect(splitBrand("OHUAS Defender™ 3000")).toEqual({ brand: "OHAUS", rest: "Defender™ 3000" });
    expect(splitBrand("ohuas pr")).toEqual({ brand: "OHAUS", rest: "pr" });
    expect(splitBrand("OHUAS")).toEqual({ brand: "OHAUS", rest: "" });
    expect(splitBrand("OHUAS® MB120")).toEqual({ brand: "OHAUS", rest: "MB120" });
  });

  it("the misspelling follows the same word-boundary rule as a brand", () => {
    expect(splitBrand("OHUASX PR")).toEqual({ brand: null, rest: "OHUASX PR" });
    expect(splitBrand("OHUAS2 PR")).toEqual({ brand: null, rest: "OHUAS2 PR" });
    expect(splitBrand("OHUASเครื่องชั่ง")).toEqual({ brand: null, rest: "OHUASเครื่องชั่ง" });
    expect(splitBrand("เครื่องชั่ง OHUAS")).toEqual({ brand: null, rest: "เครื่องชั่ง OHUAS" });
  });

  it("only at the start, not in the middle of the line", () => {
    expect(splitBrand("เครื่องชั่ง OHAUS")).toEqual({ brand: null, rest: "เครื่องชั่ง OHAUS" });
  });

  it("an empty line has no brand", () => {
    expect(splitBrand("")).toEqual({ brand: null, rest: "" });
  });
});
