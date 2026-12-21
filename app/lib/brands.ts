// The brands the shop carries, and the split of a product's title line into
// "brand" and "the rest". Pure — used on the server to build the home page's
// product cards (lib/homeCatalog.ts), and by the search (lib/catalogSearch.ts).
//
// The database has no brand field, so this list is KEPT BY HAND: when the shop
// starts carrying a new brand, add it here. A product's brand is read off the
// start of its title, which is how the shop writes them ("OHAUS PR Series", or a
// first line that is only the brand).

export const BRANDS = [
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
] as const;

/** One of the brands above. */
export type Brand = (typeof BRANDS)[number];

/**
 * Spellings that are in the product titles by mistake, each with the brand it
 * stands for: [as typed in the data, as it should be]. Kept by hand, and only
 * here because of the data: 13 of the shop's 14 OHAUS products are written
 * "OHUAS", so a visitor who searches for "ohaus" would find one product in
 * fourteen, and the product cards would show no brand. The titles themselves are
 * never changed or shown corrected — the cards keep what the admin typed.
 *
 * DELETE THE ROW when the titles have been corrected by hand (the table can go
 * empty); nothing else reads it.
 */
export const MISSPELLINGS: readonly (readonly [string, (typeof BRANDS)[number]])[] = [["OHUAS", "OHAUS"]];

// A character that makes a word part of a longer word: a letter, a mark (Thai
// vowels and tone marks are marks) or a digit.
const WORD_CHAR_CLASS = "\\p{L}\\p{M}\\p{N}";
const WORD_CHAR = new RegExp(`[${WORD_CHAR_CLASS}]`, "u");

// "OHUAS" as a whole word, in any letter case. The part before it is captured,
// not looked behind: look-behind is missing from older browsers, and this runs
// in the visitor's browser (the search).
const MISSPELLING_RULES = MISSPELLINGS.map(([wrong, right]) => ({
  right,
  pattern: new RegExp(
    `(^|[^${WORD_CHAR_CLASS}])${wrong.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![${WORD_CHAR_CLASS}])`,
    "giu"
  ),
}));

/**
 * `text` with every known misspelling of a brand (MISSPELLINGS) written in its
 * right spelling — whole words only, whatever the letter case: "OHUAS-PR" is
 * "OHAUS-PR", "OHUASX" stays "OHUASX". Everything else is left exactly as it is.
 */
export function correctBrandSpelling(text: string): string {
  let corrected = text;
  for (const { right, pattern } of MISSPELLING_RULES) {
    corrected = corrected.replace(pattern, (_match, before: string) => `${before}${right}`);
  }
  return corrected;
}

// What a title can start with: every brand as spelled, and every known
// misspelling, each with the brand it stands for. Longest first, so a name that
// starts with another one's is not eaten by it (none today; the order must not
// matter to whoever adds the next).
const SPELLINGS: { spelled: string; brand: (typeof BRANDS)[number] }[] = [
  ...BRANDS.map((brand) => ({ spelled: brand, brand })),
  ...MISSPELLINGS.map(([wrong, right]) => ({ spelled: wrong, brand: right })),
].sort((a, b) => b.spelled.length - a.spelled.length);

// What may stand between the brand and the rest, and is not part of the rest:
// spaces, dashes, a colon, a bar, a comma, a slash, a dot, and the trade marks.
const SEPARATORS = /^[\s\-\u2013\u2014:|,/\u00b7\u2022.\u2122\u00ae\u2120\u00a9]+/u;

/**
 * The brand a line starts with (any letter case, as spelled in BRANDS — a
 * misspelling in MISSPELLINGS gives the right brand) and the rest of the line
 * without the separators after the brand. The brand must be followed by the end
 * of the line, a space or punctuation — never by another letter or a digit:
 * "Binderoid X" has no brand.
 */
export function splitBrand(line: string): { brand: string | null; rest: string } {
  const start = line.trimStart();
  const lower = start.toLowerCase();
  for (const { spelled, brand } of SPELLINGS) {
    if (!lower.startsWith(spelled.toLowerCase())) continue;
    // Both lists are ASCII, so the length in the line is the length here.
    const next = start.slice(spelled.length);
    if (next !== "" && WORD_CHAR.test(String.fromCodePoint(next.codePointAt(0)!))) continue;
    return { brand, rest: next.replace(SEPARATORS, "") };
  }
  return { brand: null, rest: line };
}
