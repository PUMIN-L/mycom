import "server-only";
import type { RowDataPacket } from "mysql2";
import { query, withTransaction } from "../db";
import { ApiError } from "../apiHelpers";
import { writeAudit } from "./audit";
import { satangToBaht, signedDecimalToSatang } from "./money";
import { commissionCosts } from "./commissionData";
import { NOTHING_TO_SAVE } from "./costEditRules";
import { cleanCreditLossEdit, creditLossDetail, creditLossProblems, lossSatangOfColumn } from "./creditLossRules";
import type { PoCosts } from "./commissionTypes";

// A credit note's "กำไรลดไปเท่าไหร่" edited on the commission screen (ARCHITECTURE.md §8h, the owner, 2026-12-18; schema
// v70): how much profit the credit really took, 0 up to its own amount (ex VAT) — blank (NULL) means the full amount. What
// was sent is checked first; then, under the SALE's lock (a locking read — TiDB), the delivery must be one of THIS PO's and
// a credit note, its loss as the sale stored it when the editor opened (a change made meanwhile is refused, never
// overwritten), within range, and different from what is stored. A line in the PO's history in the same transaction.
//
// Locks: the sale only, as the cost edit takes (commissionCostEdit.ts) — no accounting path holds a sale's lock while it
// waits for an invoice or a PO. A PO whose commission is already marked paid may still be edited: what was paid stays
// locked and the change shows as a difference (§8h) — so nothing here reads the payouts.

interface Actor {
  userId: string;
  username: string;
}

export async function editCreditLoss(poId: string, body: unknown, actor: Actor): Promise<PoCosts> {
  const edit = cleanCreditLossEdit(body);
  if (!edit) throw new ApiError(400, "ข้อมูลกำไรที่ลดไม่ถูกต้อง");
  const [found] = await query<RowDataPacket[]>("SELECT id, docType, customerPoNo FROM acc_documents WHERE id = ? LIMIT 1", [poId]);
  const po = found[0];
  if (!po || po.docType !== "SO") throw new ApiError(404, "ไม่พบ PO ลูกค้านี้");

  await withTransaction(async (conn) => {
    const [sales] = await conn.query<RowDataPacket[]>(
      "SELECT id, dealId, invoiceRef, totalAmount, creditProfitLoss FROM sales_records WHERE id = ? FOR UPDATE",
      [edit.saleId]
    );
    const sale = sales[0];
    if (!sale || String(sale.dealId ?? "") !== poId) throw new ApiError(404, "ไม่พบการส่งของนี้ใน PO นี้");
    const total = signedDecimalToSatang(sale.totalAmount);
    if (total >= 0) throw new ApiError(409, "การส่งของครั้งนี้ไม่ใช่ใบลดหนี้");
    const stored = lossSatangOfColumn(sale.creditProfitLoss);
    if (stored !== edit.expectedLossSatang) {
      throw new ApiError(409, "กำไรที่ลดของใบลดหนี้นี้ถูกแก้จากที่อื่นหลังจากเปิดดู — กรุณาโหลดใหม่แล้วแก้อีกครั้ง");
    }
    const creditSatang = -total;
    const problems = creditLossProblems(edit.lossSatang, creditSatang);
    if (problems.length > 0) throw new ApiError(400, problems[0]);
    // The same figure sent back: nothing to keep.
    if (edit.lossSatang === stored) throw new ApiError(400, NOTHING_TO_SAVE);

    await conn.query("UPDATE sales_records SET creditProfitLoss = ? WHERE id = ?", [edit.lossSatang === null ? null : satangToBaht(edit.lossSatang), edit.saleId]);
    await writeAudit(conn, {
      ...actor,
      action: "commission.creditLoss",
      documentId: poId,
      docNo: String(po.customerPoNo ?? ""),
      detail: creditLossDetail({ invoiceRef: String(sale.invoiceRef ?? ""), beforeSatang: stored, afterSatang: edit.lossSatang, creditSatang }),
    });
  });

  const costs = await commissionCosts(poId);
  if (!costs) throw new ApiError(404, "ไม่พบ PO ลูกค้านี้");
  return costs;
}
