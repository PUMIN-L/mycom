import { NextRequest } from "next/server";
import { withRoute } from "../../../../lib/apiHelpers";
import { noStoreJson, requireAccountingUser } from "../../../../lib/accounting/guard";
import { bulkDelete } from "../../../../lib/accounting/bulkDelete";

// A batch of up to 100 documents is thousands of queries in one transaction — more than a function's default time limit
// on a slow link to the database.
export const maxDuration = 60;

// POST /api/accounting/documents/bulk-delete { ids, code? } — deletes many documents at once (Q8, the owner
// 2026-12-14). What can be deleted is, what cannot is skipped, and the answer says which and why:
// { deleted, skipped }. Drafts alone need no code; anything else needs the ONE 6-digit code emailed for exactly this
// set of ids (…/bulk-delete/code) — wrong / expired / for another set or user / too many tries → 400, a code spent by
// another tab → 409. Nothing is deleted without the code; the code is spent inside the transaction.
export const POST = withRoute("ลบเอกสารหลายใบไม่สำเร็จ", async (request: NextRequest) => {
  const { actor } = await requireAccountingUser();
  const body = (await request.json().catch(() => null)) as { ids?: unknown; code?: unknown } | null;
  return noStoreJson(await bulkDelete(body?.ids, body?.code, actor));
});
