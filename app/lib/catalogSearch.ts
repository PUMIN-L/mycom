// The search on /products: what a visitor typed (from the box on the home page
// or on /products itself), cleaned, and the products it finds. Pure — it runs in
// the browser over the catalog the page already holds (lib/catalogPages.ts), so
// the page itself stays cacheable.

import { correctBrandSpelling } from "./brands";
import type { CatalogProduct, CatalogSection } from "./catalogPages";

const MAX_QUERY_LENGTH = 100;

/** The pause after the last key before the search box searches by itself (ms). */
export const SEARCH_DELAY_MS = 500;

/**
 * The query as it is used: NFKC (wide letters and compatibility forms become
 * the plain ones), every run of spaces and control characters one space,
 * trimmed, at most 100 code points. "" for nothing.
 */
export function cleanQuery(raw: string | null | undefined): string {
  if (!raw) return "";
  const text = raw.normalize("NFKC").replace(/[\p{Cc}\s]+/gu, " ").trim();
  // By code point, so an emoji or a rare character is never cut in half.
  return [...text].slice(0, MAX_QUERY_LENGTH).join("").trimEnd();
}

// What both sides are compared as: NFKC, a known misspelling of a brand written
// in its right spelling (lib/brands.ts MISSPELLINGS: the titles say "OHUAS" for
// OHAUS), then lower case. Only for comparing — what is shown is never changed.
const lower = (text: string) => correctBrandSpelling(text.normalize("NFKC")).toLowerCase();
// Everything that is not a letter, a mark (Thai vowels and tone marks are
// marks) or a digit.
const NOT_WORD_CHAR = /[^\p{L}\p{M}\p{N}]/gu;
const compact = (text: string) => lower(text).replace(NOT_WORD_CHAR, "");

interface Field {
  plain: string;
  compact: string;
}
const field = (text: string): Field => ({ plain: lower(text), compact: compact(text) });

interface Word {
  plain: string;
  /** Only for a word of three or more letters or digits: "dls07" finds "DLS-07". */
  compact: string | null;
}

function toWord(text: string): Word {
  const plain = lower(text);
  const squeezed = compact(text);
  return { plain, compact: [...squeezed].length >= 3 ? squeezed : null };
}

/** A word is found in ONE field: never across the end of one and the start of the next. */
const foundIn = (word: Word, fields: readonly Field[]) =>
  fields.some((f) => f.plain.includes(word.plain) || (word.compact !== null && f.compact.includes(word.compact)));

const HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/**
 * The products that match `query`, which is split at spaces: EVERY word must be
 * found. A word is looked for, as typed (NFKC and lower case on both sides, and
 * the known misspellings of a brand read as its right spelling on both sides:
 * "ohaus" and "ohuas" each find a title that says either), in
 * the product's titles, its category's names and its short descriptions — in
 * all three languages — and, when it has three or more letters or digits, also
 * with everything that is not a letter, a mark or a digit removed on both sides,
 * field by field.
 *
 * The order: the products with every word in their titles first, then those
 * whose words are all in titles and category names, then the rest — the
 * catalog's own order inside each. A query with no letter or digit at all
 * finds nothing.
 */
export function searchCatalog(sections: readonly CatalogSection[], query: string): CatalogProduct[] {
  if (!HAS_LETTER_OR_DIGIT.test(query)) return [];
  const words = query.split(" ").filter(Boolean).map(toWord);
  if (words.length === 0) return [];

  const tiers: CatalogProduct[][] = [[], [], []];
  for (const section of sections) {
    const categoryFields = [section.name_th, section.name_en, section.name_zh].map(field);
    for (const product of section.products) {
      const titles = [product.title_th, product.title_en, product.title_zh].map(field);
      const descriptions = [product.desc_th, product.desc_en, product.desc_zh].map(field);
      const withCategory = [...titles, ...categoryFields];
      const everywhere = [...withCategory, ...descriptions];
      if (words.every((w) => foundIn(w, titles))) tiers[0].push(product);
      else if (words.every((w) => foundIn(w, withCategory))) tiers[1].push(product);
      else if (words.every((w) => foundIn(w, everywhere))) tiers[2].push(product);
    }
  }
  return tiers.flat();
}
