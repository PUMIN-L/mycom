// @vitest-environment node
/**
 * What the home page shows of the catalog, as plain text (app/lib/homeCatalog.ts):
 * the categories (with one picture each) and the recommended products. Raw
 * rich-text products must never reach the browser (ARCHITECTURE "Page weight"),
 * so everything here is already text.
 */
import { describe, it, expect } from "vitest";
import { catalogSections } from "@/app/lib/catalogPages";
import { closingCellSpan, homeCategories, homeRecommended } from "@/app/lib/homeCatalog";
import type { ProductCategory, ProductData } from "@/app/lib/types";

const cat = (id: number, name_th: string, name_en = "", name_zh = ""): ProductCategory => ({
  id,
  name_th,
  name_en,
  name_zh,
  sortOrder: id,
});

const prod = (id: string, categoryId: number, over: Partial<ProductData> = {}): ProductData => ({
  id,
  categoryId,
  image: `/${id}.png`,
  title_th: `<p>สินค้า ${id}</p>`,
  title_en: "",
  title_zh: "",
  desc_th: "",
  desc_en: "",
  desc_zh: "",
  createdAt: "2026-01-01",
  ...over,
});

/** A title as the editor stores it: one paragraph per line. */
const lines = (...l: string[]) => l.map((x) => `<p>${x}</p>`).join("");

describe("homeCategories", () => {
  const categories = [cat(1, "เครื่องชั่ง", "Balances", "天平"), cat(2, "ว่าง", "Empty"), cat(3, "<p>ตู้อบ &amp; เตา</p>", "Ovens")];

  it("is one entry per category that has products, in the site's own order, with no groups", () => {
    const sections = catalogSections(categories, [prod("o1", 3), prod("b1", 1)]);
    const result = homeCategories(sections);
    expect(result.map((c) => c.id)).toEqual([1, 3]); // category 2 has no product
    expect(result[0]).toEqual({
      id: 1,
      path: "/products/1-balances",
      name_th: "เครื่องชั่ง",
      name_en: "Balances",
      name_zh: "天平",
      image: "/b1.png",
    });
    expect(result[1].name_th).toBe("ตู้อบ & เตา"); // text, not rich text
    expect(Object.keys(result[0]).sort()).toEqual(["id", "image", "name_en", "name_th", "name_zh", "path"]);
  });

  it("takes the picture of the category's first product that has one, else an empty string", () => {
    const sections = catalogSections(categories, [
      prod("b1", 1, { image: "" }),
      prod("b2", 1, { image: "   " }),
      prod("b3", 1, { image: "https://res.cloudinary.com/demo/image/upload/v1/b3.jpg" }),
      prod("b4", 1, { image: "/b4.png" }),
      prod("o1", 3, { image: "" }),
    ]);
    const result = homeCategories(sections);
    expect(result[0].image).toBe("https://res.cloudinary.com/demo/image/upload/v1/b3.jpg");
    expect(result[1].image).toBe("");
  });

  it("is empty for an empty catalog", () => {
    expect(homeCategories([])).toEqual([]);
  });
});

describe("homeRecommended — which products", () => {
  const categories = [cat(1, "เครื่องชั่ง", "Balances"), cat(2, "ตู้อบ", "Ovens")];

  it("takes the products with a best-seller rank, by rank, the first eight", () => {
    const products = [
      prod("a", 1),
      ...Array.from({ length: 10 }, (_, i) => prod(`r${i + 1}`, i % 2 === 0 ? 2 : 1, { bestSellerRank: 10 - i })),
      prod("z", 2),
    ];
    const result = homeRecommended(categories, products, {});
    // ranks 10, 9, … 1 are r1 … r10: the lowest rank number goes first
    expect(result.map((p) => p.id)).toEqual(["r10", "r9", "r8", "r7", "r6", "r5", "r4", "r3"]);
  });

  it("takes the limit as an argument", () => {
    const products = [prod("a", 1, { bestSellerRank: 2 }), prod("b", 1, { bestSellerRank: 1 }), prod("c", 1, { bestSellerRank: 3 })];
    expect(homeRecommended(categories, products, {}, 2).map((p) => p.id)).toEqual(["b", "a"]);
  });

  it("when none is ranked, the first eight in catalog order — category by category", () => {
    const products = [
      prod("o1", 2),
      prod("b1", 1),
      prod("o2", 2),
      prod("b2", 1),
      ...Array.from({ length: 8 }, (_, i) => prod(`x${i}`, 2)),
    ];
    const result = homeRecommended(categories, products, {});
    expect(result.map((p) => p.id)).toEqual(["b1", "b2", "o1", "o2", "x0", "x1", "x2", "x3"]);
    expect(result.every((p) => p.badge === false)).toBe(true);
  });

  it("ranked products with the same rank keep the catalog order", () => {
    const products = [prod("o1", 2, { bestSellerRank: 1 }), prod("b1", 1, { bestSellerRank: 1 })];
    expect(homeRecommended(categories, products, {}).map((p) => p.id)).toEqual(["b1", "o1"]);
  });

  it("is empty when there are no products", () => {
    expect(homeRecommended(categories, [], {})).toEqual([]);
    expect(homeRecommended([], [], {})).toEqual([]);
  });
});

