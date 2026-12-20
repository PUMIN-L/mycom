import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2";
import { getSalesperson, updateSalesperson, deleteSalesperson, salespersonInputError } from "../../../lib/salesStore";
import { requireAuth, withRoute, jsonError } from "../../../lib/apiHelpers";
import { query } from "../../../lib/db";

type Ctx = { params: Promise<{ id: string }> };

// GET — single salesperson (admin only)
export const GET = withRoute(
  "โหลดข้อมูลพนักงานขายไม่สำเร็จ",
  async (_request: NextRequest, { params }: Ctx) => {
    await requireAuth();
    const { id } = await params;
    const salesperson = await getSalesperson(id);
    if (!salesperson) {
      return NextResponse.json({ error: "ไม่พบพนักงานขายคนนี้" }, { status: 404 });
    }
    return NextResponse.json(salesperson);
  }
);

// PUT — update salesperson (login required)
export const PUT = withRoute(
  "แก้ไขพนักงานขายไม่สำเร็จ",
  async (request: NextRequest, { params }: Ctx) => {
    await requireAuth();
    const { id } = await params;
    const body = await request.json();
    
    const invalid = salespersonInputError(body, false);
    if (invalid) {
      return NextResponse.json({ error: invalid }, { status: 400 });
    }

    const updated = await updateSalesperson(id, body);
    if (!updated) {
      return NextResponse.json({ error: "ไม่พบพนักงานขายคนนี้" }, { status: 404 });
    }
    return NextResponse.json(updated);
  }
);

// DELETE — delete salesperson (login required)
export const DELETE = withRoute(
  "ลบพนักงานขายไม่สำเร็จ",
  async (_request: NextRequest, { params }: Ctx) => {
    await requireAuth();
    const { id } = await params;

    // sales_records references salespersonId with no FK (loose reference by
    // design), so deleting a salesperson that still has sales records would
    // silently orphan their sales history. Check first, the same way
    // customers/[id]/route.ts guards on linked sales records.
    const [salesRecords] = (await query(
      "SELECT id FROM sales_records WHERE salespersonId = ? LIMIT 1",
      [id]
    )) as any[];
    if (salesRecords.length > 0) {
      return jsonError("ลบพนักงานขายคนนี้ไม่ได้ เพราะยังมีรายการขายที่ผูกอยู่", 400);
    }

    // Accounting documents (the owner): ANY status counts, a draft or a void
    // one too. The ผู้ขาย of a document is read live, so deleting the person
    // would leave it naming nobody, and no foreign key stops it. Only
    // `salespersonId` counts: `signerId` does not — the document keeps its own
    // copy of the signer's name and picture.
    const [accountingDocs] = await query<RowDataPacket[]>(
      "SELECT id FROM acc_documents WHERE salespersonId = ? LIMIT 1",
      [id]
    );
    if (accountingDocs.length > 0) {
      return jsonError("ลบพนักงานขายคนนี้ไม่ได้ เพราะยังมีเอกสารบัญชีที่ผูกอยู่", 400);
    }

    const deleted = await deleteSalesperson(id);
    // Already gone (deleted in another tab): "not found", like GET and PUT say —
    // not a 500 that is logged as an error.
    if (!deleted) {
      return jsonError("ไม่พบพนักงานขายคนนี้", 404);
    }

    return NextResponse.json({ success: true });
  }
);
