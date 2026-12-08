import { NextRequest } from "next/server";
import { withRoute, ApiError } from "../../../lib/apiHelpers";
import { isValidDateString } from "../../../lib/dateFormat";
import { noStoreJson, requireAccountingUser } from "../../../lib/accounting/guard";
import { createBillingNote, createTypedBillingNote, listBillingNotes } from "../../../lib/accounting/billingNotes";
import { cleanBillingNoteInput, cleanTypedBillingInput } from "../../../lib/accounting/billingRules";

// GET /api/accounting/billing-notes[?from=YYYY-MM-DD&to=YYYY-MM-DD&q=…] —
// billing notes, newest first, each with how its invoices stand now; `to` exclusive.
export const GET = withRoute("โหลดรายการใบวางบิลไม่สำเร็จ", async (request: NextRequest) => {
  await requireAccountingUser();
  const params = request.nextUrl.searchParams;
  const from = params.get("from") || undefined;
  const to = params.get("to") || undefined;
  if ((from && !isValidDateString(from)) || (to && !isValidDateString(to))) throw new ApiError(400, "ช่วงวันที่ไม่ถูกต้อง");
  return noStoreJson(await listBillingNotes({ from, to, q: (params.get("q") || "").slice(0, 100) }));
});

// POST /api/accounting/billing-notes — { companyId | buyerName, invoiceIds,
// issueDate, creditDays, note }: a billing note for one customer's open invoices,
// numbered at once; the due date is the issue date + creditDays.
// With kind "items" (owner, 2026-12-08) the body is an INVOICE's — the customer, the
// date, the credit, salespersonId, priceMode, discountSatang, note and `lines` — and the
// note is made of those typed items alone, with no invoice: a statement (แจ้งยอด). Each line
// carries its own withholding rate (`whtPercent`, owner 2026-12-08). What a note does not carry
// (tax-invoice tick, PO no., project, deposit, machines) is dropped, and the totals are the
// server's own. Any other kind is a note of invoices.
export const POST = withRoute("ออกใบวางบิลไม่สำเร็จ", async (request: NextRequest) => {
  const { actor } = await requireAccountingUser();
  // A body that is not JSON reads as an empty one: the store refuses it (no customer, nothing picked).
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (body?.kind === "items") return noStoreJson(await createTypedBillingNote(cleanTypedBillingInput(body), actor), { status: 201 });
  return noStoreJson(await createBillingNote(cleanBillingNoteInput(body), actor), { status: 201 });
});