describe("homeRecommended — the badge, the link and what is sent", () => {
  const categories = [cat(1, "เครื่องชั่ง", "Balances")];

  it("shows the badge exactly as Products.tsx did: a rank, and the admin has not turned it off", () => {
    const products = [
      prod("on", 1, { bestSellerRank: 1 }),
      prod("on2", 1, { bestSellerRank: 2, showBestSellerBadge: true }),
      prod("off", 1, { bestSellerRank: 3, showBestSellerBadge: false }),
    ];
    expect(homeRecommended(categories, products, {}).map((p) => [p.id, p.badge])).toEqual([
      ["on", true],
      ["on2", true],
      ["off", false],
    ]);
  });

  it("gives the href, so the content map itself is not sent", () => {
    const products = [prod("with", 1, { bestSellerRank: 1 }), prod("without", 1, { bestSellerRank: 2 })];
    const result = homeRecommended(categories, products, { with: "c-1", other: "c-2" });
    expect(result.map((p) => p.href)).toEqual(["/showcase/c-1", "/showcase/product/without"]);
    expect(JSON.stringify(result)).not.toContain("c-2");
  });

  it("sends exactly these fields, all plain text — no markup, no raw product", () => {
    const products = [prod("a", 1, { bestSellerRank: 1, title_th: lines("OHAUS", "เครื่องชั่ง &amp; ตู้", "PR Series") })];
    const [one] = homeRecommended(categories, products, {});
    expect(Object.keys(one).sort()).toEqual(
      ["badge", "brand", "href", "id", "image", "name_en", "name_th", "name_zh", "sub_en", "sub_th", "sub_zh"],
    );
    expect(JSON.stringify(one)).not.toMatch(/<\/?p>|&amp;/);
    expect(one.sub_th).toBe("เครื่องชั่ง & ตู้");
    expect(one.image).toBe("/a.png");
  });
});

