import { NextRequest } from "next/server";
import { withRoute } from "../../../../../lib/apiHelpers";
import { noStoreJson, requireAccountingUser } from "../../../../../lib/accounting/guard";
import { requestBulkDeleteCode } from "../../../../../lib/accounting/bulkDelete";
import { DELETE_CODE_TTL_MINUTES } from "../../../../../lib/accounting/deleteCode";
import { otpIssueRefused } from "../../../../../lib/otpAttempts";
import { maskEmail, PASSWORD_OTP_EMAIL } from "../../../../../lib/passwordReset";

// It previews the batch it is about to name in the email (the whole delete, rolled back) — thousands of queries for 100
// documents.
export const maxDuration = 60;

// POST /api/accounting/documents/bulk-delete/code { ids } — email the owner ONE 6-digit code for deleting exactly this
// set of documents (Q8, the owner 2026-12-14). The code opens that set, for the admin who asked, for 10 minutes —
// POST …/bulk-delete { ids, code } takes it. Nothing deletable (409), only drafts selected (400: they need none) and
// mail not set up (503) are refused before a code is used up; 429 comes when codes are asked for too often (one key for every
// delete, single or batch). Answers where it went (masked), how long it lasts, and the preview the email lists.
export const POST = withRoute("ส่งรหัสยืนยันไม่สำเร็จ", async (request: NextRequest) => {
  const { actor } = await requireAccountingUser();
  const body = (await request.json().catch(() => null)) as { ids?: unknown } | null;
  const result = await requestBulkDeleteCode(body?.ids, actor);
  if (!result.allowed) {
    const refused = otpIssueRefused(result.retryAfterSeconds);
    refused.headers.set("Cache-Control", "no-store");
    return refused;
  }
  return noStoreJson({ sent: true, email: maskEmail(PASSWORD_OTP_EMAIL), minutes: DELETE_CODE_TTL_MINUTES, preview: result.preview });
});
