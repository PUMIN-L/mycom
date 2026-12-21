// The search on /products: what a visitor typed (from the box on the home page
// or on /products itself), cleaned, and the products it finds. Pure — it runs in
// the browser over the catalog the page already holds (lib/catalogPages.ts), so
// the page itself stays cacheable. The words are looked for in the names, the
// category's names and the short descriptions of that catalog, and — when the
// browser has fetched it (lib/catalogIndex.ts, app/api/catalog-search) — in the
// text of each product's own pages.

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

/** Whether the query has anything to look for: at least one letter or digit. */
export function isSearchable(query: string): boolean {
  return HAS_LETTER_OR_DIGIT.test(query);
}

// ── The text of a product's own pages ─────────────────────────────────────────
//
// What a text is compared as: the names' form (NFKC, the brands' right spelling,
// lower case) with the zero-width characters taken out (a Thai word is often
// written with one inside) and every run of white space one space. Both sides:
// lib/catalogIndex.ts makes the texts this way, and a word of the query is put
// through it before it is looked for.
const ZERO_WIDTH = /[\u200b-\u200d\ufeff]/g;
const WHITE_SPACE = /\s+/g;

export function searchableText(text: string): string {
  return correctBrandSpelling(text.normalize("NFKC").replace(ZERO_WIDTH, "").replace(WHITE_SPACE, " ")).toLowerCase();
}

// A word is NOT looked for in a text the way it is in a name: the texts are long
// and mostly English, and a plain "contains" gives nonsense ("iso" in
// "comparison", "ยา" in "ขยาย"). The rules, by how the word starts:
//   * Latin or Greek letter, or digit: it must start at a word start. With three
//     or more letters or digits a prefix is enough ("calib" finds "calibration");
//     with one or two it must be the whole word ("ph" finds "pH meter", not
//     "phase"). Found as written and — when it has a letter — with the
//     punctuation ignored: its letters and digits in order, one - ‐ ‑ – . / allowed
//     between two of them, and a space too where a letter meets a digit ("d882"
//     finds "D-882", "iso9001" finds "ISO 9001", "500n" finds "500 N"). A word of
//     digits and punctuation ("0.01") is found as written only: it must not find "001".
//   * anything else (Thai, Chinese…): a plain "contains", but only with three or
//     more letters, marks and digits (Han characters: two) — a shorter one is in
//     too many words by accident.
// No word has a letter or digit → never found in a text.
//
// Each word becomes ONE RegExp for the whole search (no look-behind: an older
// Safari must still load this file). Every character of the word is written as a
// \u{…} escape, so nothing a visitor types is a pattern, and the only optional
// parts are single characters — nothing that can backtrack badly on a query of
// 100 characters over a text of 100 KB.

const WORD_CLASS = "\\p{L}\\p{M}\\p{N}";
const BEFORE_WORD = `(?:^|[^${WORD_CLASS}])`;
const NOT_FOLLOWED_BY_WORD = `(?![${WORD_CLASS}])`;
const LATIN_GREEK_OR_DIGIT = /^[\p{Script=Latin}\p{Script=Greek}\p{N}]/u;
const LETTER_OR_DIGIT = /^[\p{L}\p{N}]$/u;
const DIGIT = /^\p{N}$/u;
const MARK = /^\p{M}$/u;
const WORD_CHAR = /^[\p{L}\p{M}\p{N}]$/u;
const HAN = /\p{Script=Han}/u;
// - ‐ ‑ – . /   (and, between a letter and a digit, a space)
const GAP_CHARS = "\\u{2d}\\u{2010}\\u{2011}\\u{2013}\\u{2e}\\u{2f}";
const GAP = `[${GAP_CHARS}]?`;
const GAP_LETTER_DIGIT = `[${GAP_CHARS}\\u{20}]?`;

/** A text as a pattern: every character but a plain ASCII letter or digit as \u{…}. */
const literal = (text: string) =>
  [...text].map((ch) => (/^[a-z0-9]$/.test(ch) ? ch : `\\u{${ch.codePointAt(0)!.toString(16)}}`)).join("");

type TextTester = (text: string) => boolean;
const NEVER: TextTester = () => false;

/** How to tell whether a text has this word (see the rules above). Made once per word per search. */
function textTester(rawWord: string): TextTester {
  const word = searchableText(rawWord).trim();
  if (!HAS_LETTER_OR_DIGIT.test(word)) return NEVER;
  const chars = [...word];

  if (!LATIN_GREEK_OR_DIGIT.test(word)) {
    const needed = HAN.test(word) ? 2 : 3;
    if (chars.filter((ch) => WORD_CHAR.test(ch)).length < needed) return NEVER;
    return (text) => text.includes(word);
  }

  // The letters and digits, each with the marks that follow it.
  const units: { text: string; digit: boolean }[] = [];
  for (const ch of chars) {
    if (LETTER_OR_DIGIT.test(ch)) units.push({ text: ch, digit: DIGIT.test(ch) });
    else if (MARK.test(ch) && units.length > 0) units[units.length - 1].text += ch;
  }
  const whole = units.length < 3;
  const asWritten = literal(word);
  const ignoringPunctuation = units
    .map((unit, i) => {
      const gap = i === 0 ? "" : unit.digit !== units[i - 1].digit ? GAP_LETTER_DIGIT : GAP;
      return gap + literal(unit.text);
    })
    .join("");
  const hasLetter = units.some((unit) => !unit.digit);
  const body = hasLetter ? `(?:${asWritten}|${ignoringPunctuation})` : asWritten;
  const pattern = new RegExp(BEFORE_WORD + body + (whole ? NOT_FOLLOWED_BY_WORD : ""), "u");
  return (text) => pattern.test(text);
}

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
 *
 * `texts` (product id → what its own pages say, as searchableText) adds a last
 * tier: the products whose every word is in a name, a category or a short
 * description OR in the text, with at least one that only the text has. A word
 * is looked for in a text by its own rules (see "The text of a product's own
 * pages" above). A product with no entry in `texts` — read with Object.hasOwn,
 * so no id is ever a key of the prototype — is found by its names only, and
 * without `texts` the result is what it was before them.
 */
export function searchCatalog(
  sections: readonly CatalogSection[],
  query: string,
  texts?: Readonly<Record<string, string>>
): CatalogProduct[] {
  if (!isSearchable(query)) return [];
  const rawWords = query.split(" ").filter(Boolean);
  if (rawWords.length === 0) return [];
  const words = rawWords.map(toWord);
  const testers = texts ? rawWords.map(textTester) : [];

  const tiers: CatalogProduct[][] = [[], [], [], []];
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
      else if (texts && Object.hasOwn(texts, product.id)) {
        const text = texts[product.id];
        // Not in the tiers above, so at least one word is not in the names: it
        // has to be in the text.
        if (typeof text === "string" && words.every((w, i) => foundIn(w, everywhere) || testers[i](text))) {
          tiers[3].push(product);
        }
      }
    }
  }
  return tiers.flat();
}
