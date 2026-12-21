// What the search on /products loads the first time somebody uses it
// (app/api/catalog-search, through hooks/useCatalogIndex): the catalog the page
// holds already, plus the TEXT of each product's own pages — the words that are
// on /showcase/{id} and nowhere on /products. Pure; it runs on the server.
//
// Only the texts are new to the browser. The products are shipped again so one
// small file says everything the search needs (the home page's box lists products
// from it); /products itself keeps its own copy.
//
// The text of a product is its content's text (lib/contentStore.ts
// getContentTextIndex) and each full description that the card cuts (a card
// holds BLURB_LENGTH characters — the part it shows is searched already), all
// through searchableText so the browser compares them as they are.

import { BLURB_LENGTH, catalogSections, type CatalogSection } from "./catalogPages";
import { searchableText } from "./catalogSearch";
import { htmlToTextLines } from "./richTextDisplay";
import { htmlToText } from "./stripHtml";
import type { ProductCategory, ProductData } from "./types";

export interface CatalogIndex {
  sections: CatalogSection[];
  contentIdByProduct: Record<string, string>;
  /** product id → what its pages say, as searchableText. Only products that have any. */
  texts: Record<string, string>;
}

/** The full description when the card cuts it, as one line of plain text; "" when the card shows all of it. */
function descriptionTheCardCuts(html: string): string {
  // The card's blurb is clipText(htmlToTextLines(html), BLURB_LENGTH): cut when it is longer.
  return [...htmlToTextLines(html)].length > BLURB_LENGTH ? htmlToText(html) : "";
}

/**
 * The index for the search. `products` must already be the PUBLIC products
 * (getProductsData): a product that is not among them — hidden, or waiting to be
 * deleted — has no text here even when its content has one, and its id is
 * nowhere in the result. `contentTexts` is every content's text, by product id.
 */
export function catalogIndex(
  categories: readonly ProductCategory[],
  products: readonly ProductData[],
  contentIdByProduct: Record<string, string>,
  contentTexts: Readonly<Record<string, string>>
): CatalogIndex {
  const sections = catalogSections(categories, products);
  const byId = new Map(products.map((p) => [p.id, p]));
  const texts = new Map<string, string>();
  for (const section of sections) {
    for (const { id } of section.products) {
      const product = byId.get(id);
      const parts = [
        Object.hasOwn(contentTexts, id) && typeof contentTexts[id] === "string" ? contentTexts[id] : "",
        product ? descriptionTheCardCuts(product.desc_th) : "",
        product ? descriptionTheCardCuts(product.desc_en) : "",
        product ? descriptionTheCardCuts(product.desc_zh) : "",
      ].filter((part) => part !== "");
      const text = searchableText(parts.join(" ")).trim();
      if (text !== "") texts.set(id, text);
    }
  }
  // A Map, then fromEntries: a product id such as "__proto__" is a key of its own.
  return { sections, contentIdByProduct, texts: Object.fromEntries(texts) };
}
