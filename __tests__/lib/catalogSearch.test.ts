// @vitest-environment node
/**
 * The search on /products (app/lib/catalogSearch.ts): what a visitor typed
 * into the box on the home page or on /products, cleaned, and the products it
 * finds. Pure — it runs in the browser over the catalog the page already holds.
 */
import { describe, it, expect } from "vitest";
import { cleanQuery, searchCatalog, searchableText, SEARCH_DELAY_MS } from "@/app/lib/catalogSearch";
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

// ── The text of a product's own pages (the fourth tier) ────────────────────────
//
// `texts[productId]` is what the product's pages say, already through
// searchableText (lib/catalogIndex.ts builds it). The words are looked for in
// it by other rules than in the names: the texts are long and mostly English,
// and a plain "contains" gives nonsense ("iso" in "comparison").

describe("searchableText", () => {
  it("is NFKC, lower case, and every run of white space one space", () => {
    expect(searchableText("ＯＨＡＵＳ  PR\n\tSeries")).toBe("ohaus pr series");
    expect(searchableText("a\u00a0\u00a0b")).toBe("a b");
    expect(searchableText("")).toBe("");
  });

  it("removes the zero-width characters (a Thai word is often written with one inside)", () => {
    expect(searchableText("กระ\u200bดาษ")).toBe("กระดาษ");
    expect(searchableText("a\u200b\u200c\u200d\ufeffb")).toBe("ab");
  });

  it("reads a known misspelling of a brand as its right spelling, whole words only", () => {
    expect(searchableText("Weighed on OHUAS PR")).toBe("weighed on ohaus pr");
    expect(searchableText("OHUASX")).toBe("ohuasx");
  });
});

/** A catalog of one product with no names at all: only its text can be found. */
const onlyText = (text: string, query: string): string[] =>
  ids(searchCatalog([section(1, "", "", [product("p")])], query, { p: searchableText(text) }));
const finds = (text: string, query: string) => onlyText(text, query).length === 1;

