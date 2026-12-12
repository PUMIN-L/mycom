import { NextRequest } from "next/server";
import { withRoute, jsonError } from "../../../../lib/apiHelpers";
import { noStoreJson, requireAccountingUser } from "../../../../lib/accounting/guard";
import { debitContext } from "../../../../lib/accounting/debitNotes";

// GET /api/accounting/debit-notes/context?invoice=… — what a debit note against
// this invoice needs: the invoice, what its credit notes took off it and what
// earlier debit notes added.
export const GET = withRoute("โหลดข้อมูลใบแจ้งหนี้ไม่สำเร็จ", async (request: NextRequest) => {
  await requireAccountingUser();
  const context = await debitContext((request.nextUrl.searchParams.get("invoice") || "").slice(0, 36));
  if (!context) return jsonError("ไม่พบใบแจ้งหนี้ที่ออกแล้วนี้", 404);
  return noStoreJson(context);
});
