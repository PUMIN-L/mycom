import { NextRequest } from "next/server";
import { withRoute, jsonError, ApiError } from "../../../../lib/apiHelpers";
import { noStoreJson, requireAccountingUser } from "../../../../lib/accounting/guard";
import { billingNoteDetail, updateBillingNoteText } from "../../../../lib/accounting/billingNotes";
import { cleanBillingNoteText } from "../../../../lib/accounting/billingRules";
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

// PATCH /api/accounting/billing-notes/[id] — { note }: the text under หมายเหตุ,
// the only thing of a billing note that is edited. Refused once it is
// cancelled, or past BILLING_LIMITS.note characters; an empty text takes it off.
export const PATCH = withRoute("แก้หมายเหตุใบวางบิลไม่สำเร็จ", async (request: NextRequest, { params }: Ctx) => {
  const { actor } = await requireAccountingUser();
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  // A request that carries no text is not "clear the note".
  if (typeof body?.note !== "string") throw new ApiError(400, "ไม่พบข้อความหมายเหตุ");
  return noStoreJson(await updateBillingNoteText(id, cleanBillingNoteText(body.note), actor));
});