describe("searchCatalog — a word in the text starts a word (Latin, Greek, digits)", () => {
  it("three or more letters or digits: a prefix is enough", () => {
    expect(finds("Sacks to ISO 2528 with a cover", "iso")).toBe(true);
    expect(finds("The calibration certificate", "calib")).toBe(true);
    expect(finds("Calibration certificate", "CALIBRATION")).toBe(true);
    expect(finds("A range of 5000 N", "500")).toBe(true);
    expect(finds("ISOLATION booth", "iso")).toBe(true);
  });

  it("never in the middle of a word: 'iso' is not in 'comparison', 'stm' is not in 'ASTM'", () => {
    expect(finds("a comparison of two", "iso")).toBe(false);
    expect(finds("ASTM D882", "stm")).toBe(false);
    expect(finds("xx-iso", "iso")).toBe(true); // after a hyphen it starts a word
  });

  it("one or two letters or digits: a whole word only", () => {
    expect(finds("a pH meter", "ph")).toBe(true);
    expect(finds("a ph-meter", "ph")).toBe(true);
    expect(finds("the phase of a wave", "ph")).toBe(false);
    expect(finds("up to 500 N of force", "n")).toBe(true);
    expect(finds("a newton is a unit", "n")).toBe(false);
    expect(finds("grade 12", "12")).toBe(true);
    expect(finds("grade 123", "12")).toBe(false);
  });

  it("a Greek word is read the same way (the micro sign becomes the Greek mu)", () => {
    expect(finds("a film of 5 μm", "µm")).toBe(true); // U+00B5 in the query
    expect(finds("a film of 5 μm", "μm")).toBe(true);
    expect(finds("a film of 5 μmol", "μm")).toBe(false);
  });

  it("with the punctuation ignored: d882 finds D-882 and D882, and D-882 finds D882", () => {
    expect(finds("ASTM D-882 and more", "d882")).toBe(true);
    expect(finds("ASTM D882 and more", "d882")).toBe(true);
    expect(finds("ASTM D 882 and more", "d882")).toBe(true); // one space between a letter and a digit
    expect(finds("ASTM D882 and more", "d-882")).toBe(true);
    expect(finds("ASTM D-882/D-882M", "d882m")).toBe(true);
    expect(finds("ASTM E 1 882", "d882")).toBe(false);
  });

  it("with one space allowed only where a letter meets a digit: iso9001, 500n", () => {
    expect(finds("certified ISO 9001 and more", "iso9001")).toBe(true);
    expect(finds("certified ISO-9001 and more", "iso9001")).toBe(true);
    expect(finds("certified ISO9001 and more", "iso9001")).toBe(true);
    expect(finds("up to 500 N", "500n")).toBe(true);
    expect(finds("up to 500N", "500n")).toBe(true);
    // two letters: no space is made up between them
    expect(finds("is one of them", "iso")).toBe(false);
    expect(finds("i s o", "iso")).toBe(false);
    // and two digits: no space either
    expect(finds("grade 5 00", "500")).toBe(false);
  });

  it("the punctuation between two letters or digits is one of - ‐ ‑ – . /", () => {
    for (const mark of ["-", "\u2010", "\u2011", "\u2013", ".", "/"]) {
      expect(finds(`ref ab${mark}cd now`, "abcd")).toBe(true);
    }
    expect(finds("ref ab,cd now", "abcd")).toBe(false);
    expect(finds("ref ab--cd now", "abcd")).toBe(false); // one mark, not two
  });

  it("a word of digits and punctuation only is looked for as written", () => {
    expect(finds("a resolution of 0.01 g", "0.01")).toBe(true);
    expect(finds("a resolution of 0.015 g", "0.01")).toBe(true);
    expect(finds("a resolution of 001 g", "0.01")).toBe(false);
    expect(finds("a resolution of 0 01 g", "0.01")).toBe(false);
    expect(finds("a resolution of 10.01 g", "0.01")).toBe(false); // not at a word start
  });

  it("is lower case on both sides, and the words need not be next to each other", () => {
    expect(finds("The Gloss METER measures", "meter")).toBe(true);
    expect(onlyText("tensile strength of a film", "film strength")).toEqual(["p"]);
    expect(onlyText("tensile strength of a film", "film nothing")).toEqual([]);
  });

  it("finds a brand under either spelling", () => {
    expect(finds("Weighed on OHUAS PR", "ohaus")).toBe(true);
    expect(finds("Weighed on OHUAS PR", "ohuas")).toBe(true);
    expect(finds("Weighed on OHAUS PR", "ohuas")).toBe(true);
    expect(finds("Weighed on OHUASX PR", "ohaus")).toBe(false);
  });
});

describe("searchCatalog — a word in the text starts a word (Thai, Chinese, the rest)", () => {
  it("is a plain contains, with three or more letters, marks or digits", () => {
    expect(finds("ทดสอบกระดาษและฟิล์ม", "กระดาษ")).toBe(true);
    expect(finds("ขยายภาพ", "ขยาย")).toBe(true);
    expect(finds("เครื่องทดสอบ", "เครื่อง")).toBe(true);
    expect(finds("ทดสอบกระดาษ", "กระ")).toBe(true);
  });

  it("a shorter one is not found: 'ยา' is in 'ขยายภาพ' by accident", () => {
    expect(finds("ขยายภาพ", "ยา")).toBe(false);
    expect(finds("ยา", "ยา")).toBe(false);
    expect(finds("ขยายภาพ", "ย")).toBe(false);
  });

  it("Han characters: two are enough, one is not", () => {
    expect(finds("塑料薄膜的拉伸试验", "塑料")).toBe(true);
    expect(finds("塑料薄膜的拉伸试验", "塑")).toBe(false);
  });

  it("a zero-width space inside a Thai word is no gap, in the text or in the query", () => {
    expect(finds("ทดสอบกระ\u200bดาษ", "กระดาษ")).toBe(true);
    expect(finds("ทดสอบกระดาษ", "กระ\u200bดาษ")).toBe(true);
  });
});

