// What the เครดิต (วัน) box does to the document. Pure, so the "never leave a meaningless key behind" rule is pinned by a test
// rather than trusted to the page.
//
// `creditDays` is OPTIONAL on a quotation, like `customerId` / `noCompany`: a quotation is one JSON blob, so one saved before
// the field existed has no such key. It must open, compare ("unsaved" or not) and save exactly as it was — so the key is
// written only when a number is typed, and REMOVED when the box is emptied; it is never left behind as `undefined`, `null` or
// `NaN` (a `null` would even survive the JSON and change the blob).

/**
 * What a BRAND-NEW quotation's box starts with (the owner, 2026-12-15: "เครดิตในใบเสนอราคาให้ค่าเริ่มต้นเป็น 30 วัน"). The page puts it
 * on a new document only (`freshState`) — never on `emptyState()`, which every saved quotation is spread over: an old one has no
 * key and must keep having none. The box can still be changed or emptied (the key then goes, below).
 */
export const DEFAULT_CREDIT_DAYS = 30;

/** The most digits the box takes: 999 days is far beyond any real credit term. */
const MAX_DIGITS = 3;

/**
 * The document with the box's text applied. Only digits count (anything else typed is ignored) and at most three of them;
 * no digit left means no number — the key goes. When nothing changes (the same number, or no number on a document that has
 * none) the SAME object comes back, so React does not even render again and the dirty check never sees a difference.
 */
export function withCreditDays<S extends { creditDays?: number }>(state: S, raw: string): S {
  const digits = raw.replace(/\D/g, "").slice(0, MAX_DIGITS);
  if (digits === "") {
    if (!("creditDays" in state)) return state;
    const next = { ...state };
    delete next.creditDays;
    return next;
  }
  const days = Number(digits);
  return state.creditDays === days ? state : { ...state, creditDays: days };
}
