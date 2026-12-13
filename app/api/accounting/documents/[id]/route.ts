import { NextRequest } from "next/server";
import { withRoute, jsonError } from "../../../../lib/apiHelpers";
import { noStoreJson, requireAccountingUser } from "../../../../lib/accounting/guard";
import { checkDeleteCode, clearDeleteCodeAttempts, spendDeleteCodeTx } from "../../../../lib/accounting/deleteCode";
import { billingNotesOf, deleteAccDocument, deletionImpact, getAccDocument, invoicePaperExtras, updateInvoiceDraft } from "../../../../lib/accounting/documents";
import { cleanInvoiceInput } from "../../../../lib/accounting/invoiceRules";
import { getSellerProfile, getSellerVersion } from "../../../../lib/accounting/settings";
import { receiptDetail } from "../../../../lib/accounting/payments";
import { creditContext } from "../../../../lib/accounting/creditNotes";
import { debitContext } from "../../../../lib/accounting/debitNotes";

type Ctx = { params: Promise<{ id: string }> };

// GET /api/accounting/documents/[id] — the document, its lines, our company
// as it prints on it (its own version once issued; the current one on a
// draft), and what deleting it would do. A receipt also brings the payment it
// records and the invoice it pays (`receipt`, with `pays`: the documents it pays, for its paper's table) — it
// prints both. An invoice and a receipt also bring `paper`: the salesperson's name and the customer's usual
// withholding rate, which their papers print (the document holds neither; the receipt's paper uses the name only).
// A credit note brings `paper` too (ผู้ขาย and the WHT column of its paper), and its `creditOf` carries the invoice's
// credit days (the paper's เครดิต) — null when the invoice has none to give.
// An issued (or voided) invoice also brings `debit: { debitNotes }` — the debit notes added to it (v64) — and a debit
// note brings `debitOf`, the invoice it was added to, in the same shape as `creditOf` — and `paper` too, like a credit
// note (ผู้ขาย and the WHT column of its paper), its mirror.
export const GET = withRoute("โหลดเอกสารไม่สำเร็จ", async (_request: NextRequest, { params }: Ctx) => {
  await requireAccountingUser();
  const { id } = await params;
  const doc = await getAccDocument(id);
  if (!doc) return jsonError("ไม่พบเอกสารนี้", 404);
  const seller = doc.sellerVersionId ? await getSellerVersion(doc.sellerVersionId) : (await getSellerProfile()).seller;
  const receipt = doc.docType === "RE" ? await receiptDetail(id, doc.relatedDocId, doc.totalSatang) : undefined;
  // An issued invoice: the billing notes it is on (step 7), its credit notes and any money due back (step 8).
  const billingNotes = doc.docType === "INV" && doc.status !== "draft" ? await billingNotesOf(id) : [];
  const credit = doc.docType === "INV" && doc.status !== "draft" ? await creditContext(id, doc) : null;
  // …and the debit notes added to it (v64).
  const debit = doc.docType === "INV" && doc.status !== "draft" ? await debitContext(id, doc) : null;
  // A credit note: the invoice it is set against.
  const creditOf = doc.docType === "CN" && doc.relatedDocId ? await getAccDocument(doc.relatedDocId) : null;
  // A debit note: the invoice it is added to.
  const debitOf = doc.docType === "DN" && doc.relatedDocId ? await getAccDocument(doc.relatedDocId) : null;
  // An invoice made from a billing note of typed items (a draft too): which note — the page links back to it.
  const madeFrom = doc.docType === "INV" && doc.relatedDocId ? await getAccDocument(doc.relatedDocId) : null;
  // An invoice's, a receipt's, a credit note's and a debit note's paper: ผู้ขาย and the customer's usual withholding rate.
  const paper = doc.docType === "INV" || doc.docType === "RE" || doc.docType === "CN" || doc.docType === "DN" ? await invoicePaperExtras(doc) : null;
  return noStoreJson({
    document: doc,
    seller,
    impact: await deletionImpact(id),
    ...(paper ? { paper } : {}),
    ...(receipt ? { receipt } : {}),
    ...(billingNotes.length > 0 ? { billingNotes } : {}),
    ...(credit ? { credit: { creditNotes: credit.creditNotes, refundDueSatang: credit.refundDueSatang } } : {}),
    // Only the notes go out: the context's own `invoice` and `debit` figures are the editor's, and the document is here already.
    ...(debit ? { debit: { debitNotes: debit.debitNotes } } : {}),
    ...(creditOf
      ? {
          creditOf: {
            id: creditOf.id,
            docNo: creditOf.docNo,
            issueDate: creditOf.issueDate,
            isTaxInvoice: creditOf.isTaxInvoice,
            creditDays: typeof creditOf.creditDays === "number" ? creditOf.creditDays : null,
          },
        }
      : {}),
    ...(debitOf
      ? {
          debitOf: {
            id: debitOf.id,
            docNo: debitOf.docNo,
            issueDate: debitOf.issueDate,
            isTaxInvoice: debitOf.isTaxInvoice,
            creditDays: typeof debitOf.creditDays === "number" ? debitOf.creditDays : null,
          },
        }
      : {}),
    ...(madeFrom?.docType === "BN" ? { fromBillingNote: { id: madeFrom.id, docNo: madeFrom.docNo } } : {}),
  });
});

// PUT /api/accounting/documents/[id] — saves over a DRAFT ({ …invoice, expectedUpdatedAt }).
// (A receipt is never a draft — updateInvoiceDraft refuses anything issued.)
export const PUT = withRoute("บันทึกร่างเอกสารไม่สำเร็จ", async (request: NextRequest, { params }: Ctx) => {
  const { actor } = await requireAccountingUser();
  const { id } = await params;
  const body = (await request.json()) as Record<string, unknown>;
  const expected = typeof body.expectedUpdatedAt === "string" ? body.expectedUpdatedAt : undefined;
  return noStoreJson(await updateInvoiceDraft(id, cleanInvoiceInput(body), actor, expected));
});

// DELETE /api/accounting/documents/[id] — a draft as is, no body. An ISSUED (or
// voided) document only with the 6-digit code emailed to the owner for THIS
// document ({ code }, asked for at POST …/delete-code; Q6, the owner
// 2026-12-13 — it replaces the password here, voiding keeps it) — it takes its
// sale and machines with it. The code is checked here (wrong / expired / for
// another document or user / too many tries → 400) and SPENT inside the
// store's transaction, so two tabs with one code delete once, and a delete the
// store refuses keeps the code good.
export const DELETE = withRoute("ลบเอกสารไม่สำเร็จ", async (request: NextRequest, { params }: Ctx) => {
  const { actor } = await requireAccountingUser();
  const { id } = await params;
  const impact = await deletionImpact(id);
  if (!impact) return jsonError("ไม่พบเอกสารนี้", 404);
  if (impact.status === "draft") return noStoreJson(await deleteAccDocument(id, actor, { confirmed: false }));
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown> | null;
  const raw = await checkDeleteCode(body?.code, id, actor);
  const result = await deleteAccDocument(id, actor, { confirmed: true, spendCode: (conn) => spendDeleteCodeTx(conn, raw) });
  await clearDeleteCodeAttempts();
  return noStoreJson(result);
});
