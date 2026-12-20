import { NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import { query } from "../../../lib/db";
import { withRoute, requireAuth, jsonError } from "../../../lib/apiHelpers";
import { assertSalespersonExists, readCompanyInput } from "../companyInput";

export const PUT = withRoute(
  "แก้ไขบริษัทไม่สำเร็จ",
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    await requireAuth();

    const { id } = await params;
    const { name, addressNo, moo, soi, road, subDistrict, district, province, postalCode, phone, note, taxId, branchCode, whtPercent, salespersonId } =
      readCompanyInput(await request.json());
    await assertSalespersonExists(salespersonId);

    // The tax fields and เซลล์ผู้ดูแล are written only when the request sent
    // them: a caller that knows nothing of them must not wipe one out.
    const taxSets: string[] = [];
    const taxValues: unknown[] = [];
    if (taxId !== undefined) { taxSets.push("taxId = ?"); taxValues.push(taxId); }
    if (branchCode !== undefined) { taxSets.push("branchCode = ?"); taxValues.push(branchCode); }
    if (whtPercent !== undefined) { taxSets.push("whtPercent = ?"); taxValues.push(whtPercent); }
    if (salespersonId !== undefined) { taxSets.push("salespersonId = ?"); taxValues.push(salespersonId); }

    const [result] = await query<ResultSetHeader>(
      `UPDATE companies SET
        name = ?, addressNo = ?, moo = ?, soi = ?, road = ?,
        subDistrict = ?, district = ?, province = ?, postalCode = ?, phone = ?, note = ?${taxSets.map((s) => `, ${s}`).join("")}
       WHERE id = ?`,
      [
        name,
        addressNo,
        moo,
        soi,
        road,
        subDistrict,
        district,
        province,
        postalCode,
        phone,
        note,
        ...taxValues,
        id,
      ]
    );
    // mysql2 counts MATCHED rows (FOUND_ROWS), so an unchanged save is still
    // 1 — 0 means there is no such company, which used to answer "success".
    if (result.affectedRows === 0) {
      return jsonError("ไม่พบบริษัทนี้", 404);
    }

    return NextResponse.json({ success: true });
  }
);

export const DELETE = withRoute(
  "ลบบริษัทไม่สำเร็จ",
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    await requireAuth();

    const { id } = await params;

    // Check if there are connected customers before deleting
    const [customers] = await query("SELECT id FROM customers WHERE companyId = ?", [id]) as any[];
    if (customers.length > 0) {
      return jsonError("ลบบริษัทนี้ไม่ได้ เพราะยังมีลูกค้าที่ผูกกับบริษัทนี้อยู่", 400);
    }
    // ใบ Job reads the company's name live too (see the customer DELETE).
    const [jobs] = await query<RowDataPacket[]>("SELECT id FROM service_jobs WHERE companyId = ? LIMIT 1", [id]);
    if (jobs.length > 0) {
      return jsonError("ลบบริษัทนี้ไม่ได้ เพราะยังมีใบ Job ที่ผูกกับบริษัทนี้อยู่", 400);
    }
    // Accounting documents (the owner): ANY status counts, a draft or a void
    // one too. A document keeps the buyer's name, but its links — the buyer's
    // usual withholding, the company in the dashboard's top customers, the
    // customer the machines are registered to when a draft is issued — would
    // point at nobody, and no foreign key stops it.
    const [accountingDocs] = await query<RowDataPacket[]>(
      "SELECT id FROM acc_documents WHERE companyId = ? LIMIT 1",
      [id]
    );
    if (accountingDocs.length > 0) {
      return jsonError("ลบบริษัทนี้ไม่ได้ เพราะยังมีเอกสารบัญชีที่ผูกกับบริษัทนี้อยู่", 400);
    }

    try {
      await query("DELETE FROM companies WHERE id = ?", [id]);
    } catch (dbError: any) {
      if (dbError.code === "ER_ROW_IS_REFERENCED_2" || dbError.code === "ER_ROW_IS_REFERENCED") {
        return jsonError("ลบบริษัทนี้ไม่ได้ เพราะยังมีลูกค้าที่ผูกกับบริษัทนี้อยู่", 400);
      }
      throw dbError;
    }
    
    return NextResponse.json({ success: true });
  }
);
