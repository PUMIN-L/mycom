import { NextRequest, NextResponse } from "next/server";
import { withRoute, requireAuth } from "../../../../lib/apiHelpers";
import { supersedePurchaseOrder, PurchaseOrderNotFoundError } from "../../../../lib/poStore";
import { withoutForeignPoPictures } from "../../../../lib/poPictures";
import { computeQuoteTotals, hasNegativeLineItem } from "../../../../lib/quotationTotals";
import { poConflictResponse } from "../../poConflict";

type Ctx = { params: Promise<{ id: string }> };

// POST /api/purchase-orders/[id]/supersede (login required) —
// ออกใบสั่งซื้อใหม่แทนใบเดิม. Body carries the NEW PO's id/docNo/data (a
// brand-new document, not an edit of the old one). Mints/reserves the new
// docNo and stamps the old row's `supersededById` in one transaction — see
// poStore.ts. Refuses when the old PO is already cancelled or already
// superseded by ANOTHER PO; the same replacement sent again (a second press
// after a lost answer) is a success that writes nothing. Every 409 carries a
// `code` (poConflict.ts) — only "docno-taken" means "move to another number".
export const POST = withRoute(
  "ออกใบสั่งซื้อใหม่แทนใบเดิมไม่สำเร็จ",
  async (request: NextRequest, { params }: Ctx) => {
    await requireAuth();
    const { id: oldId } = await params;
    const body = await request.json();

    const id = String(body?.id ?? "").trim();
    if (!id) {
      return NextResponse.json({ error: "ต้องระบุ id ของเอกสาร" }, { status: 400 });
    }
    if (JSON.stringify(body).length > 200000) {
      return NextResponse.json(
        { error: "ข้อมูลมีขนาดใหญ่เกินไป (สูงสุด 200KB)" },
        { status: 413 }
      );
    }

    const docNo = String(body?.docNo ?? "").slice(0, 255);
    // The approver's signature picture is printed on a paper a supplier receives: only one of OURS is kept (the save goes on without a bad one).
    const data = withoutForeignPoPictures(body?.data ?? {});
    // The same two refusals as the create route: a negative total, and one that is not a number (it overflows, or comes from 1e999 — neither is < 0).
    const grandTotal = computeQuoteTotals(data).grandTotal;
    if (hasNegativeLineItem(data) || grandTotal < 0) {
      return NextResponse.json(
        { error: "ยอดรวมสุทธิต้องไม่ติดลบ กรุณาตรวจสอบรายการสินค้า" },
        { status: 400 }
      );
    }
    if (!Number.isFinite(grandTotal)) {
      return NextResponse.json(
        { error: "ยอดรวมสุทธิไม่ถูกต้อง กรุณาตรวจสอบจำนวนและราคาในรายการสินค้า" },
        { status: 400 }
      );
    }

    const createdAt = new Date().toISOString();
    try {
      await supersedePurchaseOrder(oldId, { id, docNo, data, createdAt });
    } catch (err) {
      if (err instanceof PurchaseOrderNotFoundError) {
        return NextResponse.json({ error: "ไม่พบใบสั่งซื้อเดิม" }, { status: 404 });
      }
      const conflict = poConflictResponse(err);
      if (conflict) return conflict;
      throw err;
    }

    return NextResponse.json({ id });
  }
);
