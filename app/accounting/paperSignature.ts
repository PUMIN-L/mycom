// What the five accounting papers (invoice, billing note, receipt, credit note, debit note) and their pages share about OUR side's
// signature picture and date (the owner, 2026-12-16; schema v68). Pure, so the rules are pinned by a test instead of trusted to each paper.
//
// A document holds four fields (`acc_documents.signerId / signerName / signatureUrl / signDate`, NULL until someone picks). Only two of
// them are ever PRINTED: the picture's address stands on OUR sign line and the day on OUR วันที่ line. The signer's name is kept for the
// page and the history — it is never drawn on a paper.

import { formatSlashDate, isValidDateString } from "../lib/dateFormat";
import { isSignatureUrl } from "../lib/uploadLimits";

/** The four fields of a document the picker saves — what `PATCH …/signature` answers and a page merges into the document it holds. */
export interface PaperSignatureFields {
  signerId: string | null;
  signerName: string | null;
  signatureUrl: string | null;
  signDate: string | null;
}

/** What a paper's `doc` may carry of them — an older answer lacks both. */
export interface PaperSignatureSource {
  signatureUrl?: string | null;
  signDate?: string | null;
}

/** What `SheetPaper`'s block for OUR side takes: the picture's address and the day as the paper writes it (dd/mm/yyyy). Keys are left out when there is nothing. */
export interface OurSignature {
  imageUrl?: string;
  dateText?: string;
}

/**
 * OUR block's picture and date for a paper, from its document. A document is data and the paper goes to a customer, so the picture is
 * drawn only when its address passes `isSignatureUrl` (a Cloudinary picture in the signatures folder — exactly as the quotation's does),
 * and the date only when it is a real day (`isValidDateString`), written as the paper's own วันที่ row writes it. Anything else — absent,
 * null, empty, another shape — prints nothing, and the paper is what it always was.
 */
export function ourSignatureOf(doc: PaperSignatureSource): OurSignature {
  const out: OurSignature = {};
  if (typeof doc.signatureUrl === "string" && isSignatureUrl(doc.signatureUrl)) out.imageUrl = doc.signatureUrl;
  if (typeof doc.signDate === "string" && isValidDateString(doc.signDate)) out.dateText = formatSlashDate(doc.signDate);
  return out;
}

/** The four fields out of what the server answered (a document): text where there is some, otherwise null. */
export function signatureFieldsOf(body: unknown): PaperSignatureFields {
  const doc: Record<string, unknown> = body !== null && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);
  return { signerId: text(doc.signerId), signerName: text(doc.signerName), signatureUrl: text(doc.signatureUrl), signDate: text(doc.signDate) };
}
