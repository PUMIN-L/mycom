// @vitest-environment node
/**
 * The search on /products (app/lib/catalogSearch.ts): what a visitor typed
 * into the box on the home page or on /products, cleaned, and the products it
 * finds. Pure — it runs in the browser over the catalog the page already holds.
 */
import { describe, it, expect } from "vitest";
import { cleanQuery, searchCatalog, SEARCH_DELAY_MS } from "@/app/lib/catalogSearch";
import type { CatalogProduct, CatalogSection } from "@/app/lib/catalogPages";

describe("SEARCH_DELAY_MS", () => {
  it("is half a second: the pause after the last key before the search runs", () => {
    expect(SEARCH_DELAY_MS).toBe(500);
  });
});

describe("cleanQuery", () => {
  it("is empty for nothing", () => {
    expect(cleanQuery(null)).toBe("");
    expect(cleanQuery(undefined)).toBe("");
    expect(cleanQuery("")).toBe("");
    expect(cleanQuery("   \t\n ")).toBe("");
  });

  it("trims and collapses every kind of space into one", () => {
    expect(cleanQuery("  ohaus   pr \t series\n")).toBe("ohaus pr series");
    expect(cleanQuery("a\u00a0\u00a0b")).toBe("a b");
  });

  it("is NFKC: wide letters and compatibility forms become the plain ones", () => {
    expect(cleanQuery("ＯＨＡＵＳ　ＰＲ")).toBe("OHAUS PR");
    expect(cleanQuery("５００ｇ")).toBe("500g");
  });

  it("is at most 100 code points — a code point is never cut in half", () => {
    expect([...cleanQuery("x".repeat(250))]).toHaveLength(100);
    const emoji = cleanQuery("😀".repeat(150));
    expect([...emoji]).toHaveLength(100);
    expect(emoji).toBe("😀".repeat(100));
    // The cut may leave a space at the end: it goes too.
    expect(cleanQuery(`${"y".repeat(99)} z`)).toBe("y".repeat(99));
  });

  it("keeps Thai and punctuation as they are", () => {
    expect(cleanQuery("เครื่องชั่ง (0.1 g)")).toBe("เครื่องชั่ง (0.1 g)");
  });
});

const product = (id: string, over: Partial<CatalogProduct> = {}): CatalogProduct => ({
  id,
  image: "",
  title_th: "",
  title_en: "",
  title_zh: "",
  desc_th: "",
  desc_en: "",
  desc_zh: "",
  ...over,
});

const section = (
  id: number,
  name_th: string,
  name_en: string,
  products: CatalogProduct[],
  name_zh = ""
): CatalogSection => ({ id, path: `/products/${id}`, name_th, name_en, name_zh, products });

const ids = (found: CatalogProduct[]) => found.map((p) => p.id);

