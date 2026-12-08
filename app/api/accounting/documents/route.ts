import { NextRequest } from "next/server";
import { withRoute, ApiError } from "../../../lib/apiHelpers";
import { isValidDateString } from "../../../lib/dateFormat";
import { noStoreJson, requireAccountingUser } from "../../../lib/accounting/guard";
import { createInvoiceDraft, listAccDocuments } from "../../../lib/accounting/documents";
import { cleanInvoiceInput } from "../../../lib/accounting/invoiceRules";
import type { AccDocType } from "../../../lib/accounting/types";

const LISTABLE: readonly AccDocType[] = ["INV", "RE", "BN", "CN", "SO"];

// GET /api/accounting/documents?type=INV[&from=YYYY-MM-DD&to=YYYY-MM-DD&q=…]
// — one type's list, newest first; `to` is exclusive.
export const GET = withRoute("โหลดรายการเอกสารไม่สำเร็จ", async (request: NextRequest) => {
  await requireAccountingUser();
  const params = request.nextUrl.searchParams;
  const type = (params.get("type") || "INV") as AccDocType;
  if (!LISTABLE.includes(type)) throw new ApiError(400, "ประเภทเอกสารไม่ถูกต้อง");
  const from = params.get("from") || undefined;
  const to = params.get("to") || undefined;
  if ((from && !isValidDateString(from)) || (to && !isValidDateString(to))) throw new ApiError(400, "ช่วงวันที่ไม่ถูกต้อง");
  const q = (params.get("q") || "").slice(0, 100);
  return noStoreJson(await listAccDocuments({ type, from, to, q }));
});

// POST /api/accounting/documents — a new invoice DRAFT (no number until issued). With `billingNoteId` (a string:
// trimmed, an id's length) the invoice is MADE FROM that ใบวางบิล of typed items (owner, 2026-12-08) — checked and
// linked by the store under the note's lock; anything but a string is no billing note.
export const POST = withRoute("บันทึกร่างเอกสารไม่สำเร็จ", async (request: NextRequest) => {
  const { actor } = await requireAccountingUser();
  const body = await request.json();
  const rawNoteId = (body as Record<string, unknown> | null)?.billingNoteId;
  const billingNoteId = typeof rawNoteId === "string" ? rawNoteId.trim().slice(0, 36) : "";
  const input = cleanInvoiceInput(body);
  return noStoreJson(await createInvoiceDraft(input, actor, billingNoteId ? { billingNoteId } : undefined), { status: 201 });
});
