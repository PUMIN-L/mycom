import { NextRequest, NextResponse } from "next/server";
import { withRoute, requireAuth } from "../../lib/apiHelpers";
import { createPurchaseOrder, listPurchaseOrders } from "../../lib/poStore";
import { withoutForeignPoPictures } from "../../lib/poPictures";
import { computeQuoteTotals, hasNegativeLineItem } from "../../lib/quotationTotals";
import { poConflictResponse } from "./poConflict";

// GET /api/purchase-orders (login required) — list saved purchase orders
// (summary only).
export const GET = withRoute(
  "โหลดรายการใบสั่งซื้อไม่สำเร็จ",
  async () => {
    await requireAuth();
    return NextResponse.json(await listPurchaseOrders());
  }
);

// POST /api/purchase-orders (login required) — create a new purchase order.
//
// UNLIKE /api/quotations, this is create-only: a PO is never edited in place
// (see poStore.ts). Posting an `id` that is saved already answers success only
// when it is the very same PO (a second press after a lost answer, or
// withTransaction's own replay) — anything else is a 409 `po-exists`, and a
// number that is another PO's is a 409 `docno-taken`. Correcting an issued PO
// goes through POST /api/purchase-orders/[id]/supersede instead.
export const POST = withRoute(
  "บันทึกใบสั่งซื้อไม่สำเร็จ",
  async (request: NextRequest) => {
    await requireAuth();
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

    // `data` is otherwise opaque client state, but the grand total feeds a
    // real procurement commitment — a negative one (from a negative
    // qty/price line item) must never be silently accepted and saved. Nor may
    // one that is not a number: numbers JSON can carry overflow (1e200 × 1e200)
    // or read as Infinity (1e999, and Infinity × 0 is NaN), and neither is < 0.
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
      await createPurchaseOrder({ id, docNo, data, createdAt });
    } catch (err) {
      const conflict = poConflictResponse(err);
      if (conflict) return conflict;
      throw err;
    }

    return NextResponse.json({ id });
  }
);
