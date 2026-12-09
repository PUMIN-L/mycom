import { NextRequest } from "next/server";
import { ApiError, withRoute } from "../../../lib/apiHelpers";
import { noStoreJson, requireAccountingUser } from "../../../lib/accounting/guard";
import { listManualSales, purgeManualSales } from "../../../lib/manualSalesPurge";

// The owner's tool to delete the OLD hand-typed /dashboard sales (ARCHITECTURE.md
// §8f). Both methods need the accounting user — module on, admin, and two-factor
// login: a bulk delete must not hang on a password alone.

/** Most ids one request may carry. */
const MAX_IDS = 5000;

// GET /api/accounting/manual-sales — every sale the purge would delete (no
// document points at it, no dealId), oldest first, with a summary.
export const GET = withRoute("โหลดยอดขายที่กรอกเองไม่สำเร็จ", async () => {
  await requireAccountingUser();
  return noStoreJson(await listManualSales());
});

// POST /api/accounting/manual-sales — { ids, confirmText }: deletes those of the
// ids that are STILL old hand-typed sales when the transaction looks again (the
// rest are `skipped`). confirmText must be exactly "ลบ {ids.length} รายการ".
export const POST = withRoute("ลบยอดขายเก่าไม่สำเร็จ", async (request: NextRequest) => {
  const { actor } = await requireAccountingUser();
  const body = (await request.json()) as { ids?: unknown; confirmText?: unknown } | unknown[];
  const ids = Array.isArray(body) ? undefined : body.ids;

  if (!Array.isArray(ids) || ids.length === 0) throw new ApiError(400, "ไม่มีรายการที่จะลบ");
  if (ids.length > MAX_IDS) throw new ApiError(400, "ลบได้ครั้งละไม่เกิน 5,000 รายการ");
  if (!ids.every((id) => typeof id === "string" && id !== "" && id.length <= 100)) {
    throw new ApiError(400, "รหัสรายการไม่ถูกต้อง");
  }
  if (new Set(ids).size !== ids.length) throw new ApiError(400, "มีรายการซ้ำกัน");

  const expected = `ลบ ${ids.length} รายการ`;
  if ((body as { confirmText?: unknown }).confirmText !== expected) {
    throw new ApiError(400, `กรุณาพิมพ์ “${expected}” ให้ตรงเพื่อยืนยัน`);
  }

  return noStoreJson(await purgeManualSales(ids as string[], actor));
});
