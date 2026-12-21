// @vitest-environment node
/**
 * What /api/catalog-search hands the browser (app/lib/catalogIndex.ts): the
 * catalog the page already holds, plus — for the search only — the text of each
 * product's own pages. Pure.
 */
import { describe, it, expect } from "vitest";
import { catalogIndex } from "@/app/lib/catalogIndex";
import { BLURB_LENGTH, catalogSections } from "@/app/lib/catalogPages";
import { searchCatalog, searchableText } from "@/app/lib/catalogSearch";
import type { ProductCategory, ProductData } from "@/app/lib/types";

const cat = (id: number, name_th: string, name_en: string): ProductCategory => ({
  id,
  name_th,
  name_en,
  name_zh: "",
  sortOrder: id,
});

const prod = (id: string, categoryId: number, over: Partial<ProductData> = {}): ProductData => ({
  id,
  categoryId,
  image: `/${id}.png`,
  title_th: `<p>สินค้า ${id}</p>`,
  title_en: `<p>Product ${id}</p>`,
  title_zh: "",
  desc_th: "",
  desc_en: "",
  desc_zh: "",
  createdAt: "2026-01-01",
  ...over,
});

const categories = [cat(1, "เครื่องชั่ง", "Balances"), cat(2, "ว่าง", "Empty"), cat(3, "ตู้อบ", "Ovens")];

describe("BLURB_LENGTH", () => {
  it("is what a card holds of a description: 140 characters", () => {
    expect(BLURB_LENGTH).toBe(140);
  });
});

