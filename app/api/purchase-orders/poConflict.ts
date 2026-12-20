import { NextResponse } from "next/server";
import { PoDocNoConflictError, PurchaseOrderExistsError, PurchaseOrderFinalizedError } from "../../lib/poStore";

// What the two save routes (create, and "issue a new one in its place") answer
// to a PO that cannot be saved as asked. Every such answer is a 409 with a
// `code` the PO page decides by: ONLY "docno-taken" lets it move to another
// number — for the others a new number would not help (the PO is saved already,
// or cancelled, or replaced), and the page just shows the message.
//
//   docno-taken  the number is another PO's
//   po-exists    this id is saved already, as something else (or ended since)
//   po-finalized the PO being replaced is cancelled or replaced already

export type PoConflictCode = "docno-taken" | "po-exists" | "po-finalized";

function existsMessage(err: PurchaseOrderExistsError): string {
  if (err.reason === "cancelled") return "ใบสั่งซื้อนี้ถูกยกเลิกไปแล้ว บันทึกทับไม่ได้";
  if (err.reason === "superseded") return "ใบสั่งซื้อนี้ถูกออกใบใหม่แทนไปแล้ว บันทึกทับไม่ได้";
  const which = err.docNo ? `เลขที่ ${err.docNo}` : "นี้";
  return `ใบสั่งซื้อ${which}บันทึกไว้แล้วก่อนหน้านี้ และข้อมูลไม่ตรงกับที่กำลังบันทึก กรุณาเปิดดูที่หน้าใบสั่งซื้อที่บันทึกไว้ ถ้าต้องการแก้ไขให้กด "ออกใบใหม่แทนใบนี้"`;
}

/** The 409 for what `err` is, or null when it is not one of these (the route rethrows it). */
export function poConflictResponse(err: unknown): NextResponse | null {
  const answer = (error: string, code: PoConflictCode) => NextResponse.json({ error, code }, { status: 409 });
  if (err instanceof PoDocNoConflictError) {
    return answer("เลขที่ใบสั่งซื้อนี้ถูกใช้ไปแล้ว กรุณาเปลี่ยนเลขที่", "docno-taken");
  }
  if (err instanceof PurchaseOrderExistsError) {
    return answer(existsMessage(err), "po-exists");
  }
  if (err instanceof PurchaseOrderFinalizedError) {
    return answer(
      err.reason === "cancelled"
        ? "ใบสั่งซื้อเดิมถูกยกเลิกไปแล้ว ไม่สามารถออกใบใหม่แทนได้"
        : "ใบสั่งซื้อเดิมถูกออกใบใหม่แทนไปแล้ว",
      "po-finalized"
    );
  }
  return null;
}