describe("homeRecommended — the words on a card", () => {
  const scales = cat(1, "เครื่องชั่งวิเคราะห์", "Analytical balances", "分析天平");
  const torque = cat(2, "เครื่องมือวัดแรงบิดของฝาขวด", "Cap torque testers");
  const one = (category: ProductCategory, over: Partial<ProductData>) =>
    homeRecommended([category], [prod("p", category.id, { bestSellerRank: 1, ...over })], {})[0];

  it("OHAUS / เครื่องชั่งวิเคราะห์ / PR Series Analytical", () => {
    const p = one(scales, { title_th: lines("OHAUS", "เครื่องชั่งวิเคราะห์", "PR Series Analytical") });
    expect(p.brand).toBe("OHAUS");
    expect(p.name_th).toBe("PR Series Analytical");
    expect(p.sub_th).toBe("เครื่องชั่งวิเคราะห์");
  });

  it("Mitutoyo / เครื่องวัดความหนา / Mitutoyo  Series 547 — the double space is one, the brand is off every line", () => {
    const p = one(scales, { title_th: lines("Mitutoyo", "เครื่องวัดความหนา", "Mitutoyo  Series 547") });
    expect(p.brand).toBe("Mitutoyo");
    expect(p.name_th).toBe("Series 547");
    expect(p.sub_th).toBe("เครื่องวัดความหนา");
  });

  it("IMADA DTXS (0.5 N⋅m - 10 N⋅m) in a category: one line, so the sub line is the category's name", () => {
    const p = one(torque, { title_th: lines("IMADA DTXS (0.5 N⋅m - 10 N⋅m)") });
    expect(p.brand).toBe("IMADA");
    expect(p.name_th).toBe("DTXS (0.5 N⋅m - 10 N⋅m)");
    expect(p.sub_th).toBe("เครื่องมือวัดแรงบิดของฝาขวด");
  });

  it("OHUAS Defender™ 3000 (the misspelling that is in the data): the brand is OHAUS, the rest is the name", () => {
    const p = one(scales, { title_th: lines("OHUAS Defender™ 3000") });
    expect(p.brand).toBe("OHAUS");
    expect(p.name_th).toBe("Defender™ 3000");
    expect(p.sub_th).toBe("เครื่องชั่งวิเคราะห์");
  });

  it("the misspelling is read on every line and in every language, and the card shows the right brand once", () => {
    const p = one(scales, {
      title_th: lines("OHUAS", "Pioneer™ เครื่องชั่ง"),
      title_en: lines("OHUAS  Pioneer™ Analytical"),
    });
    expect(p.brand).toBe("OHAUS");
    expect(p.name_th).toBe("Pioneer™ เครื่องชั่ง");
    expect(p.name_en).toBe("Pioneer™ Analytical");
    // No title word shows the misspelling any more.
    expect(JSON.stringify(p)).not.toMatch(/OHUAS/i);
  });

  it("a word that only starts like the misspelling is not a brand", () => {
    const p = one(scales, { title_th: lines("OHUASX Defender 3000") });
    expect(p.brand).toBeNull();
    expect(p.name_th).toBe("OHUASX Defender 3000");
  });

  it("the name is the first line with no Thai letter in it, else the first line", () => {
    const model = one(scales, { title_th: lines("ตู้อบลมร้อน", "FD Series", "ขนาด 115 ลิตร") });
    expect(model.name_th).toBe("FD Series");
    expect(model.sub_th).toBe("ตู้อบลมร้อน"); // the first of the others
    const allThai = one(scales, { title_th: lines("ตู้อบลมร้อน", "ขนาด 115 ลิตร") });
    expect(allThai.name_th).toBe("ตู้อบลมร้อน");
    expect(allThai.sub_th).toBe("ขนาด 115 ลิตร");
  });

  it("empty lines are dropped and the spaces of a line collapsed", () => {
    const p = one(scales, { title_th: "<p>OHAUS</p><p><br></p><p>  เครื่องชั่ง   วิเคราะห์ </p><p>   </p><p>PR   Series</p>" });
    expect(p.name_th).toBe("PR Series");
    expect(p.sub_th).toBe("เครื่องชั่ง วิเคราะห์");
  });

  it("finds the brand in any language, Thai first", () => {
    const fromEnglish = one(scales, { title_th: lines("เครื่องชั่ง", "PR Series"), title_en: lines("Binder FD Series") });
    expect(fromEnglish.brand).toBe("Binder");
    const thaiFirst = one(scales, { title_th: lines("OHAUS PR"), title_en: lines("Binder FD") });
    expect(thaiFirst.brand).toBe("OHAUS");
  });

  it("takes the brand off the start of every language's lines, and words each language on its own", () => {
    const p = one(scales, {
      title_th: lines("OHAUS", "เครื่องชั่งวิเคราะห์", "PR Series"),
      title_en: lines("OHAUS PR Series", "Analytical Balance"),
      title_zh: lines("OHAUS", "PR 系列", "分析天平"),
    });
    expect(p.brand).toBe("OHAUS");
    expect([p.name_th, p.sub_th]).toEqual(["PR Series", "เครื่องชั่งวิเคราะห์"]);
    expect([p.name_en, p.sub_en]).toEqual(["PR Series", "Analytical Balance"]);
    expect([p.name_zh, p.sub_zh]).toEqual(["PR 系列", "分析天平"]);
  });

  it("keeps a language with no title empty, so localize() falls back as everywhere else — sub too", () => {
    const p = one(scales, { title_th: lines("OHAUS", "PR Series"), title_en: "", title_zh: "<p></p>" });
    expect([p.name_en, p.sub_en]).toEqual(["", ""]); // not the category's English name
    expect([p.name_zh, p.sub_zh]).toEqual(["", ""]);
    expect(p.name_th).toBe("PR Series");
    expect(p.sub_th).toBe("เครื่องชั่งวิเคราะห์"); // the category, in Thai
  });

  it("the sub line falls back to the category's name in that language", () => {
    const p = one(scales, { title_th: lines("OHAUS PR"), title_en: lines("OHAUS PR"), title_zh: lines("OHAUS PR") });
    expect(p.sub_th).toBe("เครื่องชั่งวิเคราะห์");
    expect(p.sub_en).toBe("Analytical balances");
    expect(p.sub_zh).toBe("分析天平");
  });

  it("a title that is only the brand is not left as an empty heading", () => {
    const p = one(scales, { title_th: lines("OHAUS") });
    expect(p.brand).toBe("OHAUS");
    expect(p.name_th).toBe("OHAUS");
    expect(p.sub_th).toBe("เครื่องชั่งวิเคราะห์");
  });

  it("a product with no title at all has empty words", () => {
    const p = one(scales, { title_th: "", title_en: "", title_zh: "" });
    expect(p.brand).toBeNull();
    expect([p.name_th, p.sub_th, p.name_en, p.sub_en, p.name_zh, p.sub_zh]).toEqual(["", "", "", "", "", ""]);
  });
});

describe("closingCellSpan — the navy cell fills the last row whatever the number of categories", () => {
  it.each([
    [23, 1, 1, 1],
    [24, 2, 3, 4],
    [22, 2, 2, 2],
    [21, 1, 3, 3],
    [20, 2, 1, 4],
    [1, 1, 2, 3],
  ])("%i categories: spans %i of 2, %i of 3, %i of 4 columns", (count, two, three, four) => {
    expect(closingCellSpan(count, 2)).toBe(two);
    expect(closingCellSpan(count, 3)).toBe(three);
    expect(closingCellSpan(count, 4)).toBe(four);
  });

  it("with no category it takes a whole row", () => {
    expect(closingCellSpan(0, 2)).toBe(2);
    expect(closingCellSpan(0, 3)).toBe(3);
    expect(closingCellSpan(0, 4)).toBe(4);
  });
});
