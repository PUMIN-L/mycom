import { safeFileNamePart } from "../lib/fileNamePart";

/**
 * The name a quotation goes by as a file, without the extension:
 * `{number}_{item}_{customer's company}` (the owner, 2026-12-10 — so a folder of
 * saved quotations tells what each is for and whom it went to, not only its
 * number). The image PDF is saved as `<base>.pdf`, and the print dialog's "Save
 * as PDF" suggests the same base (Chrome names that file after the page's title,
 * which usePrintFileTitle sets to this while printing). One function, so the two
 * cannot drift.
 *
 * - number: cut at 40; with none, "ใบเสนอราคา" stands in — so the name is never
 *   empty.
 * - item: the lines that have a name, in order — the first one's name (cut at 60),
 *   and with more, `{first} และอีก {N} รายการ`, N being the number of OTHER named
 *   lines (a blank line is not counted; the "และอีก…" part is never cut). No named
 *   line: the part is left out.
 * - customer: the company; with none, the contact's name; with neither, the part
 *   is left out. Cut at 60.
 *
 * Every piece is cleaned by `safeFileNamePart` (Thai kept; what a file name may
 * not hold becomes a space; never a trailing dot or space; never half an emoji).
 * An old saved quotation may lack any field, and `items` may not be an array — all
 * of it reads as "not there", never an error.
 */
const NUMBER_MAX = 40;
const PART_MAX = 60;
const NO_NUMBER = "ใบเสนอราคา";

export interface QuoteFileParts {
  docNo?: string | null;
  items?: ReadonlyArray<{ name?: string | null }> | null;
  customerCompany?: string | null;
  customerContact?: string | null;
}

/** `{first} และอีก {N} รายการ` — "" when no line has a name. */
function itemsPart(items: QuoteFileParts["items"]): string {
  if (!Array.isArray(items)) return "";
  const names = items.map((item) => safeFileNamePart(item?.name, PART_MAX)).filter(Boolean);
  if (names.length === 0) return "";
  if (names.length === 1) return names[0];
  return `${names[0]} และอีก ${names.length - 1} รายการ`;
}

export function quoteFileBase(q: QuoteFileParts): string {
  return [
    safeFileNamePart(q.docNo, NUMBER_MAX) || NO_NUMBER,
    itemsPart(q.items),
    safeFileNamePart(q.customerCompany, PART_MAX) || safeFileNamePart(q.customerContact, PART_MAX),
  ]
    .filter(Boolean)
    .join("_");
}