describe("searchCatalog — a query is text, never a pattern", () => {
  it("regular-expression characters are looked for as themselves", () => {
    expect(finds("see aXXb here", "a.*b")).toBe(false);
    expect(finds("see a.*b here", "a.*b")).toBe(true);
    expect(finds("see (abc) here", "(abc")).toBe(true);
    expect(finds("see abc here", "(abc")).toBe(false);
    expect(finds("path a\\ b", "a\\")).toBe(true);
    expect(finds("see a|b here", "a|b")).toBe(true);
    expect(finds("see axb here", "a|b")).toBe(false);
  });

  it("never throws, whatever is typed", () => {
    const sections = [section(1, "", "", [product("p")])];
    const texts = { p: searchableText("some text with a.*b and (abc) and [x] and \\ and 0.01") };
    for (const query of [
      "a.*b", "(", ")", "(a", "a)", "[", "[a", "a]", "\\", "a\\", "a|b", "a+", "a?", "a{2}", "a{", "a$", "^a",
      ".*", "$&", "a-", "-a", "0.", "(?", "(?<x", "\\p{L}", "*", "+a", "{1,2}", "[^a]", "\u200b", "\u200ba",
    ]) {
      expect(() => searchCatalog(sections, query, texts), query).not.toThrow();
    }
  });

  it("a query with no letter or digit finds nothing, in a text too", () => {
    expect(finds("a - b ( ) ? ! 0.01", "---")).toBe(false);
    expect(finds("a - b ( ) ? ! 0.01", "( ) ?!")).toBe(false);
  });
});

describe("searchCatalog — a long query over a long text is quick", () => {
  const hundredKilobytes = (unit: string) => unit.repeat(Math.ceil(100_000 / unit.length)).slice(0, 100_000);
  const texts = ["a", "a-", "a ", "a.", "ab", "a-b "].map((unit) => searchableText(hundredKilobytes(unit)));
  // each of these ends in something the text does not have: the match fails late
  const queries = [
    "a".repeat(100),
    `${"a".repeat(99)}b`,
    "a-".repeat(50),
    `${"a-".repeat(49)}ab`,
    `${"a ".repeat(49)}ab`.trim(),
    "a.".repeat(50),
  ];

  it("takes well under a second for each pair (a pattern that backtracks badly takes far longer)", () => {
    const sections = [section(1, "", "", [product("p")])];
    for (const text of texts) {
      for (const raw of queries) {
        const query = cleanQuery(raw);
        const started = performance.now();
        searchCatalog(sections, query, { p: text });
        const took = performance.now() - started;
        expect(took, `${query.slice(0, 12)}… over ${text.slice(0, 6)}…`).toBeLessThan(1000);
      }
    }
  });
});