describe("searchCatalog — what is found", () => {
  const sections = [
    section(1, "เครื่องชั่ง", "Balances", [
      product("pr", { title_th: "OHAUS\nPR Series Analytical", title_en: "OHAUS PR Series Analytical", title_zh: "奥豪斯 分析天平" }),
      product("ek", { title_th: "A&D EK-i Series", desc_th: "เครื่องชั่งดิจิทัลแบบพกพา" }),
    ]),
    section(2, "เครื่องวัดแรงบิด", "Torque Testers", [
      product("dls", { title_th: "DLS-07 Torque Gauge" }),
      product("zts", { title_en: "ZTS (2N – 5,000N)" }),
    ]),
  ];

  it("finds a word in a product's title, in any language, whatever the letter case", () => {
    expect(ids(searchCatalog(sections, "ohaus"))).toEqual(["pr"]);
    expect(ids(searchCatalog(sections, "OHAUS"))).toEqual(["pr"]);
    expect(ids(searchCatalog(sections, "奥豪斯"))).toEqual(["pr"]);
    expect(ids(searchCatalog(sections, "series"))).toEqual(["pr", "ek"]);
  });

  it("every word must be found (AND), in any order", () => {
    expect(ids(searchCatalog(sections, "pr analytical"))).toEqual(["pr"]);
    expect(ids(searchCatalog(sections, "analytical pr"))).toEqual(["pr"]);
    expect(searchCatalog(sections, "pr gauge")).toEqual([]);
  });

  it("also looks in the category's names", () => {
    expect(ids(searchCatalog(sections, "balances"))).toEqual(["pr", "ek"]);
    expect(ids(searchCatalog(sections, "เครื่องวัดแรงบิด"))).toEqual(["dls", "zts"]);
    // one word from the title, one from the category's name
    expect(ids(searchCatalog(sections, "gauge testers"))).toEqual(["dls"]);
  });

  it("also looks in the short descriptions", () => {
    expect(ids(searchCatalog(sections, "พกพา"))).toEqual(["ek"]);
  });

  it("is NFKC and lower case on both sides", () => {
    expect(ids(searchCatalog(sections, "ＯＨＡＵＳ"))).toEqual(["pr"]);
    const wide = [section(1, "x", "y", [product("w", { title_en: "ＮＥＸＴＥＣＨ Ｘ１" })])];
    expect(ids(searchCatalog(wide, "nextech x1"))).toEqual(["w"]);
  });

  it("a word of three or more letters or digits also matches with the punctuation left out", () => {
    expect(ids(searchCatalog(sections, "dls07"))).toEqual(["dls"]); // DLS-07
    expect(ids(searchCatalog(sections, "DLS 07"))).toEqual(["dls"]); // as two words, each found
    expect(ids(searchCatalog(sections, "zts"))).toEqual(["zts"]);
    expect(ids(searchCatalog(sections, "zts2n"))).toEqual(["zts"]); // ZTS (2N – 5,000N)
    expect(ids(searchCatalog(sections, "eki"))).toEqual(["ek"]); // EK-i
    expect(ids(searchCatalog(sections, "a&d"))).toEqual(["ek"]);
    expect(ids(searchCatalog(sections, "5000n"))).toEqual(["zts"]);
  });

  it("a word of one or two does not get that, and a gap that is not there is not made up", () => {
    expect(searchCatalog(sections, "s0")).toEqual([]); // "DLS-07" has no "s0" as written
    expect(searchCatalog(sections, "zts5000n")).toEqual([]); // "2N" is between them
  });

  it("never across two fields", () => {
    const split = [section(1, "07 Series", "Series 07", [product("a", { title_en: "DLS" })])];
    expect(searchCatalog(split, "dls07")).toEqual([]);
    expect(searchCatalog(split, "dls 07")).toHaveLength(1); // two words, each in a field of its own: found
    const apart = [section(1, "x", "y", [product("b", { title_en: "DLS", desc_en: "07 test" })])];
    expect(searchCatalog(apart, "dls07")).toEqual([]);
  });

  it("returns the very objects of the catalog", () => {
    const [found] = searchCatalog(sections, "ohaus");
    expect(found).toBe(sections[0].products[0]);
  });

  it("is empty for an empty catalog, and for a word nothing has", () => {
    expect(searchCatalog([], "ohaus")).toEqual([]);
    expect(searchCatalog(sections, "nothing-like-this")).toEqual([]);
  });

  it("is empty for a query with no letter or digit at all", () => {
    expect(searchCatalog(sections, "")).toEqual([]);
    expect(searchCatalog(sections, "   ")).toEqual([]);
    expect(searchCatalog(sections, "---")).toEqual([]);
    expect(searchCatalog(sections, "( ) ?!")).toEqual([]);
  });
});

