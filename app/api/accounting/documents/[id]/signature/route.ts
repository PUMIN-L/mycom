import { NextRequest } from "next/server";
import { withRoute, ApiError } from "../../../../../lib/apiHelpers";
import { noStoreJson, requireAccountingUser } from "../../../../../lib/accounting/guard";
import { setDocumentSignature } from "../../../../../lib/accounting/documents";

type Ctx = { params: Promise<{ id: string }> };

/** A key that must be a text or null: the text trimmed, "" (or only spaces) meaning none. Anything else is refused. */
function textOrNull(value: unknown): string | null {
  if (value !== null && typeof value !== "string") throw new ApiError(400, "ข้อมูลไม่ถูกต้อง");
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

// PATCH /api/accounting/documents/[id]/signature — { signerId: string | null, signDate: "YYYY-MM-DD" | null }: whose
// signature picture prints over OUR sign line on the document's paper (a salesperson with a picture; no name is
// printed) and the date beside it — the WHOLE wanted state, so BOTH keys must be sent (null or "" = none). Any
// invoice, billing note, receipt, credit note or debit note not cancelled, also after it is issued; saved with the
// document, every change in its history (schema v68). Answers the document, like …/billing-date.
export const PATCH = withRoute("บันทึกลายเซ็นไม่สำเร็จ", async (request: NextRequest, { params }: Ctx) => {
  const { actor } = await requireAccountingUser();
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body) || !("signerId" in body) || !("signDate" in body)) {
    throw new ApiError(400, "ข้อมูลไม่ถูกต้อง");
  }
  return noStoreJson(await setDocumentSignature(id, { signerId: textOrNull(body.signerId), signDate: textOrNull(body.signDate) }, actor));
});
