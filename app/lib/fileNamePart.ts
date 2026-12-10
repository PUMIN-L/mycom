/**
 * One piece of a file name — what the "Save as PDF" names of the billing note, the
 * invoice (billingFileName.ts) and the quotation (quoteFileName.ts) are built from.
 *
 * Thai is kept as it is; only what a file name may not hold (/ \ : * ? " < > | and
 * control characters, line breaks included) becomes a space, squeezed; the text is
 * trimmed and cut at `max`. A cut never leaves half an emoji behind (a lone high
 * surrogate at the end is dropped — it is not a valid file name), and no piece ends
 * in a dot or a space (Windows would drop it). Blank in, blank out: the caller
 * decides what to do with an empty piece.
 */
export function safeFileNamePart(text: string | null | undefined, max: number): string {
  return String(text ?? "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .replace(/[\uD800-\uDBFF]$/, "")
    .replace(/[.\s]+$/, "");
}