describe("catalogIndex", () => {
  it("has the sections the page holds, and the map of the content pages as it was given", () => {
    const products = [prod("b1", 1), prod("o1", 3)];
    const contentIdByProduct = { b1: "c-b1" };
    const index = catalogIndex(categories, products, contentIdByProduct, {});
    expect(index.sections).toEqual(catalogSections(categories, products));
    expect(index.sections.map((s) => s.id)).toEqual([1, 3]); // the empty category has no section
    expect(index.contentIdByProduct).toEqual({ b1: "c-b1" });
  });

  it("has a text for a product that has pages: the content's text, as searchableText", () => {
    const index = catalogIndex(categories, [prod("b1", 1), prod("b2", 1)], {}, {
      b1: "Gloss  Meter\nCalibration ＩＳＯ 17025",
    });
    expect(index.texts).toEqual({ b1: "gloss meter calibration iso 17025" });
    expect(Object.keys(index.texts)).toEqual(["b1"]); // b2 has none: no entry
  });

  it("is empty when nothing has any text", () => {
    expect(catalogIndex(categories, [prod("b1", 1)], {}, {}).texts).toEqual({});
    expect(catalogIndex([], [], {}, {})).toEqual({ sections: [], contentIdByProduct: {}, texts: {} });
    // a content that said nothing
    expect(catalogIndex(categories, [prod("b1", 1)], {}, { b1: "  " }).texts).toEqual({});
  });

  describe("the full descriptions", () => {
    const long = (tail: string) => `<p>${"word ".repeat(40)}${tail}</p>`; // far over 140 characters

    it("a description the card cuts is in the text, whole, as plain text, in all three languages", () => {
      const index = catalogIndex(
        categories,
        [
          prod("b1", 1, {
            desc_th: long("หางไทย &amp; ปลาย"),
            desc_en: long("english-tail"),
            desc_zh: long("中文尾巴"),
          }),
        ],
        {},
        {}
      );
      const text = index.texts.b1;
      expect(text).toContain("หางไทย & ปลาย");
      expect(text).toContain("english-tail");
      expect(text).toContain("中文尾巴");
      expect(text).not.toMatch(/<|&amp;/);
      expect(text).toBe(text.toLowerCase());
    });

    it("a description that fits on the card is not repeated: the card's own text is searched already", () => {
      const index = catalogIndex(
        categories,
        [prod("b1", 1, { desc_th: "<p>สั้น ๆ</p>", desc_en: "<p>Short one</p>" })],
        {},
        {}
      );
      expect(index.texts).toEqual({});
    });

    it("is cut at the card's own length: 140 fits, 141 does not", () => {
      const fits = catalogIndex(categories, [prod("b1", 1, { desc_en: `<p>${"x".repeat(BLURB_LENGTH)}</p>` })], {}, {});
      expect(fits.texts).toEqual({});
      const cut = catalogIndex(categories, [prod("b1", 1, { desc_en: `<p>${"x".repeat(BLURB_LENGTH + 1)}</p>` })], {}, {});
      expect(cut.texts.b1).toBe("x".repeat(BLURB_LENGTH + 1));
    });

    it("comes after the content's text, in one text, with the markup of both gone", () => {
      const index = catalogIndex(categories, [prod("b1", 1, { desc_en: long("end") })], {}, { b1: "From the page" });
      expect(index.texts.b1.startsWith("from the page word word")).toBe(true);
      expect(index.texts.b1.endsWith("word end")).toBe(true);
    });
  });

  describe("only what a visitor may see", () => {
    it("has no text for a product that is not in the catalog it was given — a hidden product's, say", () => {
      // `products` is the PUBLIC products; the contents' texts are every content's.
      const index = catalogIndex(categories, [prod("shown", 1)], { shown: "c-1" }, {
        shown: "Visible words",
        hidden: "Secret words of a hidden product",
        doomed: "Words of a product waiting to be deleted",
      });
      expect(index.texts).toEqual({ shown: "visible words" });
      const json = JSON.stringify(index);
      expect(json).not.toContain("hidden");
      expect(json).not.toContain("Secret");
      expect(json).not.toContain("secret");
      expect(json).not.toContain("doomed");
    });

    it("has no text for a product whose category is not there: it is in no section", () => {
      const index = catalogIndex(categories, [prod("lost", 99, { desc_en: `<p>${"word ".repeat(40)}</p>` })], {}, {
        lost: "Words of a product in no category",
      });
      expect(index.sections).toEqual([]);
      expect(index.texts).toEqual({});
    });
  });

  describe("a product id is only ever a key of its own", () => {
    it("__proto__ and constructor are ids like any other", () => {
      const contentTexts = JSON.parse('{"__proto__": "Own text", "constructor": "Another one"}') as Record<string, string>;
      const index = catalogIndex(categories, [prod("__proto__", 1), prod("constructor", 1), prod("toString", 1)], {}, contentTexts);
      expect(Object.getPrototypeOf(index.texts)).toBe(Object.prototype);
      expect(Object.hasOwn(index.texts, "__proto__")).toBe(true);
      expect(index.texts["__proto__"]).toBe("own text");
      expect(index.texts.constructor).toBe("another one");
      // toString has no text of its own: the one every object inherits is nobody's
      expect(Object.hasOwn(index.texts, "toString")).toBe(false);
    });

    it("an inherited text is not a product's", () => {
      const inherited = Object.create({ b1: "Not mine" }) as Record<string, string>;
      expect(catalogIndex(categories, [prod("b1", 1)], {}, inherited).texts).toEqual({});
    });

    it("what it makes survives JSON unchanged", () => {
      const contentTexts = JSON.parse('{"__proto__": "Own text", "b1": "Text"}') as Record<string, string>;
      const index = catalogIndex(categories, [prod("__proto__", 1), prod("b1", 1)], { b1: "c" }, contentTexts);
      const json = JSON.stringify(index);
      expect(json).toContain('"__proto__":"own text"');
      expect(JSON.stringify(JSON.parse(json))).toBe(json);
    });
  });

  describe("with the search", () => {
    const products = [
      prod("scale", 1, { title_en: "<p>Precision scale</p>" }),
      prod("oven", 3, {
        title_en: "<p>Drying oven</p>",
        desc_en: `<p>${"A long description of the oven. ".repeat(8)}It has a vacuum pump.</p>`,
      }),
    ];
    const index = catalogIndex(categories, products, {}, {
      scale: "Calibrated every year to ISO 17025 with a certificate",
    });

    it("finds a word that is only in a product's pages", () => {
      const found = searchCatalog(index.sections, "certificate", index.texts);
      expect(found.map((p) => p.id)).toEqual(["scale"]);
      expect(searchCatalog(index.sections, "iso17025", index.texts).map((p) => p.id)).toEqual(["scale"]);
    });

    it("finds a word that is in the part of a description the card cuts", () => {
      expect(searchCatalog(index.sections, "vacuum", index.texts).map((p) => p.id)).toEqual(["oven"]);
      // and not without the texts: the card's blurb stops before it
      expect(searchCatalog(index.sections, "vacuum")).toEqual([]);
    });

    it("keeps the names first", () => {
      const both = catalogIndex(categories, [prod("a", 1, { title_en: "<p>Alpha</p>" }), prod("b", 1, { title_en: "<p>Beta</p>" })], {}, {
        a: "mentions beta once",
      });
      expect(searchCatalog(both.sections, "beta", both.texts).map((p) => p.id)).toEqual(["b", "a"]);
    });

    it("what it makes is already what searchableText makes", () => {
      expect(index.texts.scale).toBe(searchableText("Calibrated every year to ISO 17025 with a certificate"));
    });
  });
});