// 13 of the shop's 14 OHAUS products are spelled "OHUAS" in the data. Until the
// titles are corrected by hand, a visitor who types the right spelling must find
// them, and one who types the wrong one too. Nothing is shown corrected: the
// products come back exactly as they are.
describe("searchCatalog — the OHUAS misspelling in the data", () => {
  const sections = [
    section(1, "เครื่องชั่ง", "Balances", [
      product("right", { title_th: "OHAUS\nPR Series", title_en: "OHAUS PR Series" }),
      product("wrong-1", { title_th: "OHUAS  Pioneer™ Analytical", title_en: "OHUAS  Pioneer™ Analytical" }),
      product("wrong-2", { title_en: "OHUAS  MB120" }),
      product("hyphen", { title_en: "OHUAS-EX Series" }),
      product("longer-word", { title_en: "OHUASX Special" }),
      product("other", { title_en: "A&D EK-i Series" }),
      product("desc", { title_en: "Moisture analyzer", desc_en: "Made by OHUAS since 1907" }),
    ]),
    section(2, "OHUAS Spare parts", "Spare parts", [product("category", { title_en: "Pan" })]),
  ];

  it("the right spelling finds the products spelled either way, in the catalog's order", () => {
    expect(ids(searchCatalog(sections, "ohaus"))).toEqual(["right", "wrong-1", "wrong-2", "hyphen", "category", "desc"]);
    expect(ids(searchCatalog(sections, "OHAUS"))).toEqual(ids(searchCatalog(sections, "ohaus")));
    expect(ids(searchCatalog(sections, "ＯＨＡＵＳ"))).toEqual(ids(searchCatalog(sections, "ohaus")));
  });

  it("the wrong spelling finds the same products, in the same order", () => {
    expect(ids(searchCatalog(sections, "ohuas"))).toEqual(ids(searchCatalog(sections, "ohaus")));
    expect(ids(searchCatalog(sections, "OHUAS"))).toEqual(ids(searchCatalog(sections, "ohaus")));
  });

  it("works with another word beside it, either spelling", () => {
    expect(ids(searchCatalog(sections, "ohaus pioneer"))).toEqual(["wrong-1"]);
    expect(ids(searchCatalog(sections, "ohuas pioneer"))).toEqual(["wrong-1"]);
    expect(ids(searchCatalog(sections, "ohaus series"))).toEqual(["right", "hyphen"]);
    expect(ids(searchCatalog(sections, "mb120 ohuas"))).toEqual(["wrong-2"]);
  });

  it("the word is also corrected in the form with the punctuation left out", () => {
    // "OHUAS-EX" is "OHAUS-EX": the punctuation-free "ohausex" finds it.
    expect(ids(searchCatalog(sections, "ohausex"))).toEqual(["hyphen"]);
    expect(ids(searchCatalog(sections, "ohuas-ex"))).toEqual(["hyphen"]);
    expect(ids(searchCatalog(sections, "ohauspioneer"))).toEqual(["wrong-1"]);
  });

  it("a partial word finds the misspelled ones too, because the titles are read as the right spelling", () => {
    expect(ids(searchCatalog(sections, "oha"))).toEqual(["right", "wrong-1", "wrong-2", "hyphen", "category", "desc"]);
  });

  it("never inside a longer word: OHUASX is its own word", () => {
    expect(ids(searchCatalog(sections, "ohuasx"))).toEqual(["longer-word"]);
    expect(ids(searchCatalog(sections, "ohausx"))).toEqual([]);
    // and OHUASX is not found as OHAUS
    expect(ids(searchCatalog(sections, "ohaus"))).not.toContain("longer-word");
  });

  it("the tiers keep their order: titles first (right or wrong spelling alike), then the category's name, then the descriptions", () => {
    expect(ids(searchCatalog(sections, "ohuas"))).toEqual([
      "right", // title
      "wrong-1", // title, misspelled
      "wrong-2", // title, misspelled
      "hyphen", // title, misspelled, next to a hyphen
      "category", // only the category's name has it
      "desc", // only the description has it
    ]);
  });

  it("returns the products as they are in the catalog: the misspelling is not corrected in what is shown", () => {
    const found = searchCatalog(sections, "ohaus");
    const wrong = found.find((p) => p.id === "wrong-1")!;
    expect(wrong).toBe(sections[0].products[1]);
    expect(wrong.title_en).toBe("OHUAS  Pioneer™ Analytical");
    expect(wrong.title_th).toBe("OHUAS  Pioneer™ Analytical");
  });
});

describe("searchCatalog — the order", () => {
  const sections = [
    section(1, "เครื่องชั่ง", "Scales", [
      product("desc-only", { title_en: "Alpha", desc_en: "a red scale for labs" }),
      product("title-1", { title_en: "Red scale one" }),
    ]),
    section(2, "Red things", "Red things", [
      product("category-only", { title_en: "Gamma scale" }),
      product("title-2", { title_en: "Scale two red" }),
      product("mixed", { title_en: "Mixed scale" }),
    ]),
  ];

  it("the titles first, then the titles and category names together, then the rest — the catalog's order inside each", () => {
    expect(ids(searchCatalog(sections, "red scale"))).toEqual([
      "title-1", // both words in the title
      "title-2", // both words in the title
      "category-only", // "scale" in the title, "red" in the category's name
      "mixed", // the same
      "desc-only", // "red" only in the description
    ]);
  });

  it("a product is listed once", () => {
    const found = ids(searchCatalog(sections, "scale"));
    expect(new Set(found).size).toBe(found.length);
  });
});
