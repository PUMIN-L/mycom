import { NextRequest } from "next/server";
import { withRoute, jsonError, ApiError } from "../../../../lib/apiHelpers";
import { noStoreJson, requireAccountingUser } from "../../../../lib/accounting/guard";
import { billingNoteDetail, updateBillingNote, updateBillingNoteText, updateTypedBillingNote } from "../../../../lib/accounting/billingNotes";
import { cleanBillingNoteInput, cleanBillingNoteText } from "../../../../lib/accounting/billingRules";
import { cleanInvoiceInput } from "../../../../lib/accounting/invoiceRules";
import { deletionImpact } from "../../../../lib/accounting/documents";
import { getSellerProfile, getSellerVersion } from "../../../../lib/accounting/settings";

type Ctx = { params: Promise<{ id: string }> };

// GET /api/accounting/billing-notes/[id] — the billing note, its invoices as
// they stand now (with the items and figures its paper prints), the
// salesperson's name, the payments received against it, our company as it
// prints, and what deleting it would do.
export const GET = withRoute("โหลดใบวางบิลไม่สำเร็จ", async (_request: NextRequest, { params }: Ctx) => {
  await requireAccountingUser();
  const { id } = await params;
  const detail = await billingNoteDetail(id);
  if (!detail) return jsonError("ไม่พบใบวางบิลนี้", 404);
  const seller = detail.note.sellerVersionId ? await getSellerVersion(detail.note.sellerVersionId) : (await getSellerProfile()).seller;
  return noStoreJson({ ...detail, seller, impact: await deletionImpact(id) });
});

// PUT /api/accounting/billing-notes/[id] — { companyId | buyerName, invoiceIds,
// issueDate, creditDays, note, salespersonId?, expectedUpdatedAt? }: edits the
// whole note — until money is received against it, then only the ผู้ขาย and the
// text (409 otherwise). The number never changes; the due date is the issue date
// + creditDays, worked out by the store. `expectedUpdatedAt` is what the edit page
// opened: a note edited since is a 409. Refused once it is cancelled.
// With kind "items" (owner, 2026-12-08) the body is an invoice's (see POST on the list) and
// edits a note of typed items — everything, any time; one that bills invoices is a 409.
export const PUT = withRoute("แก้ไขใบวางบิลไม่สำเร็จ", async (request: NextRequest, { params }: Ctx) => {
  const { actor } = await requireAccountingUser();
  const { id } = await params;
  // A body that is not JSON reads as an empty one: the store refuses it (no invoice picked).
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const expected = typeof body?.expectedUpdatedAt === "string" ? body.expectedUpdatedAt.slice(0, 40) : undefined;
  if (body?.kind === "items") return noStoreJson(await updateTypedBillingNote(id, cleanInvoiceInput(body), actor, expected));
  return noStoreJson(await updateBillingNote(id, cleanBillingNoteInput(body), actor, expected));
});

// PATCH /api/accounting/billing-notes/[id] — { note }: only the text under
// หมายเหตุ (the edit page's PUT changes the rest). Refused once it is
// cancelled, or past BILLING_LIMITS.note characters; an empty text takes it off.
export const PATCH = withRoute("แก้หมายเหตุใบวางบิลไม่สำเร็จ", async (request: NextRequest, { params }: Ctx) => {
  const { actor } = await requireAccountingUser();
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  // A request that carries no text is not "clear the note".
  if (typeof body?.note !== "string") throw new ApiError(400, "ไม่พบข้อความหมายเหตุ");
  return noStoreJson(await updateBillingNoteText(id, cleanBillingNoteText(body.note), actor));
});
