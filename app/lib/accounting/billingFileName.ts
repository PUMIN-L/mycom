/**
 * The name "Save as PDF" suggests for a billing note or an invoice, without the
 * extension: `{our company}_{number}_{customer}` — the owner's billing note sample
 * is "บริษัท โปรฟิน แล็บสเกล จำกัด_BL202612070001_คุณสมใจ.pdf" — and, for an
 * invoice, `_{ชื่องาน}` after it (its sample: "…_INV202612080001_คุณสมใจ_เทสโปรเจค
 * (เทสรายละเอียด ).pdf"). Chrome names the file after document.title, which the
 * page sets to this for the time of a print.
 *
 * Thai is kept as it is; only what a file name may not hold (/ \ : * ? " < > |
 * and line breaks) becomes a space, squeezed, and no part ends in a dot or a
 * space (Windows would drop it). A part that is empty is left out; a long name
 * is cut, never the number.
 */
const PART_MAX = 60;

function safePart(text: string | null | undefined, max: number): string {
  const clean = String(text ?? "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .replace(/[.\s]+$/, "");
  return clean;
}

/**
 * `{our company}_{number}_{customer}_{ชื่องาน}`: a part that is blank is left out
 * (the project is usually the one), and `fallback` is the name when all are.
 */
export function paperFileBase(parts: { sellerName: string; docNo: string | null; buyerName: string; projectName?: string | null; fallback: string }): string {
  const name = [
    safePart(parts.sellerName, PART_MAX),
    safePart(parts.docNo, 40),
    safePart(parts.buyerName, PART_MAX),
    safePart(parts.projectName, PART_MAX),
  ]
    .filter(Boolean)
    .join("_");
  return name || parts.fallback;
}

export function billingFileBase(parts: { sellerName: string; docNo: string | null; buyerName: string }): string {
  return paperFileBase({ ...parts, fallback: "ใบวางบิล" });
}
