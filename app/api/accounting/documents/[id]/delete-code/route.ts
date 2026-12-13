import { NextRequest } from "next/server";
import { withRoute } from "../../../../../lib/apiHelpers";
import { noStoreJson, requireAccountingUser } from "../../../../../lib/accounting/guard";
import { DELETE_CODE_TTL_MINUTES, requestDeleteCode } from "../../../../../lib/accounting/deleteCode";
import { otpIssueRefused } from "../../../../../lib/otpAttempts";
import { maskEmail, PASSWORD_OTP_EMAIL } from "../../../../../lib/passwordReset";

type Ctx = { params: Promise<{ id: string }> };

// POST /api/accounting/documents/[id]/delete-code — email the owner a 6-digit
// code for deleting THIS issued (or voided) document (Q6, the owner
// 2026-12-13); no body. The code opens that one delete, for the admin who
// asked, for 10 minutes — DELETE /api/accounting/documents/[id] { code } takes
// it. A draft needs none (400), a document that cannot be deleted says why
// (409) before any code is used up, and 429 comes when codes are asked for too
// often. Answers where it went (masked) and how long it lasts.
export const POST = withRoute("ส่งรหัสยืนยันไม่สำเร็จ", async (_request: NextRequest, { params }: Ctx) => {
  const { actor } = await requireAccountingUser();
  const { id } = await params;
  const result = await requestDeleteCode(id, actor);
  if (!result.allowed) {
    const refused = otpIssueRefused(result.retryAfterSeconds);
    refused.headers.set("Cache-Control", "no-store");
    return refused;
  }
  return noStoreJson({ sent: true, email: maskEmail(PASSWORD_OTP_EMAIL), minutes: DELETE_CODE_TTL_MINUTES });
});
