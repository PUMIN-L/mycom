import { NextRequest } from "next/server";
import { withRoute } from "../../../../../lib/apiHelpers";
import { noStoreJson, requireAccountingUser } from "../../../../../lib/accounting/guard";
import { previewBulkDelete } from "../../../../../lib/accounting/bulkDelete";

// The whole batch is run (and thrown away) to see what it would do — thousands of queries for 100 documents.
export const maxDuration = 60;

// POST /api/accounting/documents/bulk-delete/preview { ids } — what deleting these documents would do (Q8, the owner
// 2026-12-14): { deleted, skipped, needsCode } — deleted in the order they would go, skipped with their reasons, and
// whether a code is needed (a selected document is not a draft). It runs the real delete inside a transaction that
// is always rolled back, so nothing changes and no code is used up or sent.
export const POST = withRoute("ดูตัวอย่างการลบเอกสารไม่สำเร็จ", async (request: NextRequest) => {
  const { actor } = await requireAccountingUser();
  const body = (await request.json().catch(() => null)) as { ids?: unknown } | null;
  return noStoreJson(await previewBulkDelete(body?.ids, actor));
});
