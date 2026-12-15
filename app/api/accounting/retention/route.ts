import { NextRequest } from "next/server";
import { withRoute } from "../../../lib/apiHelpers";
import { requirePassword } from "../../../lib/twoFactorReauth";
import { noStoreJson, requireAccountingUser } from "../../../lib/accounting/guard";
import { setRetentionPause } from "../../../lib/accounting/retentionSettings";
import { retentionStatus } from "../../../lib/accounting/retentionStatus";

// Reads every accounting document to work out the next round, on a slow link to the database.
export const maxDuration = 60;

// GET /api/accounting/retention — the 6-year delete at a glance (Q7.4a): whether the owner paused it, how many sets of documents
// there are, the next due date, the next round, how many of it the owner was already told about, and the earliest day any could go.
export const GET = withRoute("โหลดสถานะการลบเอกสารอัตโนมัติไม่สำเร็จ", async () => {
  await requireAccountingUser();
  return noStoreJson(await retentionStatus());
});

// PUT /api/accounting/retention — { paused, password }: pauses ("หยุดลบอัตโนมัติ") or turns the automatic delete back on. The
// password is asked again, like every other change in the accounting settings. While it is paused nothing is deleted and no
// notice is sent; turning it back on gives every notice already sent another 30 days. The change is checked before the password,
// so a slip spends no try. Answers the fresh status.
export const PUT = withRoute("บันทึกการตั้งค่าการลบอัตโนมัติไม่สำเร็จ", async (request: NextRequest) => {
  const { user, actor } = await requireAccountingUser();
  const body = (await request.json().catch(() => null)) as { paused?: unknown; password?: unknown } | null;
  if (typeof body?.paused !== "boolean") return noStoreJson({ error: "กรุณาเลือกว่าจะหยุดหรือเปิดการลบอัตโนมัติ" }, { status: 400 });

  const denied = await requirePassword(user, body.password);
  if (denied) return denied;

  await setRetentionPause(body.paused, actor);
  return noStoreJson(await retentionStatus());
});
