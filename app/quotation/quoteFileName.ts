/**
 * The name a quotation goes by as a file, without the extension: the image PDF
 * is saved as `<base>.pdf`, and the print dialog's "Save as PDF" suggests the
 * same base (Chrome names that file after the page's title, which page.tsx sets
 * to this while printing). One function, so the two cannot drift.
 *
 * Anything but letters, digits, `_`, `.` and `-` becomes `_` (a number typed by
 * hand may hold a space or a slash); no number at all reads "document".
 */
export function quoteFileBase(docNo: string | null | undefined): string {
  return `Quotation-${(docNo || "document").replace(/[^\w.-]/g, "_")}`;
}
