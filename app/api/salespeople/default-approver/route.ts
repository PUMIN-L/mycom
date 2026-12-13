import { NextRequest, NextResponse } from "next/server";
import { getDefaultApproverId, getSalesperson, setDefaultApproverId } from "../../../lib/salesStore";
import { requireAuth, withRoute } from "../../../lib/apiHelpers";

// The salesperson a NEW quotation names as its ผู้อนุมัติ until it is changed
// on that quotation: ONE at a time (a row in `settings`), or none. A static
// segment beside [id], so /api/salespeople/default-approver is this route, not
// a salesperson whose id is "default-approver" (Next matches a static segment
// before a dynamic one — /api/products/categories sits beside /api/products/[id]
// the same way).

// GET — { salespersonId: string | null }. Admin only.
export const GET = withRoute(
  "โหลดค่าผู้อนุมัติไม่สำเร็จ",
  async () => {
    await requireAuth();
    return NextResponse.json({ salespersonId: await getDefaultApproverId() });
  }
);

// PUT { salespersonId: string | null } — null or "" clears it. A salesperson
// that does not exist is refused (400), never stored: a default that names
// nobody is what the delete takes care to avoid. A missing field is not "clear
// it" — it is a malformed request, so a slip cannot drop the default.
export const PUT = withRoute(
  "บันทึกผู้อนุมัติไม่สำเร็จ",
  async (request: NextRequest) => {
    await requireAuth();
    const body = (await request.json()) as { salespersonId?: unknown } | null;
    const salespersonId = body && typeof body === "object" && !Array.isArray(body) ? body.salespersonId : undefined;

    if (salespersonId === null || salespersonId === "") {
      await setDefaultApproverId(null);
      return NextResponse.json({ salespersonId: null });
    }
    if (typeof salespersonId !== "string") {
      return NextResponse.json({ error: "ข้อมูลไม่ถูกต้อง" }, { status: 400 });
    }
    if (!(await getSalesperson(salespersonId))) {
      return NextResponse.json({ error: "ไม่พบพนักงานขายคนนี้" }, { status: 400 });
    }
    await setDefaultApproverId(salespersonId);
    return NextResponse.json({ salespersonId });
  }
);
