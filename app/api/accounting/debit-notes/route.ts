import { NextRequest } from "next/server";
import { withRoute, ApiError } from "../../../lib/apiHelpers";
import { isValidDateString } from "../../../lib/dateFormat";
import { noStoreJson, requireAccountingUser } from "../../../lib/accounting/guard";
import { issueDebitNote, listDebitNotes } from "../../../lib/accounting/debitNotes";
import { cleanDebitNoteInput } from "../../../lib/accounting/debitRules";

// GET /api/accounting/debit-notes[?from=YYYY-MM-DD&to=YYYY-MM-DD&q=…] — debit
// notes, newest first, each with its invoice; `to` exclusive.
export const GET = withRoute("โหลดรายการใบเพิ่มหนี้ไม่สำเร็จ", async (request: NextRequest) => {
  await requireAccountingUser();
  const params = request.nextUrl.searchParams;
  const from = params.get("from") || undefined;
  const to = params.get("to") || undefined;
  if ((from && !isValidDateString(from)) || (to && !isValidDateString(to))) throw new ApiError(400, "ช่วงวันที่ไม่ถูกต้อง");
  return noStoreJson(await listDebitNotes({ from, to, q: (params.get("q") || "").slice(0, 100) }));
});

// POST /api/accounting/debit-notes — { invoiceId, issueDate, reason, remark, lines }:
// a debit note against an issued invoice, issued at once (its number given).
export const POST = withRoute("ออกใบเพิ่มหนี้ไม่สำเร็จ", async (request: NextRequest) => {
  const { actor } = await requireAccountingUser();
  return noStoreJson(await issueDebitNote(cleanDebitNoteInput(await request.json()), actor), { status: 201 });
});