describe("searchCatalog — the fourth tier: found only in the text", () => {
  const sections = [
    section(1, "เครื่องวัด", "Instruments", [
      product("name-1", { title_en: "Scale One" }),
      product("text-1", { title_en: "Alpha" }),
      product("desc-1", { title_en: "Beta", desc_en: "a scale for labs" }),
    ]),
    section(2, "อื่น ๆ", "Others", [
      product("name-2", { title_en: "Scale Two" }),
      product("text-2", { title_en: "Gamma" }),
      product("plain", { title_en: "Delta" }),
    ]),
  ];
  const texts = {
    "name-1": searchableText("a scale that weighs"),
    "text-1": searchableText("Calibrate the scale every year"),
    "text-2": searchableText("This scale is accurate"),
    plain: searchableText("nothing of interest"),
  };

  it("the names first, then the descriptions, then the text — the catalog's order inside each", () => {
    expect(ids(searchCatalog(sections, "scale", texts))).toEqual([
      "name-1", // in its title (and in its text: still the first tier, listed once)
      "name-2", // in its title
      "desc-1", // in its description
      "text-1", // only in its text
      "text-2", // only in its text
    ]);
  });

  it("without texts it is what it always was", () => {
    expect(ids(searchCatalog(sections, "scale"))).toEqual(["name-1", "name-2", "desc-1"]);
    expect(searchCatalog(sections, "scale", undefined)).toEqual(searchCatalog(sections, "scale"));
    expect(searchCatalog(sections, "scale", {})).toEqual(searchCatalog(sections, "scale"));
    expect(ids(searchCatalog(sections, "calibrate"))).toEqual([]);
  });

  it("every word may come from the name or from the text, and at least one from the text", () => {
    // "alpha" is in the title, "calibrate" only in the text
    expect(ids(searchCatalog(sections, "alpha calibrate", texts))).toEqual(["text-1"]);
    expect(ids(searchCatalog(sections, "calibrate alpha", texts))).toEqual(["text-1"]);
    // both only in the text
    expect(ids(searchCatalog(sections, "calibrate every year", texts))).toEqual(["text-1"]);
    // one of them is nowhere
    expect(ids(searchCatalog(sections, "alpha unknown", texts))).toEqual([]);
    expect(ids(searchCatalog(sections, "calibrate unknown", texts))).toEqual([]);
    // the other product's name word does not borrow this one's text
    expect(ids(searchCatalog(sections, "gamma calibrate", texts))).toEqual([]);
  });

  it("a word in the category's name and a word in the text", () => {
    expect(ids(searchCatalog(sections, "instruments calibrate", texts))).toEqual(["text-1"]);
  });

  it("a product with no text is found by its names only", () => {
    expect(ids(searchCatalog(sections, "delta", texts))).toEqual(["plain"]);
    expect(ids(searchCatalog(sections, "nothing", texts))).toEqual(["plain"]);
    expect(ids(searchCatalog(sections, "alpha", texts))).toEqual(["text-1"]);
  });

  it("returns the very objects of the catalog, each once", () => {
    const found = searchCatalog(sections, "scale", texts);
    expect(found[3]).toBe(sections[0].products[1]);
    expect(new Set(found).size).toBe(found.length);
  });

  it("is empty for a query with no letter or digit, texts or not", () => {
    expect(searchCatalog(sections, "---", texts)).toEqual([]);
    expect(searchCatalog(sections, "", texts)).toEqual([]);
  });
});

describe("searchCatalog — a product id is only ever a key of its own", () => {
  const sections = [
    section(1, "", "", [
      product("__proto__"),
      product("constructor"),
      product("toString"),
      product("hasOwnProperty"),
      product("p"),
    ]),
  ];

  it("an id the texts do not have never matches, whatever Object.prototype holds", () => {
    expect(searchCatalog(sections, "function", {})).toEqual([]);
    expect(searchCatalog(sections, "object", {})).toEqual([]);
    expect(searchCatalog(sections, "native", {})).toEqual([]);
    // an inherited text is not the product's text
    const inherited = Object.create({ p: searchableText("calibration") }) as Record<string, string>;
    expect(searchCatalog(sections, "calibration", inherited)).toEqual([]);
  });

  it("an own key called __proto__ (as JSON.parse makes it) is the product's text", () => {
    const parsed = JSON.parse('{"__proto__": "iso 9001 certified", "constructor": "tested by hand"}') as Record<string, string>;
    expect(ids(searchCatalog(sections, "certified", parsed))).toEqual(["__proto__"]);
    expect(ids(searchCatalog(sections, "tested", parsed))).toEqual(["constructor"]);
    expect(searchCatalog(sections, "zzzzz", parsed)).toEqual([]);
  });

  it("a text that is not a string is not a text", () => {
    const junk = { p: 5, constructor: null, toString: {} } as unknown as Record<string, string>;
    expect(searchCatalog(sections, "five", junk)).toEqual([]);
    expect(() => searchCatalog(sections, "5", junk)).not.toThrow();
  });
});
