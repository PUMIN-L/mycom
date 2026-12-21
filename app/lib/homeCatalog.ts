// What the home page shows of the catalog: the categories (one picture each)
// and a few recommended products. Pure — the page calls these on the server and
// hands the result to two client components.
//
// EVERYTHING HERE IS PLAIN TEXT. Raw products carry three-language rich-text
// titles and descriptions; serializing them into a Client Component's props puts
// them in every visitor's page (ARCHITECTURE "Page weight"). So the words are cut
// into brand / name / sub line on the server, and the content map is turned into
// each card's `href`, so the map itself is not sent either.
//
// Built on lib/catalogPages.ts: the same plain-text category names and the same
// "categories with products, in the site's own order".

import { splitBrand } from "./brands";
import { toCatalogCategory, type CatalogSection } from "./catalogPages";
import { htmlToTextLines } from "./richTextDisplay";
import { productHref } from "./productLinks";
import type { ProductCategory, ProductData } from "./types";

export interface HomeCategory {
  id: number;
  path: string;
  name_th: string;
  name_en: string;
  name_zh: string;
  /** The picture of the category's first product that has one, or "". */
  image: string;
}

/**
 * One entry per category that has products — which is what `catalogSections`
 * gives — in the site's own order, with no groups of any kind.
 */
export function homeCategories(sections: readonly CatalogSection[]): HomeCategory[] {
  return sections.map((section) => ({
    id: section.id,
    path: section.path,
    name_th: section.name_th,
    name_en: section.name_en,
    name_zh: section.name_zh,
    image: section.products.find((p) => p.image.trim() !== "")?.image ?? "",
  }));
}

export interface HomeRecommendedProduct {
  id: string;
  /** Where the card links: the product's content page, or the gateway. */
  href: string;
  image: string;
  /** "Best Seller 🌟" on the card — the rule the admin's list has: a rank, and
   *  the admin has not turned the badge off for this product. */
  badge: boolean;
  /** The brand the title starts with (BRANDS), or null. */
  brand: string | null;
  // Empty stays empty (a language with no title), so localize() falls back as
  // it does everywhere else.
  name_th: string;
  name_en: string;
  name_zh: string;
  sub_th: string;
  sub_en: string;
  sub_zh: string;
}

const LANGS = ["th", "en", "zh"] as const;
type Lang = (typeof LANGS)[number];

const THAI_LETTER = /[\u0E00-\u0E7F]/;

/** The lines of a rich-text title: spaces of each line collapsed, empty lines dropped. */
function titleLines(html: string): string[] {
  return htmlToTextLines(html)
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "");
}

/**
 * One language's words: the brand is off the start of every line; the name is
 * the first line with no Thai letter in it (the model — the part a buyer types),
 * else the first line; the sub line is the first other line, else the
 * category's name in that language.
 *
 * A language with no title has no words — and no sub line, or localize() would
 * show the category's English name to a reader whose product has no English
 * title instead of falling back to the Thai words.
 */
function words(lines: string[], brand: string | null, categoryName: string): { name: string; sub: string } {
  if (lines.length === 0) return { name: "", sub: "" };
  let rest = lines
    .map((line) => {
      if (!brand) return line;
      const split = splitBrand(line);
      return split.brand === brand ? split.rest : line;
    })
    .filter((line) => line !== "");
  // A title that is only the brand: the brand is its name, not an empty heading.
  if (rest.length === 0) rest = [lines[0]];
  const found = rest.findIndex((line) => !THAI_LETTER.test(line));
  const nameAt = found >= 0 ? found : 0;
  return {
    name: rest[nameAt],
    sub: rest.find((_, i) => i !== nameAt) ?? categoryName,
  };
}

/**
 * The cards for "สินค้าแนะนำ": the products with a best-seller rank, by rank
 * (the admin's own choice, the same one that orders their list), the first
 * `limit`; when none is ranked, the first `limit` products in catalog order
 * (categories in their order, each with its products in theirs).
 *
 * `products` must already be the PUBLIC products (getProductsData).
 */
export function homeRecommended(
  categories: readonly ProductCategory[],
  products: readonly ProductData[],
  contentIdByProduct: Record<string, string>,
  limit = 8
): HomeRecommendedProduct[] {
  const ordered = categories.flatMap((category) => {
    const names = toCatalogCategory(category);
    return products.filter((p) => p.categoryId === category.id).map((product) => ({ product, names }));
  });
  const ranked = ordered
    .filter(({ product }) => product.bestSellerRank != null)
    // Array.prototype.sort is stable: equal ranks keep the catalog order.
    .sort((a, b) => (a.product.bestSellerRank as number) - (b.product.bestSellerRank as number));
  const chosen = (ranked.length > 0 ? ranked : ordered).slice(0, Math.max(0, limit));

  return chosen.map(({ product, names }) => {
    const lines: Record<Lang, string[]> = {
      th: titleLines(product.title_th),
      en: titleLines(product.title_en),
      zh: titleLines(product.title_zh),
    };
    // The brand: from the first line of the first language that has one, Thai first.
    let brand: string | null = null;
    for (const lang of LANGS) {
      const first = lines[lang][0];
      brand = first === undefined ? null : splitBrand(first).brand;
      if (brand) break;
    }
    const th = words(lines.th, brand, names.name_th);
    const en = words(lines.en, brand, names.name_en);
    const zh = words(lines.zh, brand, names.name_zh);
    return {
      id: product.id,
      href: productHref(product.id, contentIdByProduct),
      image: product.image,
      badge: product.bestSellerRank != null && product.showBestSellerBadge !== false,
      brand,
      name_th: th.name,
      name_en: en.name,
      name_zh: zh.name,
      sub_th: th.sub,
      sub_en: en.sub,
      sub_zh: zh.sub,
    };
  });
}

/**
 * How many columns the navy "all products" cell spans so that it fills the last
 * row of the category sheet, whatever the number of categories: the columns
 * left in the row, or a whole row when the row is already full. 23 categories
 * in 4 columns leave 1 empty place (span 1); 24 fill the rows (span 4).
 */
export function closingCellSpan(count: number, columns: number): number {
  return columns - (count % columns);
}
